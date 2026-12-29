---
name: open-webhooks
title: Payment messages that aren't checked
description: A webhook that believes any message it gets.
stacks: any
---

## Why it matters

Anyone can send your app a message that says "this order was paid".

## Look for

A webhook route that reads the body and acts on it without checking the signature, for example with Stripe's `constructEvent`. Check the helpers it calls first.

## Fix

Check the signature with the raw body before doing anything else.

## Broken example

```ts src/app/api/webhooks/stripe/route.ts
import { db } from "~/db";
export async function POST(req: Request) {
  const event = await req.json();
  if (event.type === "checkout.session.completed") await db.order.create({ data: { ref: event.data.object.id, paid: true } });
  return Response.json({ received: true });
}
```

## Fixed example

```ts src/app/api/webhooks/stripe/route.ts
import { db } from "~/db";
import { stripe } from "~/stripe";
export async function POST(req: Request) {
  const event = stripe.webhooks.constructEvent(await req.text(), req.headers.get("stripe-signature")!, process.env.STRIPE_WEBHOOK_SECRET!);
  if (event.type === "checkout.session.completed") await db.order.create({ data: { ref: event.data.object.id, paid: true } });
  return Response.json({ received: true });
}
```
