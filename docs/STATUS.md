# Project status

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Phase
Setup done (public gate G4, A20 PASS 2026-12-07; see `docs/tooling.md`, `docs/ai-workflow.md`). `main` takes changes by PR only.

## Current task
T109 (store: remember the keys of sent alerts): **implement phase done**, waits for the review and the merge gate (`sentAlerts` of an open store, `src/store/SPEC.md` § Sent alerts, SA1 to SA8; migration 5; nothing calls it yet). T108 (alerts: the alert for an import that fails or stops): **merged** (`importAlerts`, `src/alerts/SPEC.md` § Import that fails or stops, IA1 to IA10; nothing calls it yet). T107 (check command: show how far each account is imported, `--show-imports`): **merged** (`src/check-command/SPEC.md` § Output, Imports, CP1 to CP12; the exit code also in `src/reconcile/SPEC.md` § What runs the check). T106 (config: the number of days without an import): **merged** (the config takes `alerts.import_max_age_days`, `src/config/SPEC.md` § Import age, MA1 to MA10; nothing reads it yet, the alert command will). T105 (ingest: read how far the import of an account has come): **merged** (`storedImportProgress`, `src/ingest/SPEC.md` § Import progress, F44 to F49; called by the check command, T107). T104 (alerts: the alert for the tax-card gap): **merged** (`taxCardAlerts`, `src/alerts/SPEC.md` § Tax-card gap, TA1 to TA4; nothing calls it yet). T103 (alerts: an import that fails or stops, spec only): **merged** (`src/alerts/SPEC.md` § Import that fails or stops, IA1 to IA10; built by T108). T102 (check command: show the tax-card gap): **merged** (the last line of `pnpm finance:check`; `src/check-command/SPEC.md` § Output, Tax card, CG1 to CG12). T101 (tests only: import, balance check and push one after the other on the same store): **merged** (`src/push-command/push-command.chain.test.ts`, CH1 to CH8; no fault found in the code). T100 (tax: compute the tax-card gap): **merged** (`taxCardGap`, `src/tax/SPEC.md` § Tax-card gap, TG1 to TG8; called by the check command, T102). T099 (config: the interest that the tax card counts on): **merged** (the config takes `tax.card_interest_ore`, `src/config/SPEC.md` § Tax card interest, TI1 to TI10; read by T100). T098 (alerts: decide which alerts are due): **merged** (`consentAlerts`, `balanceAlerts` and `planAlerts`, `src/alerts/SPEC.md` § Alert conditions, AL1 to AL12; nothing calls them yet). T097 (tax-card gap, spec only): **merged** (`src/tax/SPEC.md` § Tax-card gap, TG1 to TG8; `src/alerts/SPEC.md` § Tax-card gap, TA1 to TA4; the gap function is built by T100). T096 (alerts: consent and balance conditions, spec only): **merged** (`src/alerts/SPEC.md` § Alert conditions, AL1 to AL12; built by T098). T095 (check command: show the transfers, `--show-transfers`): **merged** (`src/check-command/SPEC.md` § Output, CT1 to CT11). T094 (check command: entry file, `pnpm finance:check`): **merged** (`src/check-command/SPEC.md` § Entry file, CE1 to CE12). T093 (check command: the function that runs the balance check): **merged** (`runCheckCommand`, `src/check-command/SPEC.md` § Check command, CK1 to CK12). T092 (reconcile: match transfers between stored records): **merged** (`matchTransfers` and `findTransfers`, `src/reconcile/SPEC.md` § Transfer matching, TM1 to TM12; the pairs are shown by the check command, T095). T091 (config: transfer matching settings): **merged** (`src/config/SPEC.md` § Transfer matching options; read by T092). T090 (check command, spec only): **merged** (`src/check-command/SPEC.md`; built by T093 and T094). T089 (reconcile: balance check of stored records): **merged** (`checkBalances`, `src/reconcile/SPEC.md` § Balance check; run by `pnpm finance:check`). T088 (ingest: read the day up to which an account is imported): **merged** (`storedImportedTo`, `src/ingest/SPEC.md` § Imported day; used by T089). T087 (config: balance check settings): **merged** (the config takes `balance_check` and `balance_check_from`; read by T089). T086 (reconcile: transfer matching, spec only): **merged** (`src/reconcile/SPEC.md` § Transfer matching; built by T092). T085 (reconcile: balance check, spec only): **merged** (`src/reconcile/SPEC.md` § Balance check; built by T089). T084 (push command: push the stored records): **merged** (`pnpm finance:push` reads what the import command stored; `--records` stays as a test input). T082 (the consent and import commands refuse to start with two unsafe environment variables set): **merged**. T083 (tests of the import command remove their temporary directories): **merged**. T078 (consent command: entry file and hidden prompt, `pnpm finance:consent`): **merged** (two SPEC-QUESTION lines, built as recommended [U]). T081 (import command: the entry file, `pnpm finance:import`): **merged**. T080 (the function): **merged**. T079 (import command, spec only): **merged**. T077 (consent command: status and revoke): **merged**. T076 (store: three gaps in the treatment of wrong input): **merged**. T075 (consent command: renew a consent): **merged**. It also repairs the refusal test of T074 that failed by chance. T074 (give a first consent): **merged**. T069 is merged (one SPEC-QUESTION, built as its plan recommends), as is T068 (two open questions built as recommended, untested [U]).
Merged: T001–T007, T012, T064, T070 (T004–T007, T012, T064, T070 as specs only), T008–T063, T065–T069, T071–T078, T079 (spec only), T080–T084, T085 (spec only), T086 (spec only), T087–T089, T090 (spec only), T091–T095, T096 (spec only), T097 (spec only), T098–T102, T103 (spec only), T104, T105, T106, T107, T108, runner/CI and facts PRs. ADRs 0007, 0008, 0010 to 0021 accepted; 0009 accepted (T022).
B11 and B14 fail inside the AI sandbox only; they pass outside it and in CI. PE5 (push command, repeated signals) failed by chance under load: the timing of the test, not the command. Repaired in the tests phase of T080. Temporary directories that test runs left behind before T083 were not deleted by it.

## Next 3 tasks

First, a short browser check with `pnpm finance:demo` (synthetic data only): T043 to T046 pages, dark mode, narrow window [U], two label wordings (T039) [U].
1. Reconcile (roadmap G4): the push command's balance comparison (`src/reconcile/SPEC.md` § Out of scope).
2. Alerts (roadmap G5): for the tax-card gap, the runbook `tax-card-check.md` (`src/tax/SPEC.md` § Out of scope); its alert function is called later by the alert command. For an import that fails or stops, the alert and what it reads are done (T105 to T108). Next: the store of sent alert keys (T109), then e-mail and the alert command, which reads the setting and calls the alert functions (§ Out of scope there).
3. T064's other follow-ups (`src/ingest/SPEC.md` § Out of scope), a route for the SB1 adapter and repair of a stored state that is not valid among them. Open from T081: an account at a bank without a route gives exit code 2 at every run [U].
Known limits of the consent command (T077): a stored consent that the store cannot open cannot be forgotten (needs a change to the store); sessions of a bank no longer configured are only shown, not ended; the changed-link rules miss a match key that only an account outside the config had [U]. Whether ending an old session can end the new one at some bank is unknown [?] (ADR 0020). Out of date: comments on two fact names in the adapter's SPEC and `types.ts` [V].
Parked: unsaved-amounts warning on the scenario page; three SPEC-QUESTION lines of T046 [U]. Open from T020: aggregator `http://localhost` redirect or query string [U]; numeric IPv4 shorthand hosts [?].
T041 open: the by-hand proof that drift and token tests fail on a change in `client/` was not done [U]. T049: very long record ids as `imported_id` are untested [?].
Loans follow-ups: row dates, day-count interest; a page warning for dated entries without effect (T040).

## Waiting on the owner
- Before first use, with the aggregator's test bank and a test store: the checks by hand of the consent command (H1 to H7 in the task file of T078), and then of the import command (H1 to H6 in the task file of T081).
- Before first use: the check command's checks by hand with a test store and synthetic data: H1 to H5 (task file of T094), then H6 and H7 (task file of T095), after H1 of the import command; also H8, the line of the tax card (task file of T102); and H9 and H10, the lines of the imports (task file of T107).
- Before first use: look at where the tax card shows its interest, and which amounts are deductible interest (`src/tax/SPEC.md` § Open questions) [U].
- T063: restart a planner page that already runs, before first use of the push command.
- Before first use: the push command's checks by hand on a local test server with synthetic data: H1 to H10 (T062, was due before its merge), then H11 to H14 (T084), after H1 of the import command. Results go in the two task files' tables.
- Before first use: with each bank that gets the balance check (T085, T089), check whether it gives a balance as of an earlier day without a reference date; that would cause false gaps [?].
- T061: two SPEC-QUESTION lines in the task file (order of key check and migration 2; the record in example C10).
- T069: one SPEC-QUESTION line in the task file (whether a stopped account's state may be read at the start of its bank) [U]. T072: two in its task file (a name ending in a space; text after the PEM), built as the plan recommends, untested [U]. T074: three in its task file, built as recommended [U].
- T068: the lint rule on imports refuses an adapter import that the module rules allow (turned off on that line) [V].
- Planner page design: results on the list page are in none of the parts [U]. T032 open: demo message for an unmarked source file; W1 import reading (see the task file).
- Fact `lending.total_debt.student_loans_and_joint_debt` is [?] (guidance not readable on 2026-12-15); re-check from 2027-01-22: `pnpm task facts lending.total_debt.student_loans_and_joint_debt`. Not blocking.
- T014: one test helper line changed despite PL preamble (D14).
- Alerts: how a mail is sent (`src/alerts/SPEC.md` § Open questions), to decide before the e-mail spec task [?]. T109: whether a way is needed to start again when the list of sent alerts cannot be read; recommended: not now [U]. T104: one SPEC-QUESTION line in the task file (the threshold in the last property of § Invariants), recommended reading taken [U].
- T003: `pnpm task facts tax.withholding.amount_above_pay_rule` [L]. T004: facts `enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions` [?].
- T085: fact `enable_banking.balance_semantics` [?], not blocking. T005/T021: fact `enable_banking.access_limit_unit` [?]. T070: its eight facts under `enable_banking.api` are now [V] (2026-12-24); some details in them stay unknown [?].

## Assumptions to watch
- 2027 tax values in `data/tax/2027.json` were adopted on 2026-12-14 [V] (checked 2026-12-21); values set in
  other laws are still [L] until the re-check from 2027-01-04.
- Trekktabell 2027 was published on 2026-12-07 [V] (fact `tax.trekktabell.2027_available`); further
  rate updates after the budget vote are possible.
- Reuse terms of Skatteetaten's text withholding tables are unknown [?]; never committed.
- `@actual-app/api` amounts are integers, value times 100 [V] (fact
  `actual.api.amount_integer_minor_unit`, 2026-12-09); plain numbers, not bigint [L].

## Upcoming fact triggers

| Date | Trigger | Facts |
|---|---|---|
| Weekly in December (next 2026-12-23) | Trekktabell 2027 rate updates | `tax.trekktabell.2027_available` |
| 2027-01-04 | Re-check the 2027 tax values still marked [L] | `data/tax/2027.json` |
| 2027-01-05 | Next Actual Budget release check | `actual.release.latest` |
| 2027-01-15 | Student-loan floating rate re-check | `lanekassen.floating_rate.*` |
| 2027-01-22 | Lending guidance re-check | `lending.total_debt.student_loans_and_joint_debt` |

Last updated: 2026-12-27
