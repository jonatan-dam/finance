---
id: T085
title: "Reconcile: balance check of stored records against the bank's balance (spec)"
module: reconcile
type: spec-only
risk: money
spec: src/reconcile/SPEC.md#balance-check
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G4
---
## Goal
Write `src/reconcile/SPEC.md` for the balance check, in place of its "TBD" lines. For each account the check compares the balance
that follows from the stored records with the balance that the bank gave, and reports the difference in øre. It never corrects
anything. `src/ingest/SPEC.md` § Out of scope, `src/import-command/SPEC.md` § Out of scope and `src/push-command/SPEC.md` § Out of
scope leave this work to reconcile. It builds on `storedRecords` (T067), `imports.balances` of the store (T065), the balances
that an import saves (T068, T069) and `alerts.balance_mismatch_tolerance_ore` of the config, all merged. No code.

In scope:
- § Balance check: the types, the pure function that compares, the function that reads the stored data and checks its form, the
  outcomes for each account, and the errors. At most 12 acceptance criteria, with invariants and synthetic examples.
- What runs the check and shows its result to the user of the app, and what alerts (roadmap G5) will read from it.
- § Config options, § Out of scope and § Open questions for this part. Each piece of later work, also a new config field, gets
  its own `Follow-up task:` line, in the order in which the pieces must be built.
- `src/reconcile/CLAUDE.md`, and the lines in other specs that call this spec still to be written.

Not in this task:
- Code.
- § Transfer matching: T086 specifies it. Its "TBD" lines stay until then.
- Sending an alert (roadmap G5), and any correction of a record, a balance or an entry in Actual.
- A change to the rules of an import, or to which balance type the adapter reports.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec first, because the SPEC of this module is a draft. The two parts of the module are separate spec tasks, so that each stays
  within 12 criteria. The tasks that build them are written after the specs are approved, because the specs decide which
  config fields and functions are needed. [U]
- The risk is money: the check adds and compares amounts. [U]

Read from the specs and the code, to keep:
- One balance is stored per account and day: that of the latest fetch of the day. It is stored under the day of the attempt, and
  has the type that the profile names in `balance_type`, the bank's own reference date or null, and a `rawRef`. [V]
- The first import covers a limited window, and no opening balance is stored. The sum of all stored records is therefore not the
  balance of the account. [V]
- A stored record has no import day. Its `rawRef` names the response that its stored version came from; a delivery that changes
  nothing leaves it as it is. [V]
- The user enters the starting balance in Actual, and the app never writes a balance (ADR 0014). A run of the push returns
  `actualBalance`, which is not stored. [V]
- `src/reconcile/CLAUDE.md` does not allow an import of `src/ingest`, but `src/ingest/SPEC.md` names reconcile as a reader of
  `storedRecords`. [V]

For the spec phase to decide, with a proposed answer:
- What is compared. Proposed: the change between two saved balances of an account, against the sum of the records that belong
  between them. An account with fewer than two saved balances gets an outcome that says so; it is never reported as equal. [U]
- Which records belong between two balances, when a record is booked on the day of a balance or arrives late with an earlier
  booking date. Proposed: a rule that uses only stored data, with an example for each of these cases, and no mismatch reported
  while the stored data cannot tell. [U]
- Whether a balance includes pending items. This follows from the balance type and can differ by bank [?]. Proposed: an optional
  profile setting; without it the outcome is "unknown", not a guess. The spec describes the field, and a follow-up task of the
  module `config` adds it. [U]
- Card accounts whose balance has another sign, or is an available amount that includes a credit limit [?]. Proposed: `AccountBalance`
  already defines the sign (negative means that the account owes money), so a bank that delivers it otherwise needs a profile
  setting too. A credit limit that does not change has no effect on a difference between two balances. [U]
- The tolerance. Proposed: `alerts.balance_mismatch_tolerance_ore`, where a difference equal to the tolerance is not a mismatch. [U]
- A mismatch that later solves itself, or stays forever after one missing record. Proposed: the result names the days between
  which the difference arose, so that one old gap does not hide a new one. [U]
- The import of `storedRecords`. Proposed: allow only `storedRecords` and types of `src/ingest`, as the push command does, so that
  the check of a stored record exists once. [U]
- What runs the check. Proposed: a separate small command that only reads the store, contacts no bank and opens no port; its
  output rules follow those of the import command (no amounts), and the spec says how the user of the app can see the
  difference itself. [U]
