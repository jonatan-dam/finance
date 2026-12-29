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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Both specs name this piece: `src/loan-command/SPEC.md` and `src/loans/SPEC.md` § Out of scope, "Loan command: show the payments, what is unclear and what is missing (spec, then the command)". [V] (read there)
- Only the command can join the parts: `src/loans` may not import `src/ingest`, and its SPEC says that the caller reads the records. [V] (read in `src/loans/CLAUDE.md` and § How the stored records reach these functions)
- `src/loan-command` may not import `src/ingest` today, so its `CLAUDE.md` and § Imports and disk change. [V] (read there)
- A command of its own, and not more lines in `show`: `show` has approved examples for its whole output, and must work when no record has been imported. [U]
- `LoanCommandIo` probably needs no new field, because the clock and the output are in it already. The spec phase checks this. [U]
- The risk is money: the command shows amounts and an estimate of interest. The security rules of the module hold too. [U]
- The task waits for T151, because both change § Out of scope of the same two specs. [U]
- No new dependency, host, port or secret is needed. If the spec phase finds that one is, that is a question for the owner. [U]

## Before first use
- With the user's own data, outside this repository: check that the payments on each loan are found, and that no other record is shown as one.
