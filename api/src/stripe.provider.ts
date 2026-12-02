import Stripe from 'stripe';

export const STRIPE = Symbol('STRIPE');

export const stripeProvider = {
  provide: STRIPE,
  useFactory: (): Stripe => {
    const key = process.env.STRIPE_SECRET_KEY ?? '';
    if (!key.startsWith('sk_test_') && process.env.ALLOW_LIVE_KEYS !== 'true') {
      throw new Error('Set STRIPE_SECRET_KEY to a Stripe TEST key (sk_test_...). This is a sample project.');
    }
    return new Stripe(key);
  },
};
