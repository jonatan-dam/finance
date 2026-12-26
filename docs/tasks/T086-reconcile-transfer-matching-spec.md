---
id: T086
title: "Reconcile: match transfers between the user's own accounts (spec)"
module: reconcile
type: spec-only
risk: money
spec: src/reconcile/SPEC.md#transfer-matching
allow_deps: false
depends_on: [T085]
paths: []
created: 2026-12-26
source: roadmap G4
---
## Goal
Write § Transfer matching of `src/reconcile/SPEC.md`, in place of its "TBD" lines. The app finds the two stored records that are the
two sides of one transfer between accounts in the instance config, and gives them as a pair. The same input always gives the same
pairs. `src/ingest/SPEC.md` § Out of scope and `src/push-command/SPEC.md` § Out of scope leave this work to reconcile. It builds on
the SPEC of T085 (how stored records are read, allowed imports, what runs the module) and on `storedRecords` (T067). No code.

In scope:
- The types, the pure function that matches, its rules in order, and what is reported for a record that could belong to more than
  one pair. At most 12 acceptance criteria, with invariants and synthetic examples.
- How the pairs reach the user of the app, in the command or function that T085 chose.
- § Config options, § Out of scope and § Open questions for this part. Each piece of later work, also a new config field, gets
  its own `Follow-up task:` line, in the order in which the pieces must be built.
- `src/reconcile/CLAUDE.md`, and the lines in other specs that call this spec still to be written.

Not in this task:
- Code, and any change to § Balance check beyond a reference.
- Creating or linking transfers in Actual. Push never makes a transfer (`src/actual-sync/SPEC.md` § Transfers).
- Refunds and reversals, payments on loans, and transfers to an account that is not in the config.
- Sending an alert (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- A separate spec task, so that each part of the module stays within 12 criteria. It waits for T085, because both write the same
  SPEC file and this part uses what T085 decides about reading stored records. [U]
- The risk is money: records are matched by amount. [U]
- The invariants of the draft SPEC stay: only accounts in the instance config, and a deterministic result. [V] (read from the SPEC)

For the spec phase to decide, with a proposed answer:
- Which records can match. Proposed: booked records of two different accounts, with amounts that are exactly opposite and not
  zero. A pending record is matched once it is booked. [U]
- The largest number of days between the two booking dates [?]. Proposed: a config field, with no default value in code; the spec
  describes the field, and a follow-up task of the module `config` adds it. [U]
- More than one possible partner. Proposed: a fixed order that does not depend on the order of the input. When the candidates cannot
  be told apart, the records are reported as ambiguous and not paired by guess, unless every choice means the same. [U]
- One side without a partner. Proposed: not an error, because the other side can arrive later or belong to an account outside the
  config. [U]
- Whether pairs are stored. Proposed: no; they are computed from the stored records each time, so there is no new table. [U]
- Whether descriptions or account numbers in the records may be used. Proposed: no; only account, amount and date, because text differs by
  bank and is financial data that must stay out of messages. [U]
