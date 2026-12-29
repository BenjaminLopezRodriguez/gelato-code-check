---
name: open-tables
title: Tables anyone can read
description: A Supabase table with row level security turned off.
stacks: supabase
---

## Why it matters

Supabase puts every table in the public schema on the internet. Without row level security, anyone with the key in your web page can read and change every row.

## Look for

A `create table` in the public schema with no `enable row level security` for it in any migration. Check every migration before reporting: it may be turned on later, or in a loop.

## Fix

Turn on row level security for the table, then add a policy that says who can see which rows.

## Broken example

```json package.json
{ "dependencies": { "next": "15.0.0", "@supabase/supabase-js": "2.0.0" } }
```

```sql supabase/migrations/001_init.sql
create table public.customers (
  id uuid primary key,
  user_id uuid not null,
  email text not null
);
```

## Fixed example

```json package.json
{ "dependencies": { "next": "15.0.0", "@supabase/supabase-js": "2.0.0" } }
```

```sql supabase/migrations/001_init.sql
create table public.customers (
  id uuid primary key,
  user_id uuid not null,
  email text not null
);
alter table public.customers enable row level security;
create policy "own rows" on public.customers for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
```
