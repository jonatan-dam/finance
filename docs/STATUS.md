# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done (guards, toolchain, runner, CI, settings lock, public gate G4 with A20 PASS 2026-12-07;
details in `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by pull request only.

## Current task

T005 Enable Banking adapter spec (A1–A28, X1–X25): awaiting the spec gate. T011 config: tests written
(E1–E12, fixture updated), awaiting the tests gate; one SPEC-QUESTION on a T002 test (task file).
T010 config: implemented, `pnpm check` green; awaiting review and the merge gate.
T004 ingest spec gates passed; ADR 0009 proposed. Merged: T001–T004, T008, T009, runner/CI and facts PRs.

## Next 3 tasks

1. T010 config: review and merge gate (update the `src/config/SPEC.md` "draft" status line at merge);
   then T004 tests and implementation as a new task. Follow-up: config server URL/key tests.
2. T011 tests gate (remove the untracked `.vitest/` first; decide its SPEC-QUESTION), then plan and implement; T005 tests phase after.
3. Planner specs T006/T007 per the owner's priority.

Open item: reword `src/facts/SPEC.md` (facts:due) and the header comment in `src/facts/due.ts`,
which still name the removed script, at the next spec gate for `src/facts` [L].

## Waiting on the owner

- Gate approvals for each task phase: spec, tests, plan, merge.
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule`.
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?]; re-check before T005 gate.
- T005: `pnpm task facts` for `enable_banking.api.*` and `enable_banking.access_limit_unit` (all [?]).
- Dependabot alert #1 (`minimatch`, fix merged in PR #4): confirm it closed (`docs/tooling.md`).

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

2026-12-11
