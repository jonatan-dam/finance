# Plan: T151 Docs: the runbook for monthly loan balances describes the loan command

Source: the task file (its criteria are the source for this chore), `src/loan-command/SPEC.md` § Loan command (Arguments, Show, Questions, Enter, Withdraw),
§ Starting the command and § Check by hand, `src/loans/SPEC.md` § Monthly balances and § What the runbook leaves open. Documentation only, no tests to write.

## Steps (at most 7)
1. Rewrite the runbook: `docs/runbooks/monthly-loan-balances.md`. Done when it has the parts below in this order, and `git diff` shows no change in the title, the
   first paragraph, the first two lines of "Where to read the balance" and the part "Never do this on the development machine".
   - **When**: once a month, after the loan payments of that month have been booked. The day is no config option and nothing sends a reminder;
     `pnpm finance:loans show --show-amounts` shows the day of each loan's newest balance.
   - **Where to read the balance**: only the line "Year end" changes. Enter the balance of 31 December, with that day, also when it is typed in January. A balance dated
     in January is never used for the end of the year. The pre-filled tax return shows year-end debt and the year's interest per lender [L]; no command compares the year
     with it yet. The reference to the year-end check in `src/loans/SPEC.md` goes, because that section is still empty [V].
   - **Before the steps** (new part, before "Steps"): a terminal that is not recorded, because typed amounts are visible; `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` in
     the environment; the other requirements in `src/loan-command/SPEC.md` § Starting the command; § Check by hand there, done once before first use, with synthetic data
     only.
   - **Steps**: the heading becomes "Steps (production machine, in a terminal)", without "UI". For each loan:
     - (1) At the lender, read the debt and the day it applies to. It is the debt after the payments up to and including that day. When the lender shows it with and
       without the interest that has run since the last payment, take the one without. A loan that is paid off is `0`.
     - (2) Run `pnpm finance:loans enter <loan>`. `<loan>` is the `id` of the loan in the config, not its nickname. Never put a day or an amount in an argument: arguments
       end up in the shell history.
     - (3) Type the day as `YYYY-MM-DD`, or press Enter for today.
     - (4) Type the debt in kroner without a sign, for example `1234567,89`.
     - (5) Read the summary: the balance, its day and the difference from the forecast. Nothing has been stored yet. A digit too many shows as a large difference.
     - (6) Type `yes` to store it. Any other answer stores nothing.
     - (7) How to read the difference, which is in the summary and later in `pnpm finance:loans show --show-amounts`. It is entered minus forecast, so above 0 means more
       debt than the forecast. It is called large, in either direction, above `loans[].balance_tolerance_ore` (in øre); the default 0 calls every difference large. A
       large one usually means a rate change, an extra payment or a missed payment. A small one can come from a lender that counts interest by day [L], while the forecast
       counts by month. The first balance of a loan has no difference, and `no forecast` means that nothing was compared, not that the balance fits.
   - **Correcting a mistake** (new part): for a wrong amount, run `enter` again for the same day; the entry added last counts. For a wrong day or a wrong loan, run
     `pnpm finance:loans withdraw <loan>`, type that day and `yes`, and then enter the balance where it belongs. The older entry stays in the store in both cases.
   - **When the rate or the loan changes** (new part): a rate is not entered with a balance. When the lender shows another rate than the config, change `rate.value` of the
     loan in the private instance config; when the loan follows a published series (`rate.fact_prefix`), have the fact checked. A loan that replaces another one gets a new
     `id`; else its balance is compared with the old loan.
   - The parts "Correcting a mistake" and "When the rate or the loan changes" come between "Steps" and "Never do this on the development machine", which stays last.
   - The only amount in the file is the prompt's fixed example `1234567,89`, next to the values `0`. Name no lender and no path. Wrap lines at about 100 characters.
2. Loan command SPEC: `src/loan-command/SPEC.md`, only § Out of scope. Done when `git diff` of the file shows one changed entry.
   - The two lines of `Follow-up task: Docs: …` become: "- The runbook `docs/runbooks/monthly-loan-balances.md` describes this command and follows `src/loans/SPEC.md` § What
     the runbook leaves open: done by T151."
   - The next line, `Follow-up task: Loan command: show the payments, …`, stays letter for letter. Do not write the words `Follow-up task:` in the new entry.
3. Loans SPEC: `src/loans/SPEC.md`, § What the runbook leaves open and one entry of § Out of scope. Done when `git diff` of the file shows only these two places.
   - § What the runbook leaves open: heading and the three rules stay letter for letter. Only the sentence before them changes, to: "`docs/runbooks/monthly-loan-balances.md`
     named three things that had no field. Since T151 it follows these rules:".
   - § Out of scope, Monthly balances: the end of the entry "The parts of that command, …" becomes "the entry file and the script (T150), and the chore that brings
     `docs/runbooks/monthly-loan-balances.md` in line with § What the runbook leaves open: done by T151." The order of the parts stays.
4. Compare and check: no further files. Done when each check below holds and `pnpm check` passes, except the known sandbox failures under Risks.
   - Read the runbook once next to each acceptance criterion, and each command, question and config name in it next to `src/loan-command/SPEC.md`.
   - `git diff main -- src | grep '^[-+].*Follow-up task:'` prints exactly one line, the removed `Docs:` line.
   - `grep -niE 'nickname|page|UI|day of the month' docs/runbooks/monthly-loan-balances.md` finds only "not its nickname" and the unchanged line on the lender's own web pages.
   - `git diff main --stat` names only the files under "Files to touch", this plan and the task file.

## Files to touch
- `docs/runbooks/monthly-loan-balances.md`: "When", the line on the end of the year, the steps, and three new parts.
- `src/loan-command/SPEC.md`: one entry in § Out of scope.
- `src/loans/SPEC.md`: one sentence in § What the runbook leaves open, one entry in § Out of scope.
- `docs/tasks/T151-loan-balances-runbook.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: all code and tests, both `CLAUDE.md` files, `docs/runbooks/README.md` (its line still fits), `package.json`.

## Acceptance criteria
- [ ] "When": once a month after the payments, no config option, no reminder, `show --show-amounts` for the newest day: met by step 1, checked by reading in step 4.
- [ ] What is needed before the steps, with § Starting the command and § Check by hand: met by step 1, checked by reading in step 4.
- [ ] The steps for a balance in the stated order, `id` and not nickname, nothing in an argument: met by step 1, checked by reading in step 4.
- [ ] Which debt to enter, and `0` when paid off: met by step 1, checked by reading in step 4.
- [ ] How a mistake is put right, the older entry stays: met by step 1, checked by reading in step 4.
- [ ] How to read the difference, the tolerance and its default, the causes: met by step 1, checked by reading in step 4.
- [ ] A rate is not entered with a balance; a loan that replaces another gets a new `id`: met by step 1, checked by reading in step 4.
- [ ] End of the year: 31 December, never a January balance, no command compares yet, label [L] kept: met by step 1, checked by reading in step 4.
- [ ] The named parts stay as they are; no page, day option, nickname to type, real amount, lender, date or path: met by step 1, checked by `git diff` and the `grep` of step 4
      and `pnpm public:check`.
- [ ] `src/loan-command/SPEC.md` § Out of scope: met by step 2, checked by `git diff` and the `grep` for `Follow-up task:` in step 4.
- [ ] `src/loans/SPEC.md`, both places: met by step 3, checked by `git diff` and the same `grep`.
- [ ] Only the allowed files change and `pnpm check` passes: met by step 4, checked by `git diff main --stat` and `pnpm check`.

## Risks
- Privacy: the runbook could lead the user of the app to put an amount or a day in the shell history or in a recorded terminal. The part before the steps and step (2) of the
  runbook say not to.
- A text that promises more than the command does, for example a comparison with the tax return or a reminder: the runbook names only what `src/loan-command/SPEC.md` specifies,
  and step 4 compares them. [V] (T146 and T150 are merged)
- The cause "interest counted by day" is [L] in `src/loans/SPEC.md` § Known limits of the comparison. It keeps that label in the runbook.
- B11 and B14 fail in the AI sandbox only (`docs/STATUS.md`). Report them as such; any other failure is not expected from a change of text. [V]
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines at `/end-session`, do not add any. Its text on roadmap G8 still calls this runbook the next task.
- Later tasks add the payments (T152 names a chore for that) and the year-end check; the runbook is brought in line again then. [U]

## Open questions
None

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
