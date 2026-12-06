# Runbook: tax golden runs

Golden tests compare the app's tax projection with results from Skatteetaten's own tax calculator
(skattekalkulator). Skatteetaten's APIs are closed to private people [V], so the runs are done by hand.

## Rule

Use SYNTHETIC profiles only: round, invented incomes and deductions that belong to nobody. Never enter
real income, real interest or anything copied from a real tax return or tax card.

## Steps

1. Choose a synthetic profile that exercises one rule (e.g. a bracket threshold, the interest deduction,
   the Finnmark/Nord-Troms zone). Write it down before opening the calculator.
2. Open Skatteetaten's skattekalkulator for the income year. Enter the synthetic profile.
3. Record every intermediate figure shown (ordinary income, tax on ordinary income, national insurance,
   bracket tax, total) in whole NOK.
4. Add a JSON file under `tests/golden/` with `"_synthetic": true`, the profile, the results, the
   calculator name and version or date, and `"label": "V"` (primary source) with the run date.
5. Open a task to add the test; the tests gate approves it like any other test.

## Never do this on the development machine

Nothing in this runbook needs real data, so it may run on the development machine. What must never
happen there (or anywhere for a golden test): entering real personal figures, or saving calculator
pages from a logged-in session.
