# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`).
`main` takes changes by PR only.

## Current task
T015 store ports (scenarios, baseline reader, minimal Schema and Encryption): **merged**.
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T011, T013–T015, runner/CI and facts PRs. ADR 0009 proposed.
Runner state (`pnpm task status`) is the source of truth for phases.

## Next 3 tasks

1. T016 (chore): sync SPEC status lines and accept ADRs 0007, 0008, 0010, 0011; plan ready for the plan gate.
2. T017: loans amortisation tests and implementation. Planner and planner-web tasks name core's
   `rateToPercentString` [U]. Planner-web can use T015's store ports (in-memory fakes first).
3. New task: T004 dedup and pending-to-booked tests and implementation (`src/ingest/SPEC.md`);
   accept or revise ADR 0009 there. Follow-up: config server URL/key tests.
Then: T005 Enable Banking adapter tests and implementation, after its API facts are checked.

Loans follow-ups (`pnpm task new`): rate changes within a schedule; extra payments and payment
holidays; row dates and day-count interest (after core dates); `loans[]` config mapping and options.
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`; planner-web SPEC still says store waits for its Encryption section [L].
Open item: `src/facts/SPEC.md`, `src/facts/due.ts` name the removed script (facts:due) [L].

## Waiting on the owner

- T015: `pnpm task facts node.sqlite.stability` [?].
- T014 config SPEC: status line still says draft; one test helper line changed despite PL preamble (D14).
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule`.
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T005: facts `enable_banking.api.*`, `enable_banking.access_limit_unit` [?]; before its tests task.
- T006: `pnpm task facts` for each `lending.*` fact [?]; lending checks stay `unknown` until then.
- SPEC.md status line for core, loans, planner, planner-web, store still says draft; ADRs 0007, 0010, 0011 still proposed.
- Dependabot alert #1 (`minimatch`, fix merged in PR #4): confirm it closed (`docs/tooling.md`).

## Assumptions to watch
- 2027 tax values in `data/tax/2027.json` are a proposal [V] with budget-deal changes [L]; the vote is
  reported for 2026-12-14 [U].
- Trekktabell 2027 was published on 2026-12-07 [V] (fact `tax.trekktabell.2027_available`); further
  rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text withholding tables are unknown [?]; never committed.
- `@actual-app/api` amounts are integers, value times 100 [V] (fact
  `actual.api.amount_integer_minor_unit`, 2026-12-09); plain numbers, not bigint [L].

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| 2026-12-15 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December (next 2026-12-16) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| Mid-December | 2027 tax card published | `tax.card.2027.delivery` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Last updated: 2026-12-12
