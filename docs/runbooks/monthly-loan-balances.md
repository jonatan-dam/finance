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

## When the rate or the loan changes

- A rate is not entered with a balance. When the lender shows another rate than the config, change
  `rate.value` of the loan in the private instance config. When the loan follows a published series
  (`rate.fact_prefix`), have the fact checked.
- A loan that replaces another one gets a new `id`. Otherwise its balance is compared with the old
  loan.

## Never do this on the development machine

Enter, copy or screenshot real balances. Never paste them into a chat or an issue.
