# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T064 (ingest: scheduled fetch and stored records, `src/ingest/SPEC.md` § Schedule, `src/store/SPEC.md` § Import data): **merged** (spec only, no code). ADR 0019 is marked proposed.
Merged: T001–T007, T012, T064 (T004–T007, T012, T064 as specs only), T008–T063, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011, 0013, 0014, 0015, 0016, 0017, 0018 accepted; 0009 accepted (T022).
B11 and B14 fail inside the AI sandbox only; they pass outside it and in CI.

## Next 3 tasks

First, a short browser check with `pnpm finance:demo` (synthetic data only): T043 to T046 pages, dark mode, narrow window [U], two label wordings (T039) [U].
1. Store: import data tables (`src/store/SPEC.md` § Import data, IM1 to IM7).
2. Config: fetch settings for ingest.
3. Ingest: due rule, fetch window and stored state (F1 to F6, F24).

Then the other follow-ups of T064 in `src/ingest/SPEC.md` § Out of scope (import run, consent, import command, push
source), and reconcile (daily balance check; the SPEC is a draft) with alerts after it.

Parked: unsaved-amounts warning on the scenario page; three SPEC-QUESTION lines of T046 [U]. Open from T020: aggregator `http://localhost` redirect or query string [U]; numeric IPv4 shorthand hosts [?].
T041 open: the by-hand proof that drift and token tests fail on a change in `client/` was not done [U]. T049: very long record ids as `imported_id` are untested [?].
Loans follow-ups: row dates, day-count interest; a page warning for dated entries without effect (T040).
Store follow-ups: FIFO at the baseline path blocks the open; SQLite may clamp a large `busyTimeoutMs`.

## Waiting on the owner

- T064: open fact checks: `pnpm task facts enable_banking.rate_limit_pause` and `enable_banking.background_history_depth` [?].
- T063: restart a planner page that already runs, before first use of the push command.
- T062: before first use of the push command, the check by hand (H1 to H10) on a local test server with synthetic
  data. It was due before merge; its results go in the task file's table.
- T061: two SPEC-QUESTION lines in the task file (order of key check and migration 2; the record in example C10).
- T057: two SPEC-QUESTION lines in the task file (form of the budget list; a wrong answer after a refused redirect).
- Planner page design: results on the list page are in none of the parts [U]. T032 open: demo message for an unmarked source file; W1 import reading (see the task file).
- Fact `lending.total_debt.student_loans_and_joint_debt` is [?] (guidance not readable on 2026-12-15); re-check from 2026-12-22: `pnpm task facts lending.total_debt.student_loans_and_joint_debt`. Not blocking.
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
| 2026-12-21 | Budget vote: check whether the 2027 tax values were adopted | `tax.2027.vote_date`, `data/tax/2027.json` |
| 2026-12-22 | Lending guidance re-check | `lending.total_debt.student_loans_and_joint_debt` |
| Weekly in December (next 2026-12-23) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |

Last updated: 2026-12-22
