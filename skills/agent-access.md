---
name: agent-access
title: Agents with a direct way in
description: A coding agent on this computer could reach the database without asking.
stacks: any
---

## Why it matters

An agent that can read the main database login can delete rows, and nobody is asked first.

## Look for

Checked only on your own computer, by the same code as `gelato doctor`.

## Fix

Move the main login to your host's settings, and give agents Gelato's key instead.
