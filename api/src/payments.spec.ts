import type Stripe from 'stripe';
import { priceCart } from './catalog.js';
import { OrdersStore, type Order } from './orders.store.js';
import { applyPaymentEvent } from './payments.service.js';

const order = (over: Partial<Order> = {}): Order => ({
  id: 'ord_1',
  lines: [{ sku: 'mug-classic', qty: 1 }],
  amount: 1800,
  currency: 'usd',
  status: 'awaiting_payment',
  paymentIntentId: 'pi_1',
  refunded: 0,
  ...over,
});

const ev = (id: string, type: string, object: unknown) => ({ id, type, data: { object } }) as unknown as Stripe.Event;
const succeeded = (over: Record<string, unknown> = {}) => ({
  id: 'pi_1',
  amount_received: 1800,
  currency: 'usd',
  metadata: { orderId: 'ord_1' },
  ...over,
});

describe('priceCart', () => {
  it('prices from the server catalog and merges duplicate lines', () => {
    expect(priceCart([{ sku: 'mug-classic', qty: 1 }, { sku: 'mug-classic', qty: 2 }, { sku: 'sticker-pack', qty: 1 }])).toEqual({
      lines: [
        { sku: 'mug-classic', qty: 3 },
        { sku: 'sticker-pack', qty: 1 },
      ],
      amount: 3 * 1800 + 600,
    });
  });

  it('ignores any price the client tries to send', () => {
    expect(priceCart([{ sku: 'tee-logo', qty: 1, unitAmount: 1 }]).amount).toBe(2500);
  });

  it('rejects unknown products, bad quantities and huge carts', () => {
    expect(() => priceCart([{ sku: 'free-iphone', qty: 1 }])).toThrow(/unknown sku/);
    expect(() => priceCart([{ sku: 'mug-classic', qty: 0 }])).toThrow(/bad quantity/);
    expect(() => priceCart([{ sku: 'mug-classic', qty: 1.5 }])).toThrow(/bad quantity/);
    expect(() => priceCart([{ sku: 'mug-classic', qty: 21 }])).toThrow(/max/);
    expect(() => priceCart([])).toThrow();
  });
});

describe('applyPaymentEvent', () => {
  it('marks the order paid when the amount matches', () => {
    const store = new OrdersStore();
    store.upsert(order());
    expect(applyPaymentEvent(ev('evt_1', 'payment_intent.succeeded', succeeded()), store)).toBe('processed');
    expect(store.get('ord_1')!.status).toBe('paid');
  });

  it('refuses to mark paid when Stripe received a different amount', () => {
    const store = new OrdersStore();
    store.upsert(order());
    applyPaymentEvent(ev('evt_1', 'payment_intent.succeeded', succeeded({ amount_received: 100 })), store);
    expect(store.get('ord_1')).toMatchObject({ status: 'failed', lastError: expect.stringMatching(/amount mismatch/) });
  });

  it('ignores duplicates', () => {
    const store = new OrdersStore();
    store.upsert(order());
    applyPaymentEvent(ev('evt_1', 'payment_intent.succeeded', succeeded()), store);
    expect(applyPaymentEvent(ev('evt_1', 'payment_intent.succeeded', succeeded()), store)).toBe('duplicate');
  });

  it('a late failure event does not undo a success', () => {
    const store = new OrdersStore();
    store.upsert(order());
    applyPaymentEvent(ev('evt_ok', 'payment_intent.succeeded', succeeded()), store);
    applyPaymentEvent(ev('evt_fail', 'payment_intent.payment_failed', succeeded({ last_payment_error: { message: 'card declined' } })), store);
    expect(store.get('ord_1')!.status).toBe('paid');
  });

  it('keeps the order payable after a declined card, with the reason', () => {
    const store = new OrdersStore();
    store.upsert(order());
    applyPaymentEvent(ev('evt_fail', 'payment_intent.payment_failed', succeeded({ last_payment_error: { message: 'card declined' } })), store);
    expect(store.get('ord_1')).toMatchObject({ status: 'awaiting_payment', lastError: 'card declined' });
  });

  it('asks Stripe to retry when the order is unknown', () => {
    const store = new OrdersStore();
    expect(applyPaymentEvent(ev('evt_1', 'payment_intent.succeeded', succeeded()), store)).toBe('retry');
    expect(store.wasProcessed('evt_1')).toBe(false);
  });

  it('tracks partial then full refunds', () => {
    const store = new OrdersStore();
    store.upsert(order({ status: 'paid' }));
    applyPaymentEvent(ev('evt_r1', 'charge.refunded', { payment_intent: 'pi_1', amount: 1800, amount_refunded: 600 }), store);
    expect(store.get('ord_1')!.status).toBe('partially_refunded');
    applyPaymentEvent(ev('evt_r2', 'charge.refunded', { payment_intent: 'pi_1', amount: 1800, amount_refunded: 1800 }), store);
    expect(store.get('ord_1')).toMatchObject({ status: 'refunded', refunded: 1800 });
  });
});
