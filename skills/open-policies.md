---
name: open-policies
title: Access rules that allow everyone
description: A row level security policy whose condition is always true.
stacks: supabase
---

## Why it matters

The table looks protected, but the rule lets everyone through, so strangers can change or delete rows.

## Look for

`using (true)` or `with check (true)` on a policy that covers insert, update, delete or all. It's fine when the policy is only for `service_role`. A policy for select only can be meant to be public, like a menu: report it only if the rows are personal or private.

## Fix

Replace `true` with a real condition, such as `user_id = auth.uid()`.

## Broken example

```json package.json
{ "dependencies": { "next": "15.0.0", "@supabase/supabase-js": "2.0.0" } }
```

```sql supabase/migrations/002_policies.sql
create table public.orders (id uuid primary key, user_id uuid);
alter table public.orders enable row level security;
create policy "orders access" on public.orders for all using (true);
```

## Fixed example

```json package.json
{ "dependencies": { "next": "15.0.0", "@supabase/supabase-js": "2.0.0" } }
```

```sql supabase/migrations/002_policies.sql
create table public.orders (id uuid primary key, user_id uuid);
alter table public.orders enable row level security;
create policy "orders access" on public.orders for all using (user_id = auth.uid());
```
