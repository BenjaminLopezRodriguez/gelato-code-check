# Gelato Code check

Reads your code on GitHub and looks for ways your app's data could be lost, leaked or changed by the wrong person. It's for apps written in JavaScript or TypeScript, with SQL, Drizzle or Prisma.

- **On a pull request** (a proposed change to your code), it lists only the problems the pull request adds. Confirmed ones fail the check. The rest are listed as "Worth a look".
- **On the main branch**, it lists everything and never fails.

It never runs, installs or changes your code. It can miss things and it can be wrong, so it isn't a full review.

## Set it up

At [gelato.host](https://www.gelato.host), choose New app, then "Watch your code". It writes the workflow file for you.

Without Gelato, save this as `.github/workflows/code-check.yml`. Replace `FULL_COMMIT_SHA` with the newest commit in this repository.

```yaml
name: Code check
on: pull_request
permissions:
  contents: read
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 2
          persist-credentials: false
      - uses: BenjaminLopezRodriguez/gelato-code-check@FULL_COMMIT_SHA
```

## What leaves GitHub

Without an `app` ID, nothing.

With one, Gelato gets the kind of each problem, its file name and its line, plus how many files were read. GitHub signs a short-lived token that says which repository, commit and pull request it was. Code, notes and keys are never sent. Pull requests from forks are checked but not reported.

If Gelato can't be reached, the check still finishes and its result stands.

The checks are in `commands.mjs`, and each problem is explained in `skills/`.
