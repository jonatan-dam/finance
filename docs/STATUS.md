# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done (guards, toolchain, runner, CI, settings lock, public gate G4 with A20 PASS 2026-12-07;
details in `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by pull request only.

## Current task

T009 store, tests done (`src/store/tables.*.test.ts`, `src/config/config.store-tables-dir.test.ts`,
stubs in `src/store/index.ts`); waiting for the tests gate. Merged: T001 (#8), T002 (#11), T003 (#18),
T008 (#14, #15), runner and CI changes (#12, #13, #19), facts re-verification (#16, #17, #20).

## Next 3 tasks

1. T009 store: fetch the withholding tables (pinned sizes and SHA-256 from facts) into a private
   directory and load the verified text; next: spec gate, then tests. Startup wiring is a later task.
2. T004 ingest: dedup and pending-to-booked (spec). Follow-up task: config server URL/key tests.
3. T005 (see `docs/tasks/`), or the planner specs T006/T007 per the owner's priority.

Open item: reword `src/facts/SPEC.md` (facts:due) and the header comment in `src/facts/due.ts`,
which still name the removed script, at the next spec gate for `src/facts` [L].

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T009: `pnpm task facts` on the five placeholders `tax.text_tables.2026.{zip_sha256,zip_bytes,
  entry_name,entry_sha256,entry_bytes}`; spec gate.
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
