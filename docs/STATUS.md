# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T046 (planner-web, feature, risk money: live updates in the new scenario layout): **all code
is written; blocked by a test dispute**: one property test goes over the default time limit in the full run (see the task file).
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T045, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011, 0013 accepted; 0009 accepted (T022).

## Next 3 tasks

1. View the pages in a browser for the first time with `pnpm finance:demo` (synthetic data only).
   The T043 to T045 pages were not looked at in a browser [U]: also check dark mode and a narrow window.
2. Planner page: manual browser check of scripts and charts.
   Open [U]: wording of the deduction line label and the table first column header (T039).
3. T046: settle the time limit in the tests phase, then `pnpm check`; three SPEC-QUESTION lines are still open.
Also open from T020: whether the aggregator accepts an `http://localhost` redirect or a query string [U].
   ASCII hosts that the parser rewrites (numeric IPv4 shorthand) are left open in the config SPEC [?].

T041 open: the by-hand proof that the drift and token tests fail on a change in `client/` was not done [U].
Loans follow-ups: row dates and day-count interest (after core dates); a page warning for dated entries
without effect, and a config field for the payment kept after a past extra, if needed (T040).
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`.

## Waiting on the owner

- Planner page design: results on the list page are in none of the parts [U].
- Serial loans with only `monthly_payment_ore` no longer load (T033, intended).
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
| Weekly in December (next 2026-12-23) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Last updated: 2026-12-18
