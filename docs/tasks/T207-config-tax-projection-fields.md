---
id: T207
title: "Config: amounts for the tax projection and the own share of loan interest"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#tax-projection
allow_deps: false
depends_on: [T142, T157]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
The instance config can have the optional object `tax.projection` (`as_of`, `monthly_wages_ore`, `holiday_month_wages_ore`, `holiday_pay_base_ore`) and, per loan, the optional
field `own_interest_percent`. `src/tax/SPEC.md` § Config options (T157) already fixes their names, types, limits and defaults. The functions that project the tax of a year and read the
loan interest need them. A config without them stays valid: the loader then returns null for both keys.

The spec phase first writes a new section "Tax projection" with the anchor `tax-projection` in `src/config/SPEC.md`, as T142 did for its field, with at most 12 criteria for both
parts together. Then the schema, the types (`TaxProjectionConfig` is new and exported) and `config/example.json` (synthetic values) get the fields. The spec phase also corrects the two places in
`src/loans/SPEC.md` that § Config options names: § A shared loan ("The config has no field for a share") and the line about a config field for a share under "Not planned".

Not in this task:
- The function `projectTax`, the reading of the stored interest, and any other code in `src/tax` or `src/loans`.
- A change to the year-end check: its amounts stay those of the whole loans.
- A check of `as_of` against the clock or the income year, or of one amount against another. § Config options says that there is none.
- A new or changed fact, or a value from `data/`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Names, types, limits and defaults come from T157 and are not chosen again here. [V] (read in `src/tax/SPEC.md` § Config options)
- This task does not wait for the facts that the projection function needs: none of them changes the form of these fields. [V] (read in `src/tax/SPEC.md` § Rules that are not in data yet)
- Both keys are required in the types, so approved tests and helpers that write out a whole tax section or loan stop type checking. § Config options lists four files with seven objects, and each gets
  one line in the tests phase. The spec phase searches again, because code was added after T157. If the list is no longer complete, it corrects the list before the tests phase. [U]
- `fixtures/config/valid.json` stays without the new fields, so it shows that an existing config stays valid. [U]
- No message holds a value from the file, as for the other fields. [U]
- The risk is money: the amounts and the share decide the projected tax. [U]
