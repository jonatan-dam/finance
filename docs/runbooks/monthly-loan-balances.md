# Runbook: monthly loan balances

Loans usually have no API route for a private person [L]; a student-loan lender's account-information
API is restricted [V]. The app therefore asks for each loan's balance once a month and uses it as the
source of truth; the amortisation model is a forecast and a check.

## When

Once a month, after the loan payments of that month have been booked. The day is a config option.

## Where to read the balance

- Mortgage or other bank loan: the lender's online bank or app, loan overview.
- Student loan: the lender's own web pages after login.
- Year end: the pre-filled tax return shows year-end debt and the year's interest per lender [L];
  see the year-end check in `src/loans/SPEC.md`.

## Steps (production machine, through the app's UI or CLI)

1. For each loan (by nickname), enter the balance shown by the lender and the date it applies to.
2. If the lender shows the current rate, enter it too when it differs from the configured rate.
3. Review the difference the app reports between the model and the entered balance. A difference
   above the configured tolerance usually means a rate change, an extra payment or a missed payment.

## Never do this on the development machine

Enter, copy or screenshot real balances. Never paste them into a chat or an issue.
