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
The full text is in `src/loans/SPEC.md` § Acceptance criteria, Monthly balances (T127). This task has no code; the task that builds the functions meets the
criteria.

- [ ] MB1 Exports the five functions and four types of § Monthly balances with exactly those signatures; same rules for imports, I/O and literals.
- [ ] MB2 New entry: MN1 to MN4 give the stated documents with exactly four keys; today, 0, a withdrawal and a day before `start_date` are accepted.
- [ ] MB3 Refusals: MN5 to MN9 give the stated error in the order of the table, without anything that was entered.
- [ ] MB4 Which entry counts: MR1 to MR6 give the stated lists.
- [ ] MB5 Each stored document of MR7 that is not valid gives exactly `stored-invalid`; no documents give an empty list.
- [ ] MB6 `latestLoanBalance`: ML1 to ML4 give the stated balance or null.
- [ ] MB7 `yearEndLoanBalance`: MY1 to MY8 give the stated balance or null.
- [ ] MB8 Payment days: MC1 to MC8 give the stated rows, expected balance and difference, also on a payment day and in a shorter month.
- [ ] MB9 Interest, rates and holidays: MC9 to MC13; `rateSteps` holds only the steps of the counted rows.
- [ ] MB10 Extras: MC14 to MC19; an extra dated between the two balances is counted once, before and after the next payment day.
- [ ] MB11 First, no forecast, ended and tolerance: MC20 to MC28; after a `no-forecast` the list goes on.
- [ ] MB12 Wrong arguments throw `TypeError` without a value; nothing is mutated; property tests check every T127 invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Monthly balances of `src/loans/SPEC.md` with its criteria (MB1 to MB12), invariants, synthetic examples, the config option, out of scope and
  open questions; three lines in `src/loans/CLAUDE.md`. Commit: `T127: hand-off spec`.
- **Next step:** the spec gate. After the merge T128 builds the store part, and then a task of the module `config` adds the tolerance.
- **Failing checks:** none (`pnpm public:check` passes; no code changed, so no test was run).
- **Files changed:** `src/loans/SPEC.md`, `src/loans/CLAUDE.md`, `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- A debt is a positive number of øre. A negative amount and a day after today are refused; there is no lower limit for the day. [U]
- For each day the document that was added last counts. The order comes from the store (T128) and not from a time in the document, because a clock can be
  set back. [U]
- An entry can withdraw a day (`balance: null`). Without it, a balance entered for the wrong day or the wrong loan would count for ever, since no
  entry is deleted. The withdrawal is a new document too. [U]
- One stored document that is not valid gives an error for the whole loan, as for the stored records of `src/ingest`. [U]
- A payment on the day of an entry counts as made, as `scheduleInputFromConfig` already reads a balance (§ Mapping rules). [V]
- An extra payment that is dated after the last payment day and up to the entry is subtracted by the comparison. `loanScheduleFromConfig` puts it on the
  next row, and the next forecast skips it, so no comparison would count it otherwise. How a schedule is computed does not change. [V] (read in
  `src/loans/dated-plan.ts`)
- After a balance of 0 the forecast is 0 and needs no rate. Every other failure of the forecast is returned unchanged as `no-forecast`. [U]
- The tolerance is `loans[].balance_tolerance_ore`, per loan, because the difference between monthly and daily interest grows with the balance. It is
  optional with default 0, so that a config without it still loads and nothing is hidden. [U]
- The rate that the lender shows is not stored with an entry: the config stays the only source of a loan's rate. The day of the month gets no field and no
  reminder. The task of the command changes the runbook. [U]
- For the end of a year the newest balance up to 31 December counts, if no payment day and no extra payment lies after it, or if it is 0. Otherwise the
  debt is unknown and the user of the app enters the balance of 31 December. [U]
- Comparisons are computed again each time and not stored. [U]
- 12 criteria, so no split. No ADR and no new fact. [U]
- The numbers in the comparison examples were computed with the existing `loanScheduleFromConfig` and the rules of the section, in a calculation that is
  not kept. The other examples were made by hand. [V]
