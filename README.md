# finance

A self-hosted personal-finance overview for Norway. It pulls transactions and balances from the user's
banks, reconciles them, pushes clean data to a self-hosted [Actual Budget](https://actualbudget.org/)
for envelope budgeting, and adds what Actual does not do: loan tracking and a Norwegian tax projection.

Status: **in development, not ready for use yet.** The commands for consent, import, push, check, alerts, backup, loans and
withholding tables and the local planner pages are built; the yearly tax projection is not. See `docs/STATUS.md`.

## What it does

- Fetches accounts, balances and transactions read-only, at most about 4 times a day, through
  SpareBank 1's Personlig klient API or the Enable Banking PSD2 aggregator (restricted mode).
- Stores raw responses, removes duplicates, turns pending transactions into booked ones, matches
  transfers between the user's own accounts and checks computed balances against bank balances.
- Pushes clean transactions to Actual Budget through `@actual-app/api`.
- Tracks loans off-budget: amortisation, interest/principal split, payment detection, monthly balance
  entry and a year-end check against the pre-filled tax return.
- Projects the year's income tax and withholding and warns when the tax card's interest estimate is far
  from the projection.
- Alerts on consent expiry, balance mismatches and tax-card gaps.

## Architecture

```
  bank APIs (read-only)                 production machine, VPN-only
  ┌───────────────────┐   ┌─────────────────────────────────────────────────────┐
  │ SB1 personal API  │──▶│ ingestion service                                   │
  │ Enable Banking    │──▶│  adapters → ingest → reconcile ─┬─▶ actual-sync ────┼─▶ Actual Budget
  └───────────────────┘   │                                 │                   │   (self-hosted)
                          │  loans, tax  ◀── facts (data/)  └─▶ alerts ─────────┼─▶ alert channel
                          │  store: encrypted SQLite        config: instance    │
                          └─────────────────────────────────────────────────────┘
```

Modules live in `src/<module>/` (core, config, facts, adapters/sb1, adapters/enable-banking, ingest,
reconcile, loans, tax, actual-sync, alerts, store). Each has a `SPEC.md`, a `CLAUDE.md` with its rules,
and a single public API file `index.ts`. Decisions are in `docs/adr/`.

Public facts (rates, limits, tax rules) are data, not code: `data/facts.json` and `data/tax/<year>.json`,
each value with a source, a check date and a label ([V] primary source, [L] likely, [U] unverified,
[?] unknown).

## Security model

- Self-hosted; reachable only over a VPN, never exposed to the internet.
- No secrets in the repository. Personal settings live in a private instance config outside it.
- Synthetic test data only; every fixture is marked `"_synthetic": true`.
- Read-only bank scopes; no payments or transfers.
- Tokens, keys and backups are encrypted; the store is encrypted at rest.
- No financial data in logs.
- No AI inside the running app (ADR 0005).
- Guards against leaks: `pnpm public:check`, salted-hash private terms, gitleaks, CI (ADR 0006).

See `SECURITY.md` to report a vulnerability.

## How the AI-assisted workflow works

The code is written by AI agents (Claude Code) and checked by a human:

- A runner (`pnpm task <id>`) starts a fresh session per task phase (spec, tests, plan, implement,
  review) with a role agent and skills.
- Gates approve the spec, the tests, the plan and the merge: a human, or in an unattended run a read-only
  reviewer session with a fixed checklist. Approved tests are not edited during implementation.
- Hooks inject the task and phase, block writes that break the rules, and run checks when a session
  stops.
- Deterministic checks decide pass or fail: types, lint, tests, golden tests, fixture flags, gitleaks
  and `public:check`.

Details: `docs/ai-workflow.md` and ADR 0004.

## Disclaimer

Personal project. Not financial, tax or legal advice. Not affiliated with any bank, Skatteetaten,
Lånekassen, Enable Banking or Actual Budget.

## License

MIT. See `LICENSE`.
