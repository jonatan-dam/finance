# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup in progress. Done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`),
CI (passing on `main`; repository private). Now: acceptance tests (A1–A18), then the settings lock,
the public gate and the hand-over. No application code yet.

## Current task

None (setup).

## Next 3 tasks

1. T001 core: Money as integer øre; decide `bigint` or safe integer (updates ADR 0002).
2. T002 config: instance-config schema, `config/example.json`, facts loaders with zod.
3. T003 tax: 2026 withholding with golden tests from Skatteetaten's text-format tables.

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Setup acceptance (see `docs/tooling.md`): the secret-path read probe and the gitleaks probe
  need files only the owner creates.
- A Dependabot PR proposes TypeScript 7; the toolchain stays on 6.0.x until typescript-eslint
  supports 7 [L].

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 is not yet published [V].
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December | Trekktabell 2027 published | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Run `pnpm facts:due` (once T002 lands) for the authoritative list.

## Last updated

2026-12-07
