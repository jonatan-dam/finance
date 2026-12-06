# ADR 0006: Public repository with private instance config

- Status: accepted
- Date: 2026-12-06

## Context

The code is useful to others and benefits from being public. Everything committed to a public
repository, including commit messages, branch names and PR text, is published permanently. A
personal-finance app naturally attracts personal details: banks, loans, income, places, hosts.

## Decision

- The repository contains only generic code, public facts and synthetic data.
- Personal settings, bank profiles in use, loan terms and tax inputs live in an instance config outside
  the repository (`config/instance*` is git-ignored); `config/example.json` is synthetic.
- Guards keep personal data out:
  - `pnpm public:check`: pattern checks (valid account numbers, national ID numbers, IBANs, card
    numbers, e-mail addresses, IP addresses, hostnames) on files and commit text.
  - Private terms: words that must never appear are stored only as salted SHA-256 hashes outside the
    repository and checked by the same guard.
  - gitleaks for secrets; the same checks run in a pre-commit hook and in CI.
- Owner-specific behaviour is always a config option documented generically.

## Consequences

- Specs and docs speak of "the user of the app".
- A blocked write is rephrased generically, never worked around.
- The private-terms list must be kept current by the owner, outside the repo.

## Sources

- Root `CLAUDE.md` hard rules; `tools/patterns.mjs` and `scripts/private-terms.mjs` (2026-12-06).
