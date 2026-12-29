---
name: spreading-deletes
title: Deletes that spread
description: Deleting one row also deletes orders, payments or customers linked to it.
stacks: any
---

## Why it matters

Someone deletes an old customer and their order history goes with it, without a warning.

## Look for

`on delete cascade` in SQL, `onDelete: "cascade"` in Drizzle or `onDelete: Cascade` in Prisma, on a table of orders, payments, invoices, bookings or customers. It's normal for small parts, like the items in an order.

## Fix

Use `on delete restrict`, or mark rows as archived instead of deleting them.

## Rule to try in Test

Never delete from the linked table, so Gelato refuses a delete that would reach it.

## Broken example

```sql db/schema.sql
create table customers (id int primary key, name text);
create table orders (
  id int primary key,
  customer_id int not null references customers (id) on delete cascade
);
```

## Fixed example

```sql db/schema.sql
create table customers (id int primary key, name text);
create table orders (
  id int primary key,
  customer_id int not null references customers (id) on delete restrict
);
```
