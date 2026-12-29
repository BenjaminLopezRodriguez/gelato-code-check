---
name: browser-prices
title: Prices trusted from the browser
description: The amount to charge comes from the request.
stacks: any
---

## Why it matters

Anyone can change what their browser sends, so they can buy a $90 cake for a cent.

## Look for

An amount, price or total read from the request and used in a charge, a checkout or a saved order. It's fine if the request only says which product and how many, and the server looks up the price. A donation or tip is meant to be chosen by the buyer.

## Fix

Send only the product and how many. Look up the price on the server.

## Broken example

```ts src/app/api/checkout/route.ts
import { stripe } from "~/stripe";
export async function POST(req: Request) {
  const { name, price } = await req.json();
  const checkout = await stripe.checkout.sessions.create({ mode: "payment", line_items: [{ quantity: 1, price_data: { currency: "usd", product_data: { name }, unit_amount: price * 100 } }] });
  return Response.json({ url: checkout.url });
}
```

## Fixed example

```ts src/app/api/checkout/route.ts
import { db } from "~/db";
import { stripe } from "~/stripe";
export async function POST(req: Request) {
  const { productId } = await req.json();
  const product = await db.product.findUniqueOrThrow({ where: { id: productId, public: true } });
  const checkout = await stripe.checkout.sessions.create({ mode: "payment", line_items: [{ quantity: 1, price_data: { currency: "usd", product_data: { name: product.name }, unit_amount: product.cents } }] });
  return Response.json({ url: checkout.url });
}
```
