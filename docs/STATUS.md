# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T029 (feature, planner: unit of the name and label length): tests written; they pass,
because no behaviour changes, so the runner's "must fail" check stops the phase (see the task's Progress).
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T028, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011 accepted; 0009 accepted (T022).
Runner state (`pnpm task status`) is the source of truth for phases.

## Next 3 tasks

1. T029, after the tests gate: plan, then implement: show that the tests can fail, and restore; no
   behaviour change.
2. Config follow-ups from T020 (`pnpm task new`): port `0` and non-ASCII host names in URLs; whether the
   aggregator accepts an `http://localhost` redirect or a query string [U].
3. Planner-web, after item 1; it can use T015's store ports (in-memory fakes first).

Loans follow-ups (`pnpm task new`): rate changes within a schedule; extra payments and payment
holidays; row dates and day-count interest (after core dates); `loans[]` config mapping and options.
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`.

## Waiting on the owner

- T029: review the tests, then `pnpm task unblock T029 "[tests]"` and `pnpm task approve T029 tests`.
- Fact `lending.total_debt.student_loans_and_joint_debt` is [?] (guidance not readable on 2026-12-15);
  re-check from 2026-12-22: `pnpm task facts lending.total_debt.student_loans_and_joint_debt`. Not blocking.
- T014: one test helper line changed despite PL preamble (D14).
- Turn-budget hook: confirm the nudge appears in a headless session near `--max-turns` [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L].
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T005/T021: fact `enable_banking.access_limit_unit` [?].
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
| 2026-12-17 | 2027 rates after the budget vote | `tax.2027.vote_date`, `data/tax/2027.json` |
| Weekly in December (next 2026-12-23) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Last updated: 2026-12-16
