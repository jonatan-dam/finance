# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`), CI,
acceptance tests (evidence in `docs/tooling.md`), the settings lock (approved), and the workflow
write-up (`docs/ai-workflow.md`), and the public gate (G4): full-history scan (A19), then the
repository made public with its security settings and the `main` ruleset, read back by the owner
(A20 PASS, 2026-12-07). `main` now takes changes by pull request only. No application code yet.

## Current task

T001 core Money (safe-integer øre, `bigint` rates, ADR 0002): implement phase blocked by a
TEST-DISPUTE (one `roundTo` property test compares `result % step` with `Object.is`, which fails on
`-0` for every negative result). Plan steps 1–4 done (construction, parsing, arithmetic, rates); steps
5–6 (allocation, accounting, wire-up) not started.

## Next 3 tasks

1. T001 core: settle the TEST-DISPUTE at the tests gate, then finish implementation at plan step 5.
2. T002 config: instance-config schema, `config/example.json`, facts loaders with zod.
3. T003 tax: 2026 withholding with golden tests from Skatteetaten's text-format tables.

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- T001 tests gate: TEST-DISPUTE on `src/core/money.rates.test.ts` (`roundTo` property, line 337),
  details and a suggested fix in `docs/tasks/T001-core-money.md`; ESLint test-helper exemption note there.
- `pnpm task facts` for the pending fact `actual.api.amount_integer_minor_unit` (now due).
- Runner change (owner only): role sessions cannot fetch for `/reverify-facts`; let
  `pnpm task facts` take fact ids, and make new placeholders due on creation.
- Dependabot alert #1 (`minimatch`): update to 11.0.10 merged (PR #4); owner: confirm the alert
  closed. Details in `docs/tooling.md`.
- CI on `main` is green (2026-12-07). Owner: close Dependabot PR #1 if it is still open.

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 is not yet published [V].
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.
- `@actual-app/api` takes amounts as integer minor units [L]; fact
  `actual.api.amount_integer_minor_unit` is [?] until re-checked with web access.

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
