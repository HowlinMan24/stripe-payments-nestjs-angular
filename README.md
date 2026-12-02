# Stripe Payment Element: NestJS API + Angular storefront (sample project)

A small merch store that takes card payments with Stripe's embedded Payment Element. It shows the server-side
rules that keep a custom payment integration safe: the server sets the price, retries can't create duplicate
charges, and the order is marked paid only by a verified webhook.

> Sample project. Stripe test mode only (the API refuses live keys), no real users or data.

**Stack:** NestJS 12 (ES modules), Angular 20 (standalone components, signals, new control flow), Stripe Node SDK v23,
Stripe.js Payment Element, Vitest + Supertest (API), Karma/Jasmine (web).

## How a payment works

1. Angular sends **SKUs and quantities only**. Any price the browser sends is ignored.
2. NestJS prices the cart from its own catalog, merges duplicate lines, caps quantities, and creates a PaymentIntent.
3. The PaymentIntent is created with an **idempotency key** built from the cart id and the priced cart contents:
   a double click or network retry returns the same PaymentIntent; a changed cart gets a new one.
4. Angular mounts the Payment Element with the client secret and calls `confirmPayment` (3-D Secure handled by Stripe.js).
5. Stripe calls `POST /api/webhooks/stripe`. NestJS verifies the signature on the **raw body**
   (`NestFactory.create(AppModule, { rawBody: true })` + `req.rawBody`), then updates the order.
6. The return page polls `GET /api/orders/:id`. The redirect alone never marks an order as paid.

Webhook rules (`applyPaymentEvent`, tested):

- duplicate events are ignored by event id
- an event for an unknown order returns 503, so Stripe retries it later
- `payment_intent.succeeded` with a different amount or currency marks the order failed, not paid
- a late `payment_failed` never overrides an earlier success; a declined card keeps the order payable
- partial and full refunds are tracked from `charge.refunded`

## Run it

```bash
# API
cd api && npm install
STRIPE_SECRET_KEY=sk_test_... STRIPE_WEBHOOK_SECRET=whsec_... npm run start:dev
stripe listen --forward-to localhost:3000/api/webhooks/stripe

# Web (put your pk_test_ key in web/src/app/config.ts)
cd web && npm install && npx ng serve
```

Open http://localhost:4200 and pay with `4242 4242 4242 4242`. Use `4000 0025 0000 3155` to see 3-D Secure.

## Tests

```bash
cd api && npm test            # 10 unit tests: cart pricing, webhook rules
cd api && npm run test:e2e    # 4 HTTP tests: boots the Nest app, sends signed and forged webhooks
cd web && npx ng test --watch=false --browsers=ChromeHeadless   # 4 tests: cart helpers
```

The e2e tests replace Stripe's API with a stub and sign webhooks with Stripe's own test helper, so they prove the
raw-body setup and signature check work through real HTTP without a Stripe account.

## Production notes

- Replace the in-memory store with a database (unique index on `payment_intent_id`, a processed-events table).
- Add stock reservation before creating the PaymentIntent, and release it when the intent is canceled.
- Serve the web app from the same origin as the API or keep CORS locked to the real domain.
