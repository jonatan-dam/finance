---
id: T087
title: "Config: balance check settings"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#balance-check-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The instance config can say how the balance check must read the balances of a bank. This adds the new fields that
`src/reconcile/SPEC.md` § Config options (T085) defines to the SPEC, schema and types of `src/config` and to `config/example.json`
(synthetic values): the optional `profiles.<id>.balance_check`, with exactly `includes_pending` and `sign`, and the optional
`accounts[].balance_check_from`. A config without the new fields stays valid. It is the first follow-up task of the balance check
in `src/reconcile/SPEC.md` § Out of scope, and builds on `balance_type` (T011). The spec phase writes a new section in
`src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the new fields: `balanceCheckRules` of `src/reconcile` does that (T089).
- The section `reconcile` with `transfer_match_days`, which is a follow-up task of its own.
- A change to `balance_type` or to `alerts.balance_mismatch_tolerance_ore`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The names, types and defaults come from `src/reconcile/SPEC.md` § Config options and are not chosen again here. [V] (read there)
- The risk is money: `sign` decides how a stored amount is read. [U]
- A profile with `balance_check` and without `balance_type` still loads: § Rules from the config of `src/reconcile/SPEC.md` gives
  `not-configured` for it, so the config needs no rule across the two fields. [U]
- `balance_check_from` is a valid calendar date, checked like the other dates in the config. It is not compared with today, because
  loading a config uses no clock. [U]
- No approved test lists all keys of a profile or an account, so none has to change, says `src/reconcile/SPEC.md` § Out of scope. The
  spec phase checks this once more. If one does list them, the new SPEC section names it. [U]
