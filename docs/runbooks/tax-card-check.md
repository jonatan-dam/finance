# Runbook: tax-card check

The tax card estimates deductible interest from the income year two years earlier times a factor
(×1.23 for 2025, ×0.91 for 2026) [V]. When interest has changed a lot, withholding can be too high or
too low for the whole year.

## When

When a new tax card is published (for the next income year, usually in December [L]) and after any
large change in loans or rates.

## Steps (production machine)

1. Log in to Skatteetaten and open the new tax card. Read its estimate of interest costs.
2. In the private instance config, enter `tax.income_year` (the year of the card),
   `tax.card_interest_ore` (the interest on the card) and `tax.expected_interest_ore` (the interest
   expected for that whole year). The two amounts are in øre: kroner times 100. The three values
   belong together: for a new income year change all three, because the app cannot see that an amount
   is still that of the year before. 0 means no interest; `null` means unknown. After a change of `tax.income_year`,
   an instance that uses the withholding tables needs [those of the new year](withholding-tables.md#when).
3. Run `pnpm finance:check --show-amounts` in a terminal and read the last line, `tax card: …`. It
   shows the gap in yearly tax and whether too much or too little is withheld. The gap is an estimate
   of the tax for the whole year; it does not count what has already been withheld.
4. Compare the gap, in either direction, with `alerts.tax_card_gap_ore`. The line is in kroner, the
   option in øre. If the gap is larger, decide whether to change the tax card at Skatteetaten. The app
   never does this.

## If there is no gap to read

`unknown` never means that there is no gap.

- `tax card: unknown, no-card-interest` or `tax card: unknown, no-expected-interest`: enter that
  amount (step 2) and run the command again.
- `tax card: unknown, missing-year`: `data/` has no tax file for `tax.income_year`. Check the year; if
  it is right, wait for a version of the app that has the file.
- `tax card: unknown, proposal-year`: the tax values of that year are still a proposal. Wait until
  they are adopted in the app's data.
- `tax card: unknown, unknown-value, <source>`: the named value is not known in the app's data. Wait
  until it has been checked; never fill in a guess.
- `tax card: error, data-not-loaded`: run `pnpm facts:due`, which names each problem in the files of
  `data/`.

## Alert

An alert for the gap comes only when the mail settings are made and `pnpm finance:alert` is started
([alert-mail.md](alert-mail.md)); without that, do this check by hand. The alert comes again only after one of the three
entered values changes.

## Never do this on the development machine

Copy the tax card, its numbers or screenshots of it. Never paste them into a chat or an issue.
