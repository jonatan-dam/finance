# Runbook: tax-card check

The tax card estimates deductible interest from the income year two years earlier times a factor
(×1.23 for 2025, ×0.91 for 2026) [V]. When interest has changed a lot, withholding can be too high or
too low for the whole year.

## When

When a new tax card is published (for the next income year, usually in December [L]) and after any
large change in loans or rates.

## Steps (production machine)

1. Log in to Skatteetaten and open the new tax card. Read its estimate of interest costs.
2. In the app, open the tax projection for that year and compare its expected interest with the tax
   card's estimate.
3. If the difference in tax exceeds the configured threshold, the app raises a tax-card gap alert.
   Decide whether to change the tax card at Skatteetaten (the app never does this).
4. Enter the expected interest for the year in the private instance config (or app UI), so that the
   projection and the alert use it.
5. Note the date of the check; the app reminds again when rates change.

## Never do this on the development machine

Copy the tax card, its numbers or screenshots of it. Never paste them into a chat or an issue.
