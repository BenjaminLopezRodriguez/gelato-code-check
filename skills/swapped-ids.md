---
name: swapped-ids
title: Records opened by changing an ID
description: A signed-in person can reach someone else's record by changing the ID.
stacks: any
---

## Why it matters

Being signed in isn't enough. Without checking the owner, any customer can open another customer's invoice.

## Look for

Code that checks for a signed-in user, then looks a record up by an ID from the address or the request, and never checks that the record belongs to them. Row level security, an admin-only check or a later comparison with the owner all count as a check.

## Fix

Add the owner to the lookup, such as `where: { id, userId: user.id }`.

## Broken example

```ts src/app/api/invoices/[id]/route.ts
import { db } from "~/db";
import { auth } from "~/auth";
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  return Response.json(await db.invoice.findUnique({ where: { id: params.id } }));
}
```

## Fixed example

```ts src/app/api/invoices/[id]/route.ts
import { db } from "~/db";
import { auth } from "~/auth";
export async function GET(req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  return Response.json(await db.invoice.findFirst({ where: { id: params.id, userId: session.user.id } }));
}
```
