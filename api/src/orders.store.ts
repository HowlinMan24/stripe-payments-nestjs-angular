import { Injectable } from '@nestjs/common';
import type { CartLine } from './catalog.js';

export type OrderStatus = 'awaiting_payment' | 'paid' | 'failed' | 'refunded' | 'partially_refunded';

export interface Order {
  id: string;
  lines: CartLine[];
  amount: number;
  currency: string;
  status: OrderStatus;
  paymentIntentId?: string;
  lastError?: string;
  refunded: number;
}

/**
 * In-memory store so the sample runs with no database.
 * In production: a table with a unique index on payment_intent_id and a processed_events table.
 */
@Injectable()
export class OrdersStore {
  private readonly orders = new Map<string, Order>();
  private readonly processed = new Set<string>();

  upsert(order: Order) {
    this.orders.set(order.id, order);
    return order;
  }
  get(id: string) {
    return this.orders.get(id);
  }
  byPaymentIntent(pi: string) {
    return [...this.orders.values()].find((o) => o.paymentIntentId === pi);
  }
  wasProcessed(eventId: string) {
    return this.processed.has(eventId);
  }
  markProcessed(eventId: string) {
    this.processed.add(eventId);
  }
}
