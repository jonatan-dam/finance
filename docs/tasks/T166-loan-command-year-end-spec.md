---
id: T166
title: "Loan command: ask for the figures of the tax return and show the year-end check (spec)"
module: loan-command
type: spec-only
risk: money
spec: src/loan-command/SPEC.md#year-end-check
allow_deps: false
depends_on: [T164, T165]
paths: []
created: 2026-12-30
source: roadmap G8
---
## Goal
Add a section § Year-end check to `src/loan-command/SPEC.md`: how the user of the app compares the debt at the end of a year and the interest of that year with the pre-filled tax return, with `pnpm finance:loans`. Roadmap
G8 asks for this comparison. The function is `checkLoanYear` (`src/loans/SPEC.md` § Year-end check, T165); the command reads the data for it, asks for the figures and shows the result, and computes no amount
itself. `src/loans/SPEC.md` § Out of scope (T153) lists what this spec has to decide. No code.

In scope:
- The arguments: a command of its own next to the others, how the user of the app names the year and the loans that one pair of figures is for, and how the usage message changes. A figure is never an argument.
- The start: which steps of § Start of a command it needs and in which order, that it needs a terminal, and that a year that is not over in `sync.timezone` is refused before a figure is asked for.
- The questions for the two figures: their prompts, which forms are accepted (§ Amount), how the user of the app says that a figure is not there, the number of answers, and what ends the command. A figure that is not there is
  never 0.
- Reading the balances and the records, as `payments` does (§ Reading for `payments`): each account once, all configured loans in the search for payments, and `not-imported` or `not-readable` for a loan whose
  records say nothing. What happens when the stored balances of a loan in the group cannot be read, and when the call throws `RangeError`.
- The lines of the result. They always show that the interest is an estimate, every gap, the day of each balance, `recordsAfter`, why a debt or an interest is unknown, the fees, the labels of the rates, that every difference is
  app − tax return, and that the amounts are of whole loans. No difference is called large or fine.
- That nothing is stored, what is never shown or written to stderr, a stop signal while a question is open, and the exit codes in line with § Exit codes.
- What changes in the sections above: § Imports and disk, § Messages, the approved criteria and tests that this amends by name, the entry file and § Check by hand, if anything.
- At most 12 acceptance criteria, with invariants and synthetic examples. If it needs more, the SPEC divides them over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the code, and the chore that adds the step for the end of the year to `docs/runbooks/monthly-loan-balances.md`.

Not in this task:
- Code, and any change to the output of `show`, `enter`, `withdraw` and `payments`.
- Any change to `checkLoanYear`, to how a balance counts, or to how payments are found, divided and added up.
- Storing the figures or the result, reading the tax return from a file or from Skatteetaten, and filing or correcting one.
- A config field for the lender or for a share of a loan, a page, and the projection of the year's tax (roadmap G11).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- `src/loans/SPEC.md` § Out of scope (T153) names this spec, then its code, then the step in the runbook, in this order. [V] (read there)
- The task waits for T164, because the reading of the records and the usage message are then fixed in code, and for T165, because the lines show its result. [U]
- Recommended: the group is named with loan ids in the arguments, as `enter` takes one, because the ids are no financial data and a config field for the lender was decided against (T153). The spec phase decides. [U]
- The figures are typed at each check and not stored. [V] (`src/loans/SPEC.md` § The figures)
- `LoanCommandIo` probably needs no new field, because `ask`, `now` and `interactive` are in it already. The spec phase checks this. [U]
- What the tax return shows, how it counts interest and how it divides a shared loan are not confirmed: the facts `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` are [?]. The section
  claims none of them and points to § The differences. [U]
- The risk is money: the command shows debt, interest and differences. The privacy rules of the module hold too. [U]
- No new dependency, host, port or secret is needed. If the spec phase finds that one is, that is a question for the owner. [U]
