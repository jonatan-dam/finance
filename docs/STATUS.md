# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.
Keep this file short, because every session reads it: at most 60 lines, and no list of finished work. That is in the task files (`docs/tasks/`), `git log` and `pnpm task status`.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only. ADRs 0007 to 0024 are accepted.

## Current task
T209 (the runbook for downloading the withholding tables, `docs/runbooks/withholding-tables.md`): written, waits for review and merge. T208 (tables command: entry file, script and check by hand): merged; `pnpm finance:tables` can be started. T207 (config: amounts for the tax projection and the own share of loan interest): merged. T205 (the order of the accounts in the SB1 runbook): merged. T204 (ingest: the SB1 route tells the reader how long the answers for other accounts were, the code): merged. T203 (its spec): merged. T202 (the SB1 runbook without the row limit): merged. T201 (SB1 adapter: lists of transactions without the row limit): merged. T200 (tests only: a read error in the backup of the store, BU13 and BU14): merged. T199 (the alert service in the install guide and the alert runbook): merged. T198 (deployment: the service file of the alert command): merged. T197 (deployment: the service that starts the alert command, and the SB1 route in DP9, spec only): merged. T196 (tests only: early, extra and too many bytes from the mail server): merged. T195 (its spec): merged. T194 (runbook for the mail settings of the alerts, `docs/runbooks/alert-mail.md`): merged. T193 (alert command: entry file and script): merged; `pnpm finance:alert` can be started. T192 (its function): merged. T191 (alert command, spec only): merged. T189 (tests only: the balance check on the SB1 route): merged. T190 (SB1 adapter: notice a cut list without the row limit, spec only): merged. T157 (yearly projection of tax, spec only): merged. T161 (alerts: sending by e-mail, spec only): merged; ADR 0025 is proposed. T162 (its config): merged. T163 (its code): merged. T126 (install guide): merged. T125 (service and timer files): merged.

## Next 3 tasks
1. SB1 route (roadmap G10): the follow-ups of `src/adapters/sb1/SPEC.md` § Out of scope of cut lists, in that order: dividing a window within the quota (T206, spec; then the code, no task file yet), which needs the fact `sb1.personal_client.api.requests_per_hour` [?]. Then a spec for an item that can never be read, which keeps the imported day still, and one for the first day from which the records are complete (`src/ingest/SPEC.md` § Out of scope of an incomplete answer). Repair of a stored state that is not valid is a follow-up of T064 (same SPEC, § Out of scope).
2. Tax projection (G11): "Tax: project the tax and the withholding of a year" (TP1 to TP12, no task file yet), after its four facts are checked (`pnpm task facts <id>`).
3. Toolchain: move to the Node.js release that repairs a critical fault (see Later; no task file yet).

## Later, in order per goal
- Planner with stored data (G9, `src/planner-baseline/SPEC.md` § Out of scope): a demo with synthetic stored data (spec). Out-of-date text for the next spec phase: `src/reconcile/SPEC.md` § Open questions (a pair is only shown), and the lines that say T176 is to be built (`src/planner-web/SPEC.md` § Card balances, `src/planner-web/CLAUDE.md`, `src/planner-baseline/SPEC.md` § Out of scope). Also the lines that call the T189 tests a follow-up (`src/reconcile/SPEC.md` and `src/adapters/sb1/SPEC.md`, § Out of scope). In `src/store/SPEC.md`, the lines that call the T200 tests a follow-up (§ Out of scope) and the way to a read error unknown (§ Open questions). For the next spec phase of `src/adapters/sb1/SPEC.md`, two rules that T201 adds, each with a test: a longer answer with errors and no list, and a first list that is nested too deeply (`docs/tasks/T201-plan.md` § Open questions). Its tests phase also corrects the comments on a stub in `sb1.parse.types.test.ts` and `sb1.reader.types.test.ts`. For the next spec phase of `src/consent-command/SPEC.md`: § Options of the login still shows the fact `api.login_scope` as [?]; `data/facts.json` has [L].
- Loans (G8): the two cases that the tests of the terminal module leave open (`src/terminal/SPEC.md` § Out of scope); a test that unclear records with the same reason share one line (`src/loan-command/SPEC.md`, LY7); the payment reference, only if a bank fills it (`src/loans/SPEC.md` § Out of scope); row dates, day-count interest; a page warning for dated entries without effect (T040).
- Investments (G12, `src/investments/SPEC.md` § Out of scope): the page (W116 to W127, with the security pass of ADR 0023), forms for entries (spec), the forms, bringing in a file, a runbook.
- Tax projection (G11, `src/tax/SPEC.md` § Out of scope, in this order, no task files yet): the function (next task 2); reading the year's loan interest (spec, code); the command (spec, code); golden tests.
- Toolchain: Node.js 26.15.1 repairs a critical fault in `JSON.parse` that is in every earlier 26 release [V] (nodejs.org, 2026-12-17). `docs/tooling.md` and `engines` in `package.json` still name 26.13.1 (no task file yet).

## Known limits
- Consent command (T077): a stored consent that the store cannot open cannot be forgotten; sessions of a bank no longer configured are only shown; the changed-link rules miss a match key that only an account outside the config had [U]. Whether ending an old session can end the new one is unknown [?] (ADR 0020). Comments on two fact names in the adapter's SPEC and `types.ts` are out of date [V].
- Tests: B11 and B14 fail inside the AI sandbox only. Temporary directories that test runs left behind before T083 were not deleted by it.
- `README.md` still says that there is no application code [V] (no task may include that file).
- Parked: three SPEC-QUESTION lines of T046 [U]. T020: aggregator `http://localhost` redirect or query string [U]; numeric IPv4 shorthand hosts [?]. T041: the by-hand proof that drift and token tests fail on a change in `client/` was not done [U]. T049: very long record ids as `imported_id` [?]. T032: demo message for an unmarked source file; W1 import reading. Results on the list page are in no part of the page design [U].
- Built as the plan recommends, open SPEC-QUESTION lines in the task files [U]: T061 (2), T069, T072 (2), T074 (3), T104, T156, T165, T177 (2), T180, T184. T068: a lint rule is off on one line [V]. T014: one test helper line changed (D14).

## Waiting on the owner
- Done, all `ok`, with synthetic data (tables in the task files): the push command on 2026-12-27 (T062, T084, T114); consent, import, check, backup, restore and loans on 2026-12-31 (T078, T081, T094, T095, T102, T107, T120, T122, T150). H8 of the push command is repeated where the app is installed, if that is another machine. The line of `--show-imports` for a bank with the adapter `sb1` is not seen yet (T107, H9).
- Before first use: on a machine with systemd, with the test store, the test config and synthetic data, H1 to H12 of `src/deployment/SPEC.md` § Check by hand, after the commands' own checks; they can cover the starts by the scheduler (T081 H5, T094 H4, T120 H4, T193 H7). Also follow `docs/runbooks/install-linux.md` once on a test machine or virtual machine, with a test config and synthetic data, and note every missing or wrong step (T126, and the steps for the alert service of T199).
- Browser, `pnpm finance:demo`: what is left of "Manual check for T110" in `src/planner-web/SPEC.md`, the two checks in the task file of T174, the card balances on the list and compare pages, also in a narrow window (T176) [U], and two label wordings (T039) [U]. Once the investments page is built, "Manual check for T141".
- With the user's own data, outside this repository: each loan's payments are recognised, above all with a `kid` rule (T129); each baseline rule takes the records it should (T130); each card's balance, sign and day are right (T176); one year against the tax return, and the right group of loans (T153, T167).
- Tax card: where it shows its interest, and which amounts are deductible interest (`src/tax/SPEC.md` § Open questions) [U].
- Balance check: for each bank, whether it gives a balance as of an earlier day without a reference date, which would cause false gaps [?] (T085, T089). On the SB1 route, first the six steps of `src/reconcile/SPEC.md` § Balance check on the SB1 route (T187).
- SB1 route: the owner accepts since 2026-12-31 that the tokens can also transfer money. A login no longer waits for the row limit (T201, runbook T202). Before first use: the checks by hand in `docs/runbooks/sb1-personal-client.md`, the sign of money out first, and those in the task files of T160, T177, T178, T181, T183, T185 and T186. The agreement does not say whether automatic calls are allowed: ask before anything is scheduled.
- Before first use: compare one month of a busy account with the bank by hand (nothing missing from a list that counted as complete), and see that such a list becomes complete within a day or two and whether the bank answers `rate-limited` (T190, T201). Do the comparison also for an account with few items (T204, T205).
- Before first use: sending alerts by e-mail, with a mail server and mailbox of the owner's own, H1 to H8 of `src/alert-command/SPEC.md` § Check by hand (H7 can be part of the systemd check above), set up as in `docs/runbooks/alert-mail.md`; never by an AI session.
- T109: a way to start again when the list of sent alerts cannot be read; recommended: not now [U].
- T063: restart a planner page that already runs, before first use of the push command.
- Before first use: the tables command with its one real download, H1 to H6 of `src/tables-command/SPEC.md` § Check by hand, with a test config and a tables directory outside this repository (T208); never by an AI session.
- Facts still open, none blocking (`pnpm task facts <id>`): `tax.withholding.amount_above_pay_rule` [L]; [?]: `tax.return.loan_figures`, `.loan_interest_basis`, `.joint_loans`; `enable_banking.pending_date_range`, `.balance_semantics`, `.access_limit_unit`, `.api.transaction_payment_reference`; `payments.norway.iban_format`; `lending.total_debt.student_loans_and_joint_debt`; under `sb1.personal_client`: `.api.card_transactions`, `.api.non_unique_id`, `.api.new_login_effect`, `.api.requests_per_hour`. For the tax projection (T157), [?]: `tax.yearly_tax.standard_deduction_rule`, `.ordinary_income_rule`, `.national_insurance_rule`, `.bracket_tax_rule` (the function waits for these four), `.rounding`; `tax.interest_deduction.timing`, `.loan_fees`, `.joint_loans`; `tax.holiday_pay.base`.

## Assumptions to watch
- 2027 tax values in `data/tax/2027.json` were adopted on 2026-12-14 [V] (checked 2026-12-21); values set in other laws are still [L] until the re-check from 2027-01-04.
- Trekktabell 2027 was published on 2026-12-07 [V]; further rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text withholding tables are unknown [?] (checked 2026-12-29, re-check from 2027-03-29); never committed.
- `@actual-app/api` amounts are integers, value times 100 [V] (fact `actual.api.amount_integer_minor_unit`, 2026-12-09); plain numbers, not bigint [L].
## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| Weekly in December (next 2026-12-31) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| 2027-01-04 | Re-check the 2027 tax values still marked [L] | `data/tax/2027.json` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |
| 2027-01-22 | Lending guidance re-check | `lending.total_debt.student_loans_and_joint_debt` |
Last updated: 2027-01-02
