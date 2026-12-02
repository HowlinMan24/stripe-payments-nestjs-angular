import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  ServiceUnavailableException,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import type Stripe from 'stripe';
import { CATALOG } from './catalog.js';
import { OrdersStore } from './orders.store.js';
import { PaymentsService, applyPaymentEvent } from './payments.service.js';
import { STRIPE } from './stripe.provider.js';

@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly store: OrdersStore,
    @Inject(STRIPE) private readonly stripe: Stripe,
  ) {}

  @Get('catalog')
  catalog() {
    return Object.entries(CATALOG).map(([sku, p]) => ({ sku, ...p }));
  }

  @Post('payments/intent')
  createIntent(@Body() body: { cartId?: unknown; lines?: unknown }) {
    return this.payments.createIntent(body?.cartId, body?.lines);
  }

  @Get('orders/:id')
  order(@Param('id') id: string) {
    const o = this.payments.publicOrder(id);
    if (!o) throw new NotFoundException();
    return o;
  }

  /**
   * Needs the exact bytes Stripe signed. main.ts enables `rawBody: true`, so req.rawBody is the original buffer;
   * verifying a re-serialised JSON body would fail (or worse, be skipped).
   */
  @Post('webhooks/stripe')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature?: string) {
    if (!signature || !req.rawBody) throw new BadRequestException('missing signature or body');
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(req.rawBody, signature, process.env.STRIPE_WEBHOOK_SECRET ?? '');
    } catch {
      throw new BadRequestException('invalid signature');
    }
    const outcome = applyPaymentEvent(event, this.store);
    if (outcome === 'retry') throw new ServiceUnavailableException('order not found yet'); // Stripe retries
    return { outcome };
  }
}
