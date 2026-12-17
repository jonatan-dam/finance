# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T036 (bug, risk money, loans: `rateSteps` required): tests written (five amendments), awaiting tests gate.
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T035, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011 accepted; 0009 accepted (T022).
Runner state (`pnpm task status`) is the source of truth for phases.

## Next 3 tasks

1. View the pages in a browser for the first time with `pnpm finance:demo` (synthetic data only).
2. Loans follow-ups, see below.
3. Open from T020: whether the aggregator accepts an `http://localhost` redirect or a query string [U].
   ASCII hosts that the parser rewrites (numeric IPv4 shorthand) are left open in the config SPEC [?].

Loans follow-ups: make `LoanSchedule.rateSteps` required (T036, needs a test change); extra payments and payment
holidays; row dates and day-count interest (after core dates).
Store follow-ups: FIFO at the baseline path blocks the open (SPEC change); SQLite may clamp a very
large `busyTimeoutMs`.

## Waiting on the owner

- T036 tests gate: type-only bug; the changed tests can only fail the type check, so the gate's
  "tests must fail at runtime" check cannot pass. Three retries changed nothing; approve by hand (task file).
- Serial loans with only `monthly_payment_ore` no longer load (T033, intended).
- SPEC.md status line for loans still says draft (T035 section); the guard refused the edit.
- SPEC.md status lines for config and loans still say draft (T033 and T034 sections).
- SPEC.md status lines for planner-web, secret-refs, store and config still say draft (T032 sections).
- T032 open: demo message for an unmarked source file; W1 import reading (see the task file).
- SPEC.md status line for config still says draft (URL port and characters section, T030).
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

Last updated: 2026-12-17
