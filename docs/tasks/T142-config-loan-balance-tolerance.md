---
id: T142
title: "Config: tolerance for a loan's balance against its forecast"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#loan-balance-tolerance
allow_deps: false
depends_on: [T127]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Each loan in the instance config can have the optional field `balance_tolerance_ore`: the largest difference between an entered balance and the forecast that the app
does not call large. `src/loans/SPEC.md` § Config options (T127) names the field, its type (Money ≥ 0) and its default 0. The spec phase writes a new section § Loan balance tolerance
in `src/config/SPEC.md` first, because that SPEC rejects unknown keys. Then the schema, the type `LoanConfig` and `config/example.json` (synthetic value) get the field. A config without it
stays valid, and config fills in the default, as it does for the other loan options (T033, T038). The functions that compare the balances (T143) need it.

Not in this task:
- The comparison itself, and any change in `src/loans` other than what the type check asks of its tests and helpers.
- `alerts.balance_mismatch_tolerance_ore`, which is about bank accounts, and `balance_entry`, which keeps its only value.
- A day of the month, a reminder or the lender's rate: `src/loans/SPEC.md` § What the runbook leaves open says that they get no field.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name, type and default come from T127 and are not chosen again here. [V] (read in `src/loans/SPEC.md` § Config options)
- The field is per loan, and required in the type `LoanConfig`, because config fills in the default, as for `max_schedule_rows` and `extra_payments`. [U]
- The risk is money: the field decides which differences in øre are called large. [U]
- Tests and helpers that build a whole `LoanConfig` by hand (in `src/loans`, `src/config` and `tests/helpers`) may no longer pass the type check with a new required field. The spec phase
  searches for them and names each one that changes. The tests phase then only adds the field there, and no expected result changes. [U]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
- No message holds the value from the file, as for the other fields. [V] (`src/config/SPEC.md` § Validation rules (T038))
