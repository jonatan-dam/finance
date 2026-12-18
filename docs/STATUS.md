# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T040 (feature, risk money, dated extras and holidays in the loan schedule): plan written; the tests phase is still partial (property tests, table P, D15 and two typing changes missing; see the task file).
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T039, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011, 0013 accepted; 0009 accepted (T022).

## Next 3 tasks

1. View the pages in a browser for the first time with `pnpm finance:demo` (synthetic data only).
2. T040 (feature, risk money): apply the config's dated extras and holidays in `loanScheduleFromConfig`; finish the tests phase, then implement the plan.
3. Planner page: manual browser check of scripts and charts; a tests-only task for W47/W48 (static scan, drift test).
   Open [U]: wording of the deduction line label and the table first column header (T039).
Also open from T020: whether the aggregator accepts an `http://localhost` redirect or a query string [U].
   ASCII hosts that the parser rewrites (numeric IPv4 shorthand) are left open in the config SPEC [?].

Loans follow-ups: row dates and day-count interest (after core dates); a page warning for dated entries
without effect, and a config field for the payment kept after a past extra, if needed (T040).
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`.

## Waiting on the owner

- T040: tests gate was approved on a partial test set; before implementing, `pnpm task unblock T040 tests`.
- Planner page design: approve the mockup (whole kroner, signed differences, list results), then add a task.
- T036: how the tests gate should accept a type-only bug (SPEC-QUESTION in the task file).
- Serial loans with only `monthly_payment_ore` no longer load (T033, intended).
- SPEC.md status lines still say draft: config and loans (T030, T033–T035, T037, T038), planner-web,
  secret-refs, store and config (T032); guard refused.
- T032 open: demo message for an unmarked source file; W1 import reading (see the task file).
- Fact `lending.total_debt.student_loans_and_joint_debt` is [?] (guidance not readable on 2026-12-15);
  re-check from 2026-12-22: `pnpm task facts lending.total_debt.student_loans_and_joint_debt`. Not blocking.
- T014: one test helper line changed despite PL preamble (D14).
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L].
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T005/T021: fact `enable_banking.access_limit_unit` [?].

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

Last updated: 2026-12-18
