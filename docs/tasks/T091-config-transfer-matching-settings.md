---
id: T091
title: "Config: transfer matching settings"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#transfer-matching-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The instance config can say how many days may lie between the booking dates of the two sides of a transfer. This adds the optional
section `reconcile`, with exactly the field `transfer_match_days` (an integer from 0 to 31), to the SPEC, schema and types of
`src/config` and to `config/example.json` (synthetic value), as `src/reconcile/SPEC.md` § Config options (T086) defines it.
`src/config/index.ts` exports the type `ReconcileConfig`. A config without the section stays valid. It is the first follow-up task of
transfer matching in `src/reconcile/SPEC.md` § Out of scope. The spec phase writes a new section in `src/config/SPEC.md` first,
because that SPEC rejects unknown keys.

Not in this task:
- Reading the setting: `findTransfers` of `src/reconcile` does that (T092).
- A change to the settings of the balance check (T087) or to `alerts.balance_mismatch_tolerance_ore`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The names, the type, the range and what happens without the section come from `src/reconcile/SPEC.md` § Config options and are not
  chosen again here. [V] (read there)
- No default is filled in, neither for the section nor for the field: without the section, transfers are `not-configured`. [V] (read
  there)
- The upper bound 31 is a technical range check, not a bank's limit, so it is no fact in `data/`. [V] (read there)
- The risk is money: the setting decides which stored records are shown as one transfer. [U]
- No approved test lists all keys of the config, so none has to change, says `src/reconcile/SPEC.md` § Out of scope. The spec phase
  checks this once more. If one does list them, the new SPEC section names it. [U]
- `fixtures/config/valid.json` stays without the section, so it shows that an existing config stays valid, as in T087. [U]
- `src/reconcile/SPEC.md` § Config options says that the section is not in `src/config` yet. T092 corrects that text. [U]
