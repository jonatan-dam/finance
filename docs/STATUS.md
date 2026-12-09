# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done: guards, skeleton, toolchain, Claude Code layer, task runner (`pnpm task`), CI,
acceptance tests (evidence in `docs/tooling.md`), the settings lock (approved), and the workflow
write-up (`docs/ai-workflow.md`), and the public gate (G4): full-history scan (A19), then the
repository made public with its security settings and the `main` ruleset, read back by the owner
(A20 PASS, 2026-12-07). `main` now takes changes by pull request only. No application code yet.

## Current task

T003 tax (spec phase; see Next 3 tasks). Merged: T008 `erasableSyntaxOnly` and STATUS refresh
(#15), facts re-verification (#16), T001 (#8), T002 (#11), the runner hardening (#12:
current PASS before merge, findings routed by fixer, no skipped gates, tests phase for normal-risk
features, turn-budget hook), and `facts:due` from `src/facts/due-main.ts` in package.json, the
runner and CI, with the old script removed (#13), and the T008 task file (#14).

## Next 3 tasks

1. T003 tax: 2026 withholding with golden tests. Spec drafted (2026-12-09). The 11 withholding facts
   are re-verified and the 2026 text file inspected (bands, highest lines, layout); still unknown:
   field units, lookup between lines, withholding above the highest line, periods per year. Next: a
   spec session updates the SPEC, then the spec gate.
2. T004 ingest: dedup and pending-to-booked (spec). Follow-up task: config server URL/key tests.
3. T005 (see `docs/tasks/`), or the planner specs T006/T007 per the owner's priority.

Open item: reword `src/facts/SPEC.md` (facts:due) and the header comment in `src/facts/due.ts`,
which still name the removed script, at the next spec gate for `src/facts` [L].

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: a spec session updates `src/tax/SPEC.md` from the verified withholding facts (2026-12-09);
  then the T003 spec gate.
- Dependabot alert #1 (`minimatch`): fix merged (PR #4); confirm the alert closed and close
  Dependabot PR #1 if open. CI on `main` green (2026-12-07). Details in `docs/tooling.md`.

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 was published on 2026-12-07 [V] (fact `tax.trekktabell.2027_available`); further
  rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.
- `@actual-app/api` takes amounts as integers, the value times 100 [V] (fact
  `actual.api.amount_integer_minor_unit`, checked 2026-12-09); that they are plain numbers, not
  bigint, is [L].

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December (next 2026-12-16) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

## Last updated

2026-12-09
