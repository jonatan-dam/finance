# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase

Setup done (guards, toolchain, runner, CI, settings lock, public gate G4 with A20 PASS 2026-12-07;
details in `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by pull request only.

## Current task

T006 planner scenarios spec: draft done, awaiting spec gate (accept ADR 0007 there). New task files:
T012 loans amortisation spec, T013 core Rate helpers, T014 planner config options. T007: not started.
Merged: T001–T005 (T004 and T005 as specs only), T008–T011, runner/CI and facts PRs. ADR 0009 proposed.
Runner state (`pnpm task status`) is the source of truth for phases; this file follows it.

## Next 3 tasks

1. T006 spec gate, then T007 spec and T012 spec (the planner needs loans amortisation, T013, T014).
2. New task: T004 dedup and pending-to-booked tests and implementation (`src/ingest/SPEC.md`);
   accept or revise ADR 0009 there. Follow-up: config server URL/key tests.
3. New task: T005 Enable Banking adapter tests and implementation, after its API facts are checked.

Open item: `src/facts/SPEC.md` (facts:due) and `src/facts/due.ts` still name the removed script [L].

## Waiting on the owner

- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule`.
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T005: facts `enable_banking.api.*`, `enable_banking.access_limit_unit` [?]; before its tests task.
- T006: `pnpm task facts` for each `lending.*` fact [?], then approve or reject the spec.
- STATUS lag fix: approve the draft `.claude/skill-drafts/merge-status/` and point the runner's
  `status` session at it in `.claude/roles.json`.
- Dependabot alert #1 (`minimatch`, fix merged in PR #4): confirm it closed (`docs/tooling.md`).

## Assumptions to watch

- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 was published on 2026-12-07 [V] (fact `tax.trekktabell.2027_available`); further
  rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text-format withholding tables are unknown [?]; they are fetched, never
  committed.
- `@actual-app/api` takes amounts as integers ×100 [V] (fact `actual.api.amount_integer_minor_unit`,
  checked 2026-12-09); that they are plain numbers, not bigint, is [L].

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
