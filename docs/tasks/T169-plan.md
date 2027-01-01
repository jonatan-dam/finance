# Plan: T169 Docs: the runbook for monthly loan balances describes the year-end check

Source: the task file (its criteria are the source for this chore), `src/loan-command/SPEC.md` § Year-end check, above all "Questions of `year-end`", "Lines of `year-end`" and
"Known limits of `year-end`", and `src/loans/SPEC.md` § Year-end check, above all "The interest" and "The differences". Documentation only, no tests to write.

## Steps (at most 7)
1. Change `docs/runbooks/monthly-loan-balances.md` in two places. Done when `git diff` of the file shows one block of added lines, and one removed line in "Where to read the balance".
   - Add the part under "Text for the runbook" below, between "Checking the payments" (after its last part, "Changing a rule") and "When the rate or the loan changes". Small changes of wording
     are fine; every statement in it has to stay. Wrap lines at about 100 characters, as in the rest of the file.
   - In "Where to read the balance", the line `year-end debt and the year's interest per lender [L]; no command compares the year with it yet.` becomes, over two lines with the same indent:
     `year-end debt and the year's interest per lender [L]; how to compare them with the app is in "At` and `the end of the year" below.` The label [L] and the lines before it stay.
2. Change one row in `docs/runbooks/README.md`. Done when `git diff` of the file shows one line removed and one added.
   - The second column of the row for `monthly-loan-balances.md` becomes: "Once a month, for each loan; after the end of a year, to compare it with the pre-filled tax return".
3. Change one entry in each SPEC, both in § Out of scope. Done when `git diff` shows two lines removed and one added in `src/loan-command/SPEC.md`, and one removed and one added in `src/loans/SPEC.md`.
   - `src/loan-command/SPEC.md`: the two lines of `- Follow-up task: Docs: the runbook for monthly loan balances describes the year-end check. …` become, on one line: "- The runbook
     `docs/runbooks/monthly-loan-balances.md` also describes `year-end`: the steps for the end of the year, how to read its lines, and the usual causes of a gap and of a difference
     (`src/loans/SPEC.md` § The differences, with its labels): done by T169." Do not write the words `Follow-up task:` in it.
   - `src/loans/SPEC.md`, list "Year-end check (T153)": in the entry that starts with "Specified by T166, built by T167", only the last sentence changes, to: "The step in the runbook was done by T169."
     The entry already says that the code was built by T167.
4. Compare and check: no further files. Done when each check below holds and `pnpm check` passes, except the known sandbox failures under Risks.
   - Look up the labels of `tax.return.loan_figures`, `tax.return.loan_interest_basis` and `tax.return.joint_loans` in `data/facts.json`. They were [?] when this plan was written. If one differs,
     follow the task's Decisions: the runbook keeps to what `src/loans/SPEC.md` § The differences says then.
   - Read the new part once next to each acceptance criterion, each quoted output word next to "Lines of `year-end`", and the list of causes next to the table in § The differences.
   - `git diff main -- docs/runbooks/monthly-loan-balances.md | grep '^-[^-]'` prints exactly one line, the one named in step 1.
   - `git diff main -- src | grep '^[-+].*Follow-up task:'` prints exactly one line, the removed one about the year-end check.
   - `git diff main --stat` names only the files under "Files to touch" and this plan.

## Text for the runbook

````markdown
## At the end of the year

`pnpm finance:loans year-end` puts the debt at the end of a year and the interest of that year next
to the two figures that you read in the pre-filled tax return. It needs a terminal, and always shows
amounts, so use one that is not recorded. It refuses a year that is not over. All lines are in
`src/loan-command/SPEC.md` § Year-end check.

1. Enter the balance of 31 December of each loan, as in "Steps" above.
2. Wait until an import covers the needed days. The records have to reach past 31 December, up to
   about half a month into January, because a December payment can be booked late. So an import in
   the first days of January is often too early. If you run the command before that, a line
   `gap, records from … to …, needed from … to …` names the days.
3. In the tax return, find out which loans one pair of figures, a debt and an interest, is for.
   These loans are one group.
4. Run `pnpm finance:loans year-end <year> <loan> ...` once for each pair, with every loan of its
   group. `<loan>` is the `id` of the loan in the config. Then answer the two questions.
5. Read the lines.

The command never completes a group. A loan that is missing in it, or one too many, shows as a
difference of about the size of that loan.

### The two questions

- The first is for the debt, the second for the interest, both as the tax return shows them. Type
  kroner without a sign, whatever sign is shown there. Whole kroner are typed as they are.
- Press Enter when the figure is not there. That is not the same as `0`: without a figure there is
  no difference, while `0` is compared like any other figure.
- Never put a figure in an argument: arguments end up in the shell history.
- Nothing is stored, neither the figures nor the result. If you mistyped a figure, run the command
  again.

### Reading the result

- A difference is app minus tax return, so above 0 means that the app has more.
- The command calls no difference large or fine, and does not say which side is right.
- The interest is an estimate, also without a gap. `with gaps` after it means that something is
  missing or unclear; the difference is shown all the same.
- The amounts are of whole loans, also when you share a loan with someone.
- `later records` above 0 means that the debt may have changed after the balance was entered. Enter
  the balance of 31 December.
- `debt unknown`: enter the balance of 31 December. That also works later in the year.
- `interest unknown, not imported`: import the account that the loan is paid from.
- `interest unknown, no-estimate`: the gaps of the loan say why.
- A line with `error` gives exit code 2. A gap or a difference does not, so read the lines also when
  the exit code is 0.

When one loan of the group is unknown, the sum is unknown too, and there is no difference.

### What a gap means

`pnpm finance:loans payments --show-amounts` shows more about each gap.

- `records from … to …, needed from … to …`, or `no booked record, needed from … to …`: the records
  do not cover all needed days. If they end too early, run the command again after a later import.
  If they start too late, a later import often does not help: the year in which an account was first
  imported often has this gap.
- `no payment for <day>`: a payment day without a payment; see "A missing payment day" above. It is
  no fault when it was really not paid: the estimate is then right.
- `unclear records <n>`: they are in no amount; see "An unclear record" above.
- `payments without an estimate <amount> kr`: their interest is not in the estimate, which can then
  be too low. The line of the payment has the reason. For `no-balance`, enter a balance of a day
  before the payment. The last payment of a loan often has this gap, and nothing has to be put
  right.
- `returned <amount> kr`: money came back, and the app does not know how much of it was interest.
  Payments after it have no estimate until the next balance. Entering one for the day of the return,
  or a day soon after it, helps for the later payments; the gap itself stays.

### Usual causes of a difference

First look at the group and the gaps. What the tax return holds is not confirmed, so these are
possible causes, and several can hold at once or only in part [?]. "Lower" means that app minus tax
return is lower.

- The tax return counts interest for the period that it is for, not by the day of payment [?]: up to
  about one month's interest, below 0 in a loan's first year, and mostly small and above 0 when the
  debt falls.
- It counts fees as interest [?]: the interest is lower by the fees, which `fees not in it` shows
  for each loan.
- It counts interest that was added to the debt in a full payment holiday [?]: the interest is lower
  by that amount.
- It counts interest that has run and is not paid as debt [?]: the debt is lower by up to about one
  month's interest.
- It shows whole kroner [?]: less than one krone for each rounded figure.
- It shows only your part of a shared loan [?]: above 0 by about the same share of the debt and of
  the interest.
- The lender counts interest by day [L], while the app counts by month: a small difference of either
  sign.
````

## Files to touch
- `docs/runbooks/monthly-loan-balances.md`: one new part, "At the end of the year", and one line in "Where to read the balance".
- `docs/runbooks/README.md`: the row of this runbook.
- `src/loan-command/SPEC.md`: one entry in § Out of scope.
- `src/loans/SPEC.md`: the last sentence of one entry in § Out of scope.
- `docs/tasks/T169-loan-year-end-runbook.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: all code and tests, `data/`, both `CLAUDE.md` files, `package.json`.

## Acceptance criteria
- [ ] New part with the five steps in the given order: met by step 1, checked by reading in step 4.
- [ ] Records reach past 31 December, an import in the first days of January is often too early, the gap line names the days: met by step 1, checked by reading in step 4.
- [ ] The arguments are the group, by `id`; the command never completes it; a wrong group shows as a difference of about the size of the loan: met by step 1, checked by reading in step 4.
- [ ] The two questions, Enter against `0`, no figure in an argument, nothing stored, run again after a typing error: met by step 1, checked in step 4 against "Questions of `year-end`".
- [ ] Reading the result: app minus tax return, nothing called large or fine, always an estimate, whole loans: met by step 1, checked in step 4 against "Lines of `year-end`".
- [ ] Each kind of gap and what helps, `debt unknown`, `interest unknown, not imported`, a payment that was really not made: met by step 1, checked in step 4 against `src/loans/SPEC.md` § The interest.
- [ ] The usual causes with their labels, nothing else claimed, no side called right: met by step 1, checked in step 4 against `src/loans/SPEC.md` § The differences.
- [ ] "Where to read the balance" refers to the new part and keeps [L]; the other parts letter for letter: met by step 1, checked by the first `git diff` of step 4.
- [ ] The row in `docs/runbooks/README.md`: met by step 2, checked by `git diff main -- docs/runbooks/README.md`.
- [ ] One entry in each SPEC: met by step 3, checked by `git diff main -- src` and the `Follow-up task:` check of step 4.
- [ ] No real data, only the allowed files, `pnpm check` passes: met by step 4, checked by `git diff main --stat`, `pnpm public:check` and `pnpm check`.

## Risks
- What the tax return holds is [?]. `docs/facts-log.md` has readings of 2026-12-29 for the three facts that a second check did not confirm. Do not use them in the runbook: it follows the table in the SPEC and its labels.
- Some statements in the text go beyond the criteria, because without them a reader draws a wrong conclusion. They follow from the two SPECs [V]: how far into January the records have to reach (`src/loans/SPEC.md` § Due day,
  § The interest), `later records`, `no-estimate`, the exit code, and what an entered balance does after a return (§ Division rules).
- Privacy: the output is financial data. The text asks for a terminal that is not recorded, and the part "Never do this on the development machine" stays last. The text holds only output words, config names and placeholders.
- B11 and B14 fail in the AI sandbox only (`docs/STATUS.md`) [V]. Report them as such; any other failure is not expected from a change of text.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any. Its text on roadmap G8 still calls the step in the runbook the next one.

## Open questions
None

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
