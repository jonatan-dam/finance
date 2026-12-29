# Runbook: monthly loan balances

Loans usually have no API route for a private person [L]; a student-loan lender's account-information
API is restricted [V]. The app therefore asks for each loan's balance once a month and uses it as the
source of truth; the amortisation model is a forecast and a check.

## When

Once a month, after the loan payments of that month have been booked. The day is no config option,
and nothing reminds the user of the app. `pnpm finance:loans show --show-amounts` shows the day of
each loan's newest balance.

## Where to read the balance

- Mortgage or other bank loan: the lender's online bank or app, loan overview.
- Student loan: the lender's own web pages after login.
- Year end: enter the balance of 31 December, with that day, also when you type it in January. A
  balance dated in January is never used for the end of the year. The pre-filled tax return shows
  year-end debt and the year's interest per lender [L]; no command compares the year with it yet.

## Before the steps

- Use a terminal that is not recorded, because the amounts you type are visible.
- Have `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` in the environment. The other requirements are in
  `src/loan-command/SPEC.md` § Starting the command.
- Before first use, do `src/loan-command/SPEC.md` § Check by hand once, with synthetic data only.

## Steps (production machine, in a terminal)

For each loan:

1. At the lender, read the debt and the day it applies to. Take the debt after the payments up to and
   including that day. When the lender shows it both with and without the interest that has run since
   the last payment, take the one without. A loan that is paid off is `0`.
2. Run `pnpm finance:loans enter <loan>`, where `<loan>` is the `id` of the loan in the config, not
   its nickname. Never put a day or an amount in an argument: arguments end up in the shell history.
3. Type the day as `YYYY-MM-DD`, or press Enter for today.
4. Type the debt in kroner without a sign, for example `1234567,89`.
5. Read the summary: the balance, its day and the difference from the forecast. Nothing has been
   stored yet. A digit too many shows as a large difference.
6. Type `yes` to store it. Any other answer stores nothing.
7. Read the difference, in the summary or later with `pnpm finance:loans show --show-amounts`:
   - It is entered minus forecast, so above 0 means more debt than the forecast.
   - It is called large, in either direction, above `loans[].balance_tolerance_ore` (in øre). The
     default 0 calls every difference large.
   - A large difference usually means a rate change, an extra payment or a missed payment.
   - A small one can come from a lender that counts interest by day [L], while the forecast counts
     by month.
   - The first balance of a loan has no difference. `no forecast` means that nothing was compared,
     not that the balance fits.

## Correcting a mistake

- Wrong amount: run `pnpm finance:loans enter <loan>` again for the same day. The entry added last
  counts.
- Wrong day or wrong loan: run `pnpm finance:loans withdraw <loan>`, type that day and then `yes`,
  and enter the balance where it belongs.

The older entry stays in the store in both cases.

## When the rate or the loan changes

- A rate is not entered with a balance. When the lender shows another rate than the config, change
  `rate.value` of the loan in the private instance config. When the loan follows a published series
  (`rate.fact_prefix`), have the fact checked.
- A loan that replaces another one gets a new `id`. Otherwise its balance is compared with the old
  loan.

## Never do this on the development machine

Enter, copy or screenshot real balances. Never paste them into a chat or an issue.
