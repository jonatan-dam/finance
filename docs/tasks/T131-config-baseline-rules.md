---
id: T131
title: "Config: rules for the baseline from stored data"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#baseline-rules
allow_deps: false
depends_on: [T130]
paths: []
created: 2026-12-28
source: roadmap G9
---
## Goal
The instance config can hold the rules by which stored records become the incomes, fixed costs and spending categories of the planner's baseline. This adds the optional
fields that `src/planner-baseline/SPEC.md` § Config options (T130) defines to the SPEC, schema and types of `src/config` and to `config/example.json` (synthetic values).
A config without them stays valid and means that no baseline is built from stored data, so the file by hand goes on as before. The spec phase writes a new section
§ Baseline rules in `src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the rules or applying them to a record: the module `src/planner-baseline` does that in later tasks.
- Names, limits or defaults other than those of T130, and any field that T130 does not name.
- A change to `planner.savings`, `planner.past_spending_months`, `planner_web` or `loans[].detection`.
- A change to the baseline document by hand.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The names, forms, limits and defaults come from T130 and are not chosen again here. [U]
- The risk is money: the fields decide which records count as income and as spending, and so what every amount of the baseline is. [U]
- An id or account in a rule that the config does not have, and an id that is used twice, is refused when the config is loaded, as for `loans[].detection.from_account`. [U]
- No message holds a value of a rule, because a rule can hold the name of a payee or an account number. The config already has this rule for its other fields. [V]
  (`src/config/SPEC.md`, criteria on messages)
- `fixtures/config/valid.json` stays without the fields, so it shows that an existing config stays valid. [U]
- The values in the example config are invented and cannot be a real name or account number. [V] (the hard rules of `CLAUDE.md`)
- If the fields need more than 12 criteria, the spec phase keeps the first part and names the rest as a `Follow-up task:` line. [U]
