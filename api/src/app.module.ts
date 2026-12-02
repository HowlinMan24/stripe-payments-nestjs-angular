import { Module } from '@nestjs/common';
import { OrdersStore } from './orders.store.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { stripeProvider } from './stripe.provider.js';

@Module({
  controllers: [PaymentsController],
  providers: [stripeProvider, OrdersStore, PaymentsService],
})
export class AppModule {}
