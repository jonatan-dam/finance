---
id: T099
title: "Config: the interest that the tax card counts on"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#tax-card-interest
allow_deps: false
depends_on: [T097]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The instance config can hold the deductible interest that the tax card for `tax.income_year` counts on. This adds the optional field
`tax.card_interest_ore` (Money or null, default null), which `src/tax/SPEC.md` § Config options (T097) defines, to the SPEC, schema and
types of `src/config` and to `config/example.json` (synthetic values). A config without the field stays valid, and the loader then
returns null, so `TaxConfig` always has the field. It is the first follow-up task of the tax-card gap in `src/tax/SPEC.md` § Out of
scope. The spec phase writes a new section § Tax card interest in `src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Computing the gap (`taxCardGap` of `src/tax`), showing it, or the alert for it. Each has its own follow-up task.
- A change to `tax.expected_interest_ore`, `tax.income_year` or `alerts.tax_card_gap_ore`, or a check across these fields.
- Computing the amount from the factor of the facts `tax.card.interest_factor.<year>`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name, type, default and example come from `src/tax/SPEC.md` § Config options and are not chosen again here. [V] (read there)
- The risk is money: the field is an amount that decides a gap in tax. [U]
- The amount is validated like `tax.expected_interest_ore` (integer øre, ≥ 0). Null means unknown and 0 is a known amount. [U]
- `src/tax/withholding.card.test.ts` builds a `TaxConfig` in two helpers without the new field, so its type check fails once the field is
  required in the type. The new SPEC section names that file, so that the tests phase may add the field there. The spec phase checks
  whether other approved tests build a `TaxConfig` or compare a whole returned config with its input. [L]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
