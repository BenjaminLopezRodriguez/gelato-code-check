---
name: browser-keys
title: Secret keys sent to the browser
description: A secret in a variable that is built into the web page.
stacks: any
---

## Why it matters

Names that start with NEXT_PUBLIC_, VITE_, EXPO_PUBLIC_ or REACT_APP_ are copied into the page. Anyone can open the page's code and take the key.

## Look for

A public prefix on a service role key, secret key, password, database address or AI key. Publishable and anon keys are meant to be public, so they're fine.

## Fix

Rename it without the public prefix, use it only on the server, then replace the key: it has already been public.

## Broken example

```ts src/lib/admin.ts
import { createClient } from "@supabase/supabase-js";
export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY!);
```

## Fixed example

```ts src/lib/admin.ts
import "server-only";
import { createClient } from "@supabase/supabase-js";
export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
```
