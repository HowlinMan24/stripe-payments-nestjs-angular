import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import Stripe from 'stripe';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { OrdersStore } from '../src/orders.store.js';
import { STRIPE } from '../src/stripe.provider.js';

/**
 * Boots the real Nest app (with rawBody: true, as in main.ts) and sends signed webhooks over HTTP.
 * Stripe's API is replaced by a stub, so no network or Stripe account is needed.
 */
describe('HTTP (e2e)', () => {
  const secret = 'whsec_e2e';
  const signer = new Stripe('sk_test_signer');
  const createdIntents: unknown[] = [];
  let app: INestApplication;
  let store: OrdersStore;

  beforeAll(async () => {
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const stub = {
      webhooks: signer.webhooks,
      paymentIntents: {
        create: async (params: { amount: number }, opts: unknown) => {
          createdIntents.push({ params, opts });
          return { id: 'pi_e2e', client_secret: 'pi_e2e_secret_x', amount: params.amount };
        },
      },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(STRIPE)
      .useValue(stub)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    await app.init();
    store = app.get(OrdersStore);
  });

  afterAll(() => app.close());

  it('creates a PaymentIntent with a server-side price and an idempotency key', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/payments/intent')
      .send({ cartId: 'cart_abcdef12', lines: [{ sku: 'tee-logo', qty: 2, unitAmount: 1 }] })
      .expect(201);
    expect(res.body).toMatchObject({ amount: 5000, clientSecret: 'pi_e2e_secret_x' });
    expect(createdIntents.at(-1)).toMatchObject({ params: { amount: 5000 }, opts: { idempotencyKey: expect.stringMatching(/^pi-ord_cart_abcdef12_/) } });
  });

  it('rejects an unknown product', async () => {
    await request(app.getHttpServer()).post('/api/payments/intent').send({ cartId: 'cart_abcdef12', lines: [{ sku: 'nope', qty: 1 }] }).expect(400);
  });

  it('accepts a correctly signed webhook (raw body is preserved)', async () => {
    const [order] = [...(store as unknown as { orders: Map<string, { id: string }> }).orders.values()];
    const payload = JSON.stringify({
      id: 'evt_e2e_1',
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_e2e', amount_received: 5000, currency: 'usd', metadata: { orderId: order.id } } },
    });
    const header = signer.webhooks.generateTestHeaderString({ payload, secret });
    const res = await request(app.getHttpServer())
      .post('/api/webhooks/stripe')
      .set('stripe-signature', header)
      .set('content-type', 'application/json')
      .send(payload)
      .expect(200);
    expect(res.body).toEqual({ outcome: 'processed' });
    const status = await request(app.getHttpServer()).get(`/api/orders/${order.id}`).expect(200);
    expect(status.body.status).toBe('paid');
  });

  it('rejects a forged webhook', async () => {
    const payload = JSON.stringify({ id: 'evt_forged', type: 'payment_intent.succeeded', data: { object: {} } });
    const header = signer.webhooks.generateTestHeaderString({ payload, secret: 'whsec_attacker' });
    await request(app.getHttpServer())
      .post('/api/webhooks/stripe')
      .set('stripe-signature', header)
      .set('content-type', 'application/json')
      .send(payload)
      .expect(400);
  });
});
