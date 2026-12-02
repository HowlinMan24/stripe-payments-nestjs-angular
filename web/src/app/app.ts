import { Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { loadStripe, type Stripe, type StripeElements } from '@stripe/stripe-js';
import { API_URL, STRIPE_PUBLISHABLE_KEY } from './config';
import { cartId, cartLines, cartTotal, money, type Product } from './cart';

interface OrderStatus {
  id: string;
  status: string;
  amount: number;
}

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly http = inject(HttpClient);
  private stripe: Stripe | null = null;
  private elements: StripeElements | null = null;
  private orderId = '';

  readonly paymentHost = viewChild<ElementRef<HTMLDivElement>>('paymentElement');
  readonly products = signal<Product[]>([]);
  readonly qty = signal<Partial<Record<string, number>>>({});
  readonly step = signal<'cart' | 'pay' | 'result'>('cart');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly order = signal<OrderStatus | null>(null);
  readonly total = computed(() => cartTotal(this.products(), this.qty()));
  readonly money = money;

  async ngOnInit() {
    const returned = new URLSearchParams(window.location.search).get('order');
    if (returned) {
      this.step.set('result');
      await this.pollOrder(returned);
      return;
    }
    try {
      this.products.set(await firstValueFrom(this.http.get<Product[]>(`${API_URL}/catalog`)));
    } catch {
      this.error.set('Cannot reach the API. Is it running on port 3000?');
    }
  }

  setQty(sku: string, value: string) {
    const n = Math.max(0, Math.min(20, Math.floor(Number(value) || 0)));
    this.qty.update((q) => ({ ...q, [sku]: n }));
  }

  async startPayment() {
    this.busy.set(true);
    this.error.set('');
    try {
      const res = await firstValueFrom(
        this.http.post<{ orderId: string; amount: number; clientSecret: string }>(`${API_URL}/payments/intent`, {
          cartId: cartId(sessionStorage),
          lines: cartLines(this.qty()),
        }),
      );
      this.orderId = res.orderId;
      this.stripe = await loadStripe(STRIPE_PUBLISHABLE_KEY);
      if (!this.stripe) throw new Error('Stripe.js failed to load');
      this.step.set('pay');
      this.elements = this.stripe.elements({ clientSecret: res.clientSecret });
      // Wait one tick so the payment container is rendered before mounting.
      setTimeout(() => this.elements!.create('payment').mount(this.paymentHost()!.nativeElement));
    } catch (e) {
      this.error.set(this.messageOf(e));
    } finally {
      this.busy.set(false);
    }
  }

  async confirm() {
    if (!this.stripe || !this.elements) return;
    this.busy.set(true);
    this.error.set('');
    // 3-D Secure and redirect-based methods come back to return_url; card payments may resolve in place.
    const { error } = await this.stripe.confirmPayment({
      elements: this.elements,
      confirmParams: { return_url: `${window.location.origin}/?order=${this.orderId}` },
    });
    if (error) this.error.set(error.message ?? 'Payment failed');
    this.busy.set(false);
  }

  /** The redirect only says the customer came back. The order status comes from the webhook, via the API. */
  private async pollOrder(id: string) {
    for (let i = 0; i < 10; i++) {
      try {
        const o = await firstValueFrom(this.http.get<OrderStatus>(`${API_URL}/orders/${id}`));
        this.order.set(o);
        if (o.status !== 'awaiting_payment') return;
      } catch {
        this.error.set('Order not found');
        return;
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  private messageOf(e: unknown): string {
    const err = e as { error?: { message?: string }; message?: string };
    return err?.error?.message ?? err?.message ?? 'Something went wrong';
  }
}
