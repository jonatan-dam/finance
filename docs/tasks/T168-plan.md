# Plan: T168 Docs: the runbook for monthly loan balances describes the payments command

Source: the task file (its criteria are the source for this chore), `src/loan-command/SPEC.md` § Payments, above all "Lines of `payments`", "Unclear records and missing payments" and
"Exit codes of `payments`", and `src/loans/SPEC.md` § Payment detection for what a rule and a missing day mean. Documentation only, no tests to write.

## Steps (at most 7)
1. Add the new part to `docs/runbooks/monthly-loan-balances.md`, between "Correcting a mistake" and "When the rate or the loan changes". Done when `git diff` of the file shows only added lines, in one block.
   - Use the text under "Text for the runbook" below. Small changes of wording are fine; every statement in it has to stay. Wrap lines at about 100 characters, as in the rest of the file.
   - Change nothing else, also not the sentence that no command compares the year with the tax return yet (see Risks).
2. Change one entry in `src/loan-command/SPEC.md` § Out of scope. Done when `git diff` of the file shows one line removed and one added.
   - The line `- Follow-up task: Docs: the runbook for monthly loan balances describes the payments command. …` becomes: "- The runbook `docs/runbooks/monthly-loan-balances.md` also describes `payments`: when to run it, how to
     read its lines, and what to do with an unclear record or a missing payment day (§ Unclear records and missing payments): done by T168." Write it on one line.
   - Do not write the words `Follow-up task:` in it. The `Follow-up task: Docs:` line about the year-end check, two lines further down, stays letter for letter: it belongs to T169.
3. Compare and check: no further files. Done when each check below holds and `pnpm check` passes, except the known sandbox failures under Risks.
   - Read the new part once next to each acceptance criterion, and each quoted output word, command and config name in it next to § Payments of the SPEC.
   - `git diff main -- docs/runbooks/monthly-loan-balances.md | grep '^-[^-]'` prints nothing.
   - `git diff main -- src | grep '^[-+].*Follow-up task:'` prints exactly one line, the removed one about the payments command.
   - `git diff main --stat` names only the files under "Files to touch" and this plan.

### Text for the runbook

```markdown
## Checking the payments

`pnpm finance:loans payments` shows which payments on each loan the app recognised in the bank's
records. It only reads: it asks nothing and stores nothing.

Run `pnpm finance:loans payments --show-amounts`:

- once a month, after an import that covers the payment day of each loan;
- again after you changed a rule in `loans[].detection`.

The option needs a terminal; use one that is not recorded. Without the option, the command shows
neither amounts nor days, so you cannot find a record at the bank with it. All lines are in
`src/loan-command/SPEC.md` § Payments.

### Reading the lines

- The first line of a loan counts its payments, the returns (money that came back), the unclear
  records and, as `missing`, the payment days without a payment.
- `records from … to …` shows which days the stored records cover. If the last day is long ago, look
  at the imports first.
- `payments unknown, not imported` means that nothing is known about the payments, not that there
  are none.
- `missing unknown` is not 0: there are no covered days to look at.
- A payment day counts as missing only when a late payment would have been seen too, about half a
  month later. So `missing 0` says nothing yet about a payment day of the last weeks.
- A year with `(in part)` is not covered completely, so its totals can be too low. The current year
  always has it.
- Fee, interest and principal are an estimate, calculated from a balance you entered. The lender's
  own statement decides. `no estimate` comes with its reason, for example `no-balance`.
- A line with `error` gives exit code 2. Unclear records and missing payment days do not, so read
  the lines also when the exit code is 0.

### An unclear record

The app is not certain that the record belongs to the loan, so it counts it in no amount. Find it at
the bank by its day and amount, in the account that `detection.from_account` of the loan names. Then
look at the reason in the line:

- `<matcher> not found`: the other rules of the loan fit, but the bank delivered nothing to compare
  this one with. If the record is a payment on the loan, correct that field of `loans[].detection`,
  or remove it. Removing it has a cost: another loan with the same other rules can no longer be told
  apart, and its payments can then be counted for this loan. So do not remove it when the line also
  says `also <loan>`. If the record is no payment on the loan, leave the rules as they are.
- `every rule fits, also <loan>`: the rules of two loans fit the same record. Give each loan a rule
  of its own, for example its `kid`.

### A missing payment day

Look at the unclear records near that day first: a payment that is unclear also leaves its payment
day without a payment, so one record can show in both numbers. Without such a record, either no
payment was made, or a rule differs from what the bank delivers. Compare the rules with the payment
at the bank.

### Changing a rule

Change rules only in the private instance config. A changed rule also holds for older records, from
the next run on, because the result is never stored. Run the command again and read the lines.
```

## Files to touch
- `docs/runbooks/monthly-loan-balances.md`: one new part, "Checking the payments".
- `src/loan-command/SPEC.md`: one entry in § Out of scope.
- `docs/tasks/T168-loan-payments-runbook.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: all code and tests, both `CLAUDE.md` files, `src/loans/SPEC.md`, `docs/runbooks/README.md` (T169 changes its row), `package.json`.

## Acceptance criteria
- [ ] New part after "Correcting a mistake": when to run it, that it only reads, that the option needs a terminal: met by step 1, checked by reading in step 3.
- [ ] What the loan line counts, what plain `payments` leaves out, `records from … to …`: met by step 1, checked by reading in step 3.
- [ ] `payments unknown, not imported`, `missing unknown` and `(in part)`: met by step 1, checked by reading in step 3.
- [ ] The estimate, the lender's statement, the reason with `no estimate`: met by step 1, checked by reading in step 3.
- [ ] An unclear record, with both reasons and the cost of removing a rule: met by step 1, checked in step 3 against § Unclear records and missing payments.
- [ ] A missing payment day, the unclear records near it first: met by step 1, checked in step 3 against the same section.
- [ ] Rules only in the private instance config; a changed rule also holds for older records: met by step 1, checked by reading in step 3.
- [ ] Exit code 2 only with `error`; a reference to § Payments and no copied table: met by step 1, checked by reading in step 3.
- [ ] The other parts letter for letter, no real data: met by step 1, checked by the first `git diff` of step 3 and `pnpm public:check`.
- [ ] `src/loan-command/SPEC.md` § Out of scope, one entry: met by step 2, checked by the `Follow-up task:` check of step 3.
- [ ] Only the allowed files change and `pnpm check` passes: met by step 3, checked by `git diff main --stat` and `pnpm check`.

## Risks
- The runbook's sentence that no command compares the year with the tax return yet is out of date since T167 was merged [V]. The criterion keeps it on purpose, and T169 replaces it. Do not repair it here.
- Two statements in the text go beyond the criteria, because without them a reader draws a wrong conclusion. Both follow from `src/loans/SPEC.md` [V]: a payment day is called missing only about half a month later
  (§ Missing payments, rule 1, with § Due day), and a removed rule can give another loan's payments to this one (§ How a matcher compares: one complete fit wins over fits in part).
- Privacy: the output with amounts is financial data. The text asks for a terminal that is not recorded and the part "Never do this on the development machine" stays last. The text holds only output words, config names and placeholders.
- Whether a bank delivers the `kid`, or the account or name of the lender, is unknown [?] (`src/loan-command/SPEC.md` § Open questions). The text therefore promises no rule that always works.
- B11 and B14 fail in the AI sandbox only (`docs/STATUS.md`) [V]. Report them as such; any other failure is not expected from a change of text.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any. Its text on roadmap G8 still calls these lines in the runbook the next step.

## Open questions
None

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
