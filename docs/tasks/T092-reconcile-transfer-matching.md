---
id: T092
title: "Reconcile: match transfers between stored records"
module: reconcile
type: feature
risk: money
spec: src/reconcile/SPEC.md#transfer-matching
allow_deps: false
depends_on: [T089, T091]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The app can find the two stored records that are the two sides of one transfer between accounts in the instance config, and gives
them as a pair. Records that could be paired in more than one way are reported as ambiguous, never paired by a guess. This builds
§ Transfer matching of `src/reconcile/SPEC.md` (TM1 to TM12, approved in T086): `matchTransfers` and `findTransfers`. It only reads the
store and stores no pairs. It is the second follow-up task of transfer matching in § Out of scope there. It builds on the setting
`reconcile.transfer_match_days` of T091, `storedRecords` (T067) and the module as T089 left it.

Not in this task:
- Showing the pairs: the check command does that, in a later task (`src/reconcile/SPEC.md` § What shows the pairs).
- Creating or linking transfers in Actual (`src/actual-sync/SPEC.md` § Transfers).
- Refunds and reversals, payments on loans, and transfers to or from an account that is not in the config.
- A change to the behaviour of the balance check, `src/ingest`, `src/config` or `src/store`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved (T086). The spec phase changes no rule: it copies TM1 to TM12 to this file and corrects the lines that
  call the config section or this code still to be built (`src/reconcile/SPEC.md` § Purpose, § Config options and § Out of scope). [U]
- The tests phase may change exactly one check in an approved test, its title and comments included: the list of exports in the test of
  BC1 (`src/reconcile/balance-check.exports.test.ts`), which then also has the names of TM1. [V] (read from `src/reconcile/SPEC.md`
  § Out of scope)
- The risk is money: records are matched by amount. [U]
- Days are counted with an internal date helper of the module, without a dependency. `src/reconcile/dates.ts` has only a check for
  valid dates today. [V] (read from the SPEC and the code)
- The invariants for `matchTransfers` in § Invariants get property tests, beside the examples T1 to T22. [V] (read from the SPEC)
