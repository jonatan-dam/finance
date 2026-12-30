---
id: T164
title: "Loan command: show the payments on each loan"
module: loan-command
type: feature
risk: money
spec: src/loan-command/SPEC.md#payments
allow_deps: false
depends_on: [T147, T150, T152]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Build the command `payments` of `src/loan-command/SPEC.md` § Payments (T152). Afterwards `pnpm finance:loans payments` shows for each loan how many payments the rules in the config recognised in the stored
records, which records are unclear and why, and how many payment days have no payment. With `--show-amounts`, in a terminal only, it adds days, amounts, the estimated parts and the totals of each year. It joins
`storedImportedTo` and `storedRecords` of `src/ingest` with the four functions of payment detection in `src/loans` (T147), which nothing calls yet, and computes no amount itself.

In scope:
- The criteria LY1 to LY12, with the examples V1 to V9 and the T152 invariants.
- The new usage message, and the approved tests and helper that "Approved tests that change (T152)" names, only as stated there.

Not in this task:
- Any change to the output of `show`, `enter` and `withdraw`, to `LoanCommandIo` or to the entry file.
- Any change to how payments are found, divided, missed or added up (`src/loans`), to the detection rules in the config, or to a stored record.
- An argument for one loan or a range of days, giving an unclear record to a loan by hand, an alert and a page.
- The lines about `payments` in `docs/runbooks/monthly-loan-balances.md` (a chore of its own, § Out of scope), and the year-end check (T165, T166).

## Acceptance criteria (copied from the approved SPEC section)
V1 to V9 are in § Synthetic examples of `src/loan-command/SPEC.md`. LC1 to LC12 and LE1 to LE12 still hold, as amended there.

- [ ] LY1 (amends LC1) `src/loan-command/index.ts` exports no new name. The module's source files import only what § Imports and disk allows with the change of § Payments: of `src/ingest` only `storedRecords`, `storedImportedTo` and types, and of `src/loans` only the seven
      named functions and types. No new dependency. The test-writer changes the approved tests of "Approved tests that change (T152)" below, only as stated there.
- [ ] LY2 (amends the usage message of LC2) Each of these `args` gives 1, the new usage line and nothing on `out`, with and without a terminal and with `FINANCE_CONFIG` unset: `["payments", "x"]`, `["payments", "loan-c"]`, `["payments", "2030"]`, `["--show-amounts", "payments"]`,
      `["payments", "--show-amounts", "--show-amounts"]`, `["Payments"]`, and `["payments", <marker>]`, whose marker is in no line. `payments --show-amounts` with `stdoutIsTerminal` false gives 1 and `--show-amounts needs a terminal as standard output`, also with both environment variables unset,
      and no store file has been made. Plain `payments` gives the same lines and code with both values of `stdoutIsTerminal` and `interactive`.
- [ ] LY3 Start: an unset `FINANCE_CONFIG`, a config that is not valid, a missing facts file, an unset `FINANCE_SECRETS_DIR` and another key than that of the existing store each give 1, the message of § Messages and nothing on `out`, with both forms. When two steps would fail, the message is that of
      the first. A config without loans gives `no loan is configured` and 0 with `FINANCE_SECRETS_DIR` unset and without a facts file, and makes no store file.
- [ ] LY4 `payments`: V1 gives exactly the stated lines and code 0.
- [ ] LY5 `payments --show-amounts`: V2 gives exactly the stated lines and code 0: payments with an estimate and without one, a payment that is late, a return, a missing payment day, an unclear record of two loans, and the totals. Without stored balances, every payment has `no estimate, no-balance`, `paid` equals
      `without estimate`, and the numbers of the loan lines are those of V1.
- [ ] LY6 Accounts: V3 gives the stated lines and code. The same holds with a stored import state that is not valid (`stored-invalid`), and with a record that cannot be opened and an exception from the store (both `storage`). Two loans of one such account each have the line. An account with stored records and no imported day is
      `not imported`. A loan that is `not imported`, and no other error, gives code 0. The word `payments` is never followed by a number for any of these loans.
- [ ] LY7 Unclear and covered days: V4 and V5 give the stated lines and code 0. Two unclear records of one loan with the same `<why>` share one line, and two with another `<why>` have two, each followed by its own records with the option. A loan with all three matchers of which one fits gives
      `<matcher> and <matcher> not found`. When the only booked record is dated after the imported day, `missing` is `unknown`, and the payment is still counted and shown.
- [ ] LY8 Order and number of calls, with the functions of `src/ingest` and the store observed: each account that a loan names is read once, also when two loans name it, first its imported day and then its records; an account that no loan names is not read; `list` is called once for each loan whose account was read. `out` is first
      called after the last read. When a commit adds a record and a later imported day between the two reads of an account, no payment day is missing that the commit paid.
- [ ] LY9 One loan with an error: V6 and V7 give the stated lines and code 2, with both forms. With the balances of `loan-c` that cannot be opened, V6 has `storage` in its place. The loan with the error still counts in the search: in V6 with `KID 000111` in r7, which `loan-c` then fits completely, `loan-q` has `unclear 0`
      and no unclear line; with V5's records and rules and the balance of V6 for `loan-c`, `loan-q` has the lines of V5 and no payment.
- [ ] LY10 Years: V8 gives the stated lines and code 0. With the imported day 2030-12-31 and without the payment of 2031, the year 2030 is `(in part)`; with 2031-01-01 it is not; with the first record on 2030-01-02 it is again. A payment on 2031-01-02 with the due day 2030-12-20 counts in 2031.
- [ ] LY11 Privacy: with distinctive markers in the record ids, the descriptions, every value of `fields`, the account ids, the nicknames, the lenders and the three matchers, no marker is in a line on `out` or `err`, with both forms, in V1 to V8 and with an unexpected error. No line holds a rate or the id of a fact.
- [ ] LY12 Whole command and properties: the repository's own `main.ts`, started with pipes, gives V9; `payments --show-amounts` gives 1, an empty stdout and the message for the terminal. An exception from `out` changes neither the code nor the other lines; a `TypeError` from a function of `src/loans` gives `unexpected error`, 1 and nothing on
      `out`, and its text is in no line. After each form the import data and the loan balances are stored unchanged, and the store file is closed. Property tests (fast-check) check every T152 invariant below.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 5 steps of the plan. No test looked wrong and none was changed.
- **Done:** commits "T164: read the imported day and the records of each account", "T164: make the lines of the payments on a loan", "T164: find and report the payments of each loan" and "T164: add the command payments".
- **Done before, frozen now:** the tests for LY1 to LY12 and the T152 invariants (commit "T164: hand-off tests"). V1 to V9 give exactly the stated lines and codes with the functions of `src/loans`; none differs. No stub was needed: the public API does not change.
  - `src/loan-command/payments.start.test.ts`: LY2 (arguments, terminal) and LY3 (start, both forms, the first of two failures).
  - `src/loan-command/payments.lines.test.ts`: LY4 to LY7, LY9 and LY10, with V1 to V8 in both forms.
  - `src/loan-command/payments.calls.test.ts`: LY8 (order and number of calls, an import between the two reads), the exceptions of LY6, LY9 and LY12, and LY11 with an unexpected error.
  - `src/loan-command/payments.privacy.test.ts`: LY11, V1 to V8 with a marker in every private text.
  - `src/loan-command/payments.properties.test.ts`: LY12, every T152 invariant for `payments`.
  - `src/loan-command/payments.entry.test.ts`: LY12, V9 with the repository's own `main.ts` and pipes.
  - `src/loan-command/loan-command.exports.test.ts` (approved, changed only as T152 states): LY1.
  - `tests/helpers/loan-command.ts` (approved, only `USAGE` changed as T152 states) and `tests/helpers/loan-payments.ts` (new): records, import states and the examples.
- Proof: 96 tests in 7 files pass with the throwaway implementation. Shown to fail: 90 on the stubs, 1 on 13 deliberate faults, 0 by the type check only. Not checked (names that existed before): 5. Slow (over 1 s): the property test on the order of the records (1.3 s; its limit is 120 s).
- **Next step:** the code review. It also reads the grouping of unclear records in `payment-lines.ts` against the example in the plan's Risks, which no test covers.
- **Failing checks:** 9 tests of `src/actual-sync` (B11 and B14), a known failure of the AI sandbox only. `pnpm check` cannot finish as one command in the sandbox (`format:check` stops at an unreadable placeholder file, `.mcp.json`), so each part was run on its own: types, lint, tools tests, golden, fixtures, secrets and `public:check` pass; formatting passes on the project's folders and `package.json`, not on the other files in the root; `pnpm test`, in three shards, passes but for those 9; all 482 tests of `src/loan-command` pass.
- **Files changed:** `src/loan-command/payment-accounts.ts`, `src/loan-command/payment-lines.ts`, `src/loan-command/payments.ts` (new), `src/loan-command/arguments.ts`, `src/loan-command/command.ts`, `src/loan-command/output.ts`, `src/loan-command/start.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The section is approved (T152), so the spec phase only copies LY1 to LY12 and corrects what no longer fits the code. [U]
- V1 to V9 were worked out by hand and not run. [L] (`src/loan-command/SPEC.md` § Synthetic examples) The tests phase confirms them with the functions of `src/loans`, and stops if one differs.
- `src/loan-command` may import the index file of `src/ingest` for this command, only the two functions and types that § Payments names. [V] (`src/loan-command/CLAUDE.md`)
- Whether a bank delivers the payment reference is not known [?]. It does not hold up the code: the unclear lines name the rule that was not found. [U]
- The risk is money: the command shows amounts and an estimate of interest. [U]

Decided in the spec phase, in an unattended run:
- § Payments fits the code: the signatures and errors of the two functions of `src/ingest` and the four of `src/loans`, the start of `show`, and the approved tests that the section names. [V] (read in the code and the tests) No rule, criterion, invariant or example was changed.
- V1 to V9 were followed once more by hand through the code of `src/loans`, and no difference was found. They were still not run, so they stay [L] until the tests phase.
- Only wording changed in the two specs and the module's `CLAUDE.md`: they now say that T164 builds the command, and § Out of scope no longer lists it as a follow-up. The chore for the runbook stays there. [U]
- 12 criteria, not split: the two forms of the command share every step and most lines (decided in T152). [U]

Decided in the tests phase, in an unattended run:
- V1 to V9 are confirmed: run with the functions of `src/loans` in the tests, not only followed by hand. This replaces the two [L] lines above. [V] (`src/loan-command/payments.lines.test.ts`, `src/loan-command/payments.entry.test.ts`)
- The lines of V3 to V7 with `--show-amounts`, which the SPEC does not write out, were worked out from its rules and from V2, and hold with the functions too. [U]
- A `RangeError` from `findLoanPayments` is an unexpected error, because the SPEC names `out-of-range` only for dividing, missing days and totals. [U]
- A pending or vanished record with a booking date does not start the covered days, because the SPEC says `booked`. [U]

Decided in the plan phase, in an unattended run:
- Unclear records of a loan with the same `<why>` share one line, whatever their other candidates are. [V] (`src/loan-command/SPEC.md`, LY7) This replaces the first round's choice of a line each, which went against LY7.
- That line names every other candidate of any of its records, each once, as the SPEC-QUESTION above recommends. It is also the one open question of the plan. [U]
- No test is added for that case: the approved tests are frozen and the coding role may write none. The code review checks it against the example in the plan's Risks; a test of it is a follow-up. [U]
- The totals of the years are computed in both forms, although plain `payments` does not print them, because both forms must give the same exit code (V7). [V] (`src/loan-command/SPEC.md` § Start of `payments`, § Synthetic examples)
- The start of `show` is used for `payments` as it is, and three new files hold the reading, the calls and the lines. [U]

Decided in the implement phase, in an unattended run:
- The open question of the plan is built as it recommends: a shared unclear line names every other candidate of any of its records, each once, by loan id. [U] No other deviation or choice.

## Before first use
- With the user's own data, outside this repository: check that the payments on each configured loan are recognised, above all with a `kid` rule, and that no other record is shown as one. Never by an AI session.
