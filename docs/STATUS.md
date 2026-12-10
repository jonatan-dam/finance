# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done (guards, toolchain, runner, CI, settings lock, public gate G4 with A20 PASS 2026-12-07;
details in `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by pull request only.

## Current task

T004 ingest, spec revised after a gate rejection (stable id is `entry_reference`, fact now [V]):
dedup and pending-to-booked SPEC (D1–D19, E1–E15), ADR 0009 proposed; awaiting the spec gate. T003 merged (#18). Merged earlier: T001 (#8), T002 (#11), T008 (#14, #15).

## Next 3 tasks

1. T004 ingest: spec gate, then tests. Needs T010 (config schema for the new `ingest` section and
   profile matching fields) before the implementation. Follow-up: config server URL/key tests.
2. T009 (store): fetch and load the withholding tables for the running app (after T003, merged).
3. T005 (see `docs/tasks/`), or the planner specs T006/T007 per the owner's priority.

Open item: reword `src/facts/SPEC.md` (facts:due) and the header comment in `src/facts/due.ts`,
which still name the removed script, at the next spec gate for `src/facts` [L].

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule`.
- T004: spec gate. Facts `enable_banking.pending_date_range` and
  `sb1.personal_client.pending_transactions` stay [?] (source silent or unreachable).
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

2026-12-10
