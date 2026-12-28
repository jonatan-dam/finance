---
id: T127
title: "Loans: monthly balances and the comparison with the forecast (spec)"
module: loans
type: spec-only
risk: money
spec: src/loans/SPEC.md#monthly-balances
allow_deps: false
depends_on: []
paths: []
created: 2026-12-28
source: roadmap G8
---
## Goal
Add a section § Monthly balances to `src/loans/SPEC.md`: the user of the app enters the balance of each loan once a month, and the app compares
it with the forecast that starts from the entry before it. Roadmap G8 asks for both, and `docs/runbooks/monthly-loan-balances.md` already describes the
steps. The section builds on `loanScheduleFromConfig` (§ Schedule from config, § Dated plan in the schedule from config), which takes a balance and
its date as arguments and has no caller yet. No code.

In scope:
- What one entry holds: the loan's id from the config, the day that the balance applies to, and the amount in øre with one fixed sign for a debt.
  Which amounts and days are refused, and what the app needs to know about today's date for that.
- Several entries for one loan: more than one in a month, one for an earlier day than the newest, and a second one for the same day because the first was
  wrong. Which entry counts then, without deleting or rewriting a stored one.
- The form of the stored document and how it is checked when it is read. The store keeps it as an opaque sealed document, like the import data
  (`src/store/SPEC.md` § Import data), and T128 builds that part.
- The comparison: the balance that the forecast expects on the day of an entry, from the entry before it, the payment days, the rates of that time, and
  the extra payments and holidays of the config. The difference in øre with its sign, and the results for a first entry, a loan without a rate, a
  term that has ended and a loan that is paid off. What cannot be compared is named as such and never as equal.
- Whether a difference is large: a tolerance from the config, because the runbook speaks of one and no such field exists. The section names the field, its form
  and its default. Also what becomes of the rate that the runbook lets the user enter, and of its reminder day.
- What the later pieces need: the newest entry of each loan with its day, and the entry that counts for the end of a year.
- At most 12 acceptance criteria, with invariants and synthetic examples. The examples show a payment day between two entries, on the day of an entry and
  in a shorter month.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the store part (T128), the config field, the
  functions in `src/loans`, the SPEC of the command with which the user enters and sees balances, that command, payment detection (T129) and the
  year-end check.

Not in this task:
- Code, and any change to how a schedule is computed.
- Payment detection and the year-end check: § Payment detection is T129, and § Year-end check has a spec task of its own after it.
- Daily interest by day count (§ Out of scope, Amortisation).
- The text, prompts and exit codes of the command, and any page.
- The planner's baseline from stored balances, which is roadmap G9.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The entered balance is the source of truth, and the forecast is only a check. No entry is ever corrected by the app. [V] (`src/loans/CLAUDE.md`)
- A correction is a new entry that counts instead of the older one. The older one stays in the store, because deleting or rewriting stored data is a decision
  of the owner. [U]
- Entering a balance is a command in a module of its own, like the other commands, with the amount asked for at the terminal so that it does not end up in the
  shell history. ADR 0013 also allows a page for it; a page can use the same functions later and is not needed for the goal. [U]
- The functions in `src/loans` read no clock: the caller passes the day, as for `loanScheduleFromConfig`. [U]
- The forecast uses a monthly rate, while a lender may count interest by day [L] (fact `lanekassen.interest.daily_accrual`). A small difference is therefore
  expected, and the tolerance is there for it. [U]
- The task adds no config field itself. It names the field, and a config task builds it. [U]
