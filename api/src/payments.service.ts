import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type Stripe from 'stripe';
import { CURRENCY, priceCart } from './catalog.js';
import { OrdersStore, type Order, type OrderStatus } from './orders.store.js';
import { STRIPE } from './stripe.provider.js';

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(STRIPE) private readonly stripe: Stripe,
    private readonly store: OrdersStore,
  ) {}

  /**
   * Creates (or reuses) a PaymentIntent for a cart.
   * The idempotency key is derived from the cart id AND its priced contents: a double click or a retry returns the
   * same PaymentIntent, while a changed cart gets a new one instead of a Stripe idempotency error.
   */
  async createIntent(cartId: unknown, rawLines: unknown) {
    if (typeof cartId !== 'string' || !/^[a-zA-Z0-9_-]{8,64}$/.test(cartId)) {
      throw new BadRequestException('cartId must be 8-64 url-safe characters');
    }
    let priced;
    try {
      priced = priceCart(rawLines);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    const fingerprint = createHash('sha256').update(JSON.stringify(priced.lines)).digest('hex').slice(0, 16);
    const orderId = `ord_${cartId}_${fingerprint}`;

    const intent = await this.stripe.paymentIntents.create(
      {
        amount: priced.amount,
        currency: CURRENCY,
        automatic_payment_methods: { enabled: true },
        metadata: { orderId },
      },
      { idempotencyKey: `pi-${orderId}` },
    );

    const existing = this.store.get(orderId);
    this.store.upsert({
      id: orderId,
      lines: priced.lines,
      amount: priced.amount,
      currency: CURRENCY,
      status: existing?.status ?? 'awaiting_payment',
      paymentIntentId: intent.id,
      refunded: existing?.refunded ?? 0,
    });
    return { orderId, amount: priced.amount, clientSecret: intent.client_secret };
  }

  /** What the browser may know about an order: status and totals, never Stripe internals. */
  publicOrder(id: string) {
    const o = this.store.get(id);
    if (!o) return null;
    return { id: o.id, status: o.status, amount: o.amount, currency: o.currency, lines: o.lines };
  }
}

export type WebhookOutcome = 'processed' | 'duplicate' | 'ignored' | 'retry';

/** Applies a verified event. Payment status comes only from here, never from the browser redirect. */
export function applyPaymentEvent(event: Stripe.Event, store: OrdersStore): WebhookOutcome {
  if (store.wasProcessed(event.id)) return 'duplicate';

  const setStatus = (o: Order, status: OrderStatus, patch: Partial<Order> = {}) => store.upsert({ ...o, ...patch, status });

  switch (event.type) {
    case 'payment_intent.succeeded':
    case 'payment_intent.payment_failed': {
      const pi = event.data.object as Stripe.PaymentIntent;
      const order = store.get(pi.metadata?.orderId ?? '') ?? store.byPaymentIntent(pi.id);
      if (!order) return 'retry';
      if (event.type === 'payment_intent.succeeded') {
        if (pi.amount_received !== order.amount || pi.currency !== order.currency) {
          setStatus(order, 'failed', { lastError: `amount mismatch: received ${pi.amount_received} ${pi.currency}` });
        } else if (order.status !== 'refunded') {
          setStatus(order, 'paid', { lastError: undefined });
        }
      } else if (order.status === 'awaiting_payment') {
        // A failed attempt does not undo a later success; the customer can retry with another card.
        setStatus(order, 'awaiting_payment', { lastError: pi.last_payment_error?.message ?? 'payment failed' });
      }
      break;
    }
    case 'charge.refunded': {
      const charge = event.data.object as Stripe.Charge;
      const piId = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
      const order = piId ? store.byPaymentIntent(piId) : undefined;
      if (!order) return 'retry';
      setStatus(order, charge.amount_refunded >= charge.amount ? 'refunded' : 'partially_refunded', {
        refunded: charge.amount_refunded,
      });
      break;
    }
    default:
      store.markProcessed(event.id);
      return 'ignored';
  }
  store.markProcessed(event.id);
  return 'processed';
}
