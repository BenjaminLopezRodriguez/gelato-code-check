---
name: data-wipes
title: Data wiped in one go
description: A build or deploy that agrees to losing data, or code that deletes every row in a table.
stacks: any
---

## Why it matters

A forced database change can drop a column or a table with everything in it, on a normal deploy, with nobody asked. A delete with no filter empties the whole table.

## Look for

`drizzle-kit push --force`, `prisma db push --accept-data-loss`, `prisma migrate reset` or `supabase db reset` in a script that runs on build, deploy or start. In routes and server actions, a delete with no `where`, or a `truncate`. Emptying a cache or a test table is fine.

## Fix

Take the forcing flag out of the build, and run saved migrations that someone has read. Give every delete a filter.

## Broken example

```json web/package.json
{ "scripts": { "build": "drizzle-kit push --force && next build" } }
```

## Fixed example

```json web/package.json
{ "scripts": { "build": "drizzle-kit migrate && next build" } }
```
