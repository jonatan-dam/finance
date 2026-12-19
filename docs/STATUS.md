# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T049 (actual-sync, spec only, risk security: the push run and server connection): **merged**. ADR 0015 proposed.
Merged: T001–T007, T012 (T004–T007, T012 as specs only), T008–T049, runner/CI and facts PRs. ADRs 0007, 0008, 0010, 0011, 0013, 0014 accepted; 0009 accepted (T022).

## Next 3 tasks

First, a short browser check with `pnpm finance:demo` (synthetic data only): the T043 to T046 pages, scripts,
charts, dark mode and a narrow window [U], and two label wordings (T039) [U]. Fix only real problems.
1. T050 Actual sync: implement the push run (no new dependency; its tests phase amends `push.boundaries.test.ts`);
   then the library client and work folder (spec, after the placeholder facts are checked; code with
   `allow_deps: true`); the config mapping and run settings (and a check that two accounts do not share one
   Actual account); storing the `pushed` list with wiring of fetch, store and push.
2. Ingest: scheduled fetch and storing import plans (spec phase; `planImport` exists, nothing calls it yet).
3. Reconcile: daily balance check (spec phase; the SPEC is a draft). Alerts come after it.

Parked: unsaved-amounts warning on the scenario page; three SPEC-QUESTION lines of T046 [U].
Also open from T020: aggregator `http://localhost` redirect or query string [U]; numeric IPv4 shorthand hosts [?].
T041 open: the by-hand proof that drift and token tests fail on a change in `client/` was not done [U].
Loans follow-ups: row dates, day-count interest; a page warning for dated entries without effect (T040).
Store follow-ups: FIFO at the baseline path blocks the open; SQLite may clamp a large `busyTimeoutMs`.

## Waiting on the owner

- Planner page design: results on the list page are in none of the parts [U]. T032 open: demo message for an unmarked source file; W1 import reading (see the task file).
- Fact `lending.total_debt.student_loans_and_joint_debt` is [?] (guidance not readable on 2026-12-15);
  re-check from 2026-12-22: `pnpm task facts lending.total_debt.student_loans_and_joint_debt`. Not blocking.
- T014: one test helper line changed despite PL preamble (D14).
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L].
- T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T005/T021: fact `enable_banking.access_limit_unit` [?].
- T049: six placeholder facts for the client spec: `actual.api.api_key_login`, `.sync_behaviour`, `.error_codes`,
  `.console_output`, `.node_runtime`, `.rules_on_update` [?]; very long record ids as `imported_id` untested [?].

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

Last updated: 2026-12-19
