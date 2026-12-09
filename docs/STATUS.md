# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`), CI,
acceptance tests (evidence in `docs/tooling.md`), the settings lock (approved), and the workflow
write-up (`docs/ai-workflow.md`), and the public gate (G4): full-history scan (A19), then the
repository made public with its security settings and the `main` ruleset, read back by the owner
(A20 PASS, 2026-12-07). `main` now takes changes by pull request only. No application code yet.

## Current task

T008 chore (task file added, not started): `erasableSyntaxOnly` in tsconfig, STATUS refresh.
Start with `pnpm task next --id T008`. Merged: T001 (#8), T002 (#11), the runner hardening (#12:
current PASS before merge, findings routed by fixer, no skipped gates, tests phase for normal-risk
features, turn-budget hook), and `facts:due` from `src/facts/due-main.ts` in package.json, the
runner and CI, with the old script removed.

## Next 3 tasks

1. T008 chore (above).
2. T003 tax: 2026 withholding with golden tests. Spec drafted (2026-12-09), awaiting spec gate; the
   tests phase waits on 11 `tax.withholding.*` / `tax.text_tables.2026.url` facts [?].
3. T004 ingest: dedup and pending-to-booked (spec). Follow-up task: config server URL/key tests.

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- `pnpm task facts` for `actual.api.amount_integer_minor_unit` and the T003 withholding facts (the
  list is in the T003 task file's hand-off); then the T003 spec gate.
- Dependabot: confirm alert #1 (`minimatch`) closed after PR #4 and close PR #1 if still open.
  Details in `docs/tooling.md`. CI on `main` is green (2026-12-07).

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

## Last updated

2026-12-09
