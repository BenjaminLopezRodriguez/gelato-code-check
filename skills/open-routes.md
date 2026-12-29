---
name: open-routes
title: Changes anyone can make
description: A route or server action that changes data or serves an admin page without checking who is asking.
stacks: any
---

## Why it matters

The button may be hidden, but the address still works. Anyone who finds it can call it.

## Look for

A route handler, server action or API function that updates, deletes or reads admin data, with no check of who is signed in. Before reporting, read the helpers it calls and any middleware: the check may be there. A contact form or sign-up is meant to be open.

## Fix

Check who is signed in, and that they're allowed, at the top of the function. Stop with a 401 if not.

## Broken example

```ts src/app/api/orders/[id]/route.ts
import { db } from "~/db";
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  await db.order.deleteMany({ where: { id: params.id } });
  return Response.json({ ok: true });
}
```

## Fixed example

```ts src/app/api/orders/[id]/route.ts
import { db } from "~/db";
import { auth } from "~/auth";
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  const user = (await auth())?.user;
  if (!user) return new Response(null, { status: 401 });
  await db.order.deleteMany({ where: { id: params.id, userId: user.id } });
  return Response.json({ ok: true });
}
```
