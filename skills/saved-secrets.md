---
name: saved-secrets
title: Secrets saved in the code or its history
description: A key or password written in a file, now or in an old commit.
stacks: any
---

## Why it matters

Deleting the file doesn't take it out of git. Anyone who gets a copy of the project gets the key.

## Look for

Checked only on your own computer. Secrets are taken out before anything is sent.

## Fix

Replace the key where it was made, then keep the new one in your host's settings.
