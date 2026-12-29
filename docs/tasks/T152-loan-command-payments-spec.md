---
id: T152
title: "Loan command: show the payments on each loan (spec)"
module: loan-command
type: spec-only
risk: money
spec: src/loan-command/SPEC.md#payments
allow_deps: false
depends_on: [T147, T150, T151]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Add a section § Payments to `src/loan-command/SPEC.md`: how `pnpm finance:loans` shows the payments on each loan that were recognised in the stored records, which records are unclear, and which payment days have no payment.
Roadmap G8 asks that payments are recognised by rules in the config. The functions exist since T147 (`src/loans/SPEC.md` § Payment detection, LP1 to LP12), but nothing calls them yet. The command reads the records as § How
the stored records reach these functions says there, and computes no amount itself. No code.

In scope:
- The arguments: a command of its own next to `show`, `enter` and `withdraw`, with `--show-amounts` as in `show`, and which range of days it covers. How the usage message changes.
- The start: which steps of § Start of a command it needs, in which order, and that it only reads: it asks nothing and stores nothing.
- Reading the records: each account in a loan's `detection.from_account` once, with `storedRecords` and `storedImportedTo` of `src/ingest`. An account that cannot be read, or that was never imported, makes the payments of its
  loans unknown. The command says so and never shows such a loan as one without payments. The other loans are not affected.
- The calls of `findLoanPayments`, `divideLoanPayments`, `missingLoanPayments` and `totalLoanPayments`: with which lists and which `days`, and what happens when the stored balances of a loan cannot be read, when there is no
  balance, and when a call throws `RangeError`.
- What is shown without the option: loan ids, numbers of payments, unclear records and missing payment days, the names of matchers in `notFound`, and fixed words. What `--show-amounts` adds, only in a terminal: days, amounts, the
  estimated fee, interest and principal, and the totals. An estimate is always called one, and a payment without an estimate is shown with its reason.
- What is never shown, with or without the option: a record id, a description, an account number, a payment reference and the name of another party (§ Privacy of payment detection). For an unclear record, what the user of the
  app needs to find it at the bank and to repair the rule in the config.
- How the output says from which day to which day the records reach, so that a payment from before the first import is not taken as missing.
- The exit codes, in line with § Exit codes: whether an unclear record or a missing payment changes the code.
- The imports: `src/loan-command` may then also import the index file of `src/ingest` and four more functions of `src/loans`. The section names the approved criteria and tests that this changes, among them LC1 and LC2.
- At most 12 acceptance criteria, with invariants and synthetic examples, and what the entry file and the check by hand need, if anything. If it needs more, the SPEC divides them over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the code, and a chore that adds the payments to `docs/runbooks/monthly-loan-balances.md`.

Not in this task:
- Code, and any change to the output of `show`, `enter` and `withdraw`.
- Any change to how payments are found, divided, missed or added up, to the detection rules in the config, or to a stored record.
- Giving an unclear record to a loan by hand, an alert for a missing payment, and a page.
- The comparison with the pre-filled tax return (T153).

## Acceptance criteria (copied from the approved SPEC section)
For the follow-up task that builds `payments`. V1 to V9 are in § Synthetic examples of `src/loan-command/SPEC.md`.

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
- **Phase and state:** spec, done; waits for the spec gate.
- **Done:** `src/loan-command/SPEC.md` § Payments with LY1 to LY12, invariants, examples V1 to V9, the approved tests that change, § Out of scope and § Open questions; the rules in the module's `CLAUDE.md`; the entry in `src/loans/SPEC.md` § Out of scope.
- **Next step:** the spec gate. After the merge, create the two follow-up tasks of § Out of scope in their order: the command, then the runbook.
- **Failing checks:** none known; no test or check was run, because only text changed.
- **Not computed:** the guard refused a script that would have computed V1 to V9 with the functions, so they were worked out by hand from the rules and the approved examples of `src/loans/SPEC.md` [L]. The tests phase of the follow-up task confirms them and stops if one differs.
- **Files changed:** `src/loan-command/SPEC.md`, `src/loan-command/CLAUDE.md`, `src/loans/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Both specs name this piece: `src/loan-command/SPEC.md` and `src/loans/SPEC.md` § Out of scope, "Loan command: show the payments, what is unclear and what is missing (spec, then the command)". [V] (read there)
- Only the command can join the parts: `src/loans` may not import `src/ingest`, and its SPEC says that the caller reads the records. [V] (read in `src/loans/CLAUDE.md` and § How the stored records reach these functions)
- `src/loan-command` may not import `src/ingest` today, so its `CLAUDE.md` and § Imports and disk change. [V] (read there)
- A command of its own, and not more lines in `show`: `show` has approved examples for its whole output, and must work when no record has been imported. [U]
- `LoanCommandIo` probably needs no new field, because the clock and the output are in it already. The spec phase checks this. [U]
- The risk is money: the command shows amounts and an estimate of interest. The security rules of the module hold too. [U]
- The task waits for T151, because both change § Out of scope of the same two specs. [U]
- No new dependency, host, port or secret is needed. If the spec phase finds that one is, that is a question for the owner. [U]

Decided in the spec phase, in an unattended run:
- The command is `payments`, without an argument for a loan, a year or a range of days: all stored records, with totals for each calendar year. An argument can be added later without changing the lines. [U]
- `LoanCommandIo`, the entry file, the config and the facts need no change. [V] (read in the code of T146 and T150)
- The imported day of an account is read before its records. The other order could make a payment look missing when an import runs at the same time. [V] (follows from § Missing payments; an import commits both at once)
- An account that was never imported gives `payments unknown, not imported` and code 0; one that cannot be read gives an `error` line and code 2. Unclear records, missing payment days and returns never change the code. [U]
- Without days that the records cover, `missing` is `unknown` and never 0. [U]
- A loan whose balances cannot be read, or with a `RangeError`, has only an error line. It still takes part in `findLoanPayments`, so that no record is wrongly given to another loan. [U]
- An unclear record is shown under each of its candidates, grouped by the rules that were not found. Neither the account id nor the estimated balance after a payment is shown. [U]
- A year is marked `(in part)` unless the covered days start on or before 1 January and end after 31 December. [U]
- The rate and its label are not shown next to an estimate, because the functions do not return them. Changing `src/loans` is not in this task, so it is a known limit. [U]
- 12 criteria in one follow-up task: the two forms of the command share every step. [U]
- No step is added to the check by hand of the entry file, because `payments` uses the terminal only as `show` does. The check with the user's own data below stays. [U]

## Before first use
- With the user's own data, outside this repository: check that the payments on each loan are found, and that no other record is shown as one.
