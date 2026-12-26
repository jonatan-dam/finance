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
This task has no code. The task that builds the matching takes these over (`src/reconcile/SPEC.md` § Acceptance criteria).

- [ ] TM1 `src/reconcile/index.ts` also exports exactly the types and the two functions of §Transfer matching, with these
      signatures, beside those of BC1.
- [ ] TM2 Every row of the Transfer matching examples below passes as a test of `matchTransfers`; the fixture carries
      `"_synthetic": true`.
- [ ] TM3 Two records alone are paired exactly when they are candidates: two with one account, with amounts that differ by
      one øre, with the same sign, or with amount 0 give two empty lists. `maxDays` days apart is paired and one day more
      is not, with either side first, also across the end of a month, of a year and of February in a leap year and in
      another year.
- [ ] TM4 With two possible partners at different distances the nearer one is paired. The other is paired when
      exactly one candidate is left for it within `maxDays`, and is in neither list when none is left.
- [ ] TM5 A group that §Order of matching, step 2, does not pair is in `ambiguous` as a whole. None of its records is in a
      pair, also when a free candidate exists at a larger distance.
- [ ] TM6 Two and three equal records on each side, each side with one account and one date, are paired in the order of
      `id`. With one record more on either side, or one record of a side in a third account or on another date at the same
      distance, the whole group is ambiguous.
- [ ] TM7 The pairs, the groups and the records in a group have the order of §Order of matching, with ids for which
      code-unit order and locale order differ. The order of `records` has no effect, and the input is not changed. An
      empty input gives two empty lists.
- [ ] TM8 `matchTransfers` throws `RangeError` for a `maxDays` of −1, 1.5, `NaN` and 2^53, for a `bookingDate` that is not
      a valid date (`"2026-02-30"`, `""`), and for two records with the same `accountId` and `id`. The same `id` in two
      accounts is accepted, and so is a `maxDays` of 2^53 − 1, with the result at once. No message holds a value of a
      record.
- [ ] TM9 `findTransfers` without the section `reconcile` gives `not-configured` and makes no store call. With it, it reads
      each configured account once, in config order, and gives `matched` with the result of `matchTransfers` for the
      booked records of all of them, each with exactly four keys. Without accounts both lists are empty. It never calls
      `commit`, and the stored data is the same before and after.
- [ ] TM10 Pending and vanished records, and records of an account that is not in the config, have no effect on the result.
      A pending record that would complete a pair does so once it is stored as booked.
- [ ] TM11 When the records of one account give a store error, a rejection, `stored-invalid` or the same `id` twice, the
      result is `error` with that account and the code of §Reading the stored records, without pairs, and no later account
      is read.
- [ ] TM12 `findTransfers` never rejects and writes nothing to `console`. With distinctive markers in the description, a
      source field and `rawRef` of the stored records and in the text of a store rejection, no result holds a marker. (The
      `id`s in the test have none, because a result does hold those.)

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Transfer matching of `src/reconcile/SPEC.md` with TM1 to TM12, property tests, 22 examples, a config section,
  three follow-up tasks and the open questions; `src/reconcile/CLAUDE.md`; references in three other specs. Commit:
  `T086: hand-off spec`.
- **Next step:** the spec gate. After the merge: the follow-up tasks of `src/reconcile/SPEC.md` § Out of scope, first those of
  the balance check, then those of transfer matching (its config task can come at any time).
- **Failing checks:** none (`pnpm check:fast`: types pass, no affected test; `pnpm public:check` passes). `pnpm check` was not
  run by hand. The decisions say how the examples were checked.
- **Files changed:** `src/reconcile/SPEC.md`, `src/reconcile/CLAUDE.md`, `src/ingest/SPEC.md`, `src/push-command/SPEC.md`,
  `src/actual-sync/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- A separate spec task, so that each part of the module stays within 12 criteria. It waits for T085, because both write the same
  SPEC file and this part uses what T085 decides about reading stored records. [U]
- The risk is money: records are matched by amount. [U]
- The invariants of the draft SPEC stay: only accounts in the instance config, and a deterministic result. [V] (read from the SPEC)

Decided in the spec phase (no interview; each is the recommended answer):
- The proposals below are adopted, with the additions here. [U]
- The fixed order is by the distance between the booking dates, nearest first, in either direction. Records tied at one
  distance are ambiguous as a group, and are not used again at a larger distance. [U]
- "Every choice means the same" is read strictly: as many records out as in, each side with one account and one booking date.
  Then every record has the same counterpart account, date and amount in each choice. All other ties are ambiguous. [U]
- The setting is `reconcile.transfer_match_days`, an integer from 0 to 31 in a new optional section. Without it the result is
  `not-configured`. No approved config test lists all keys of the config. [V] (searched in `src/config` and `tests`)
- One account that cannot be read gives an error and no pairs, because incomplete data could give a wrong pair. [U]
- The check command shows the counts by default, and the pairs only with `--show-transfers` in a terminal. It is an option of its
  own, so that a long list of pairs does not hide the differences of `--show-amounts`. [U]
- An ambiguous group does not change the exit code, because it can stay forever. Alerts do not read transfers. [U]
- BC1 stays as it is. The task that builds the matching may extend the list of exports in its test, and the SPEC says so. [U]
- No new fact: how far apart banks date the two sides differs by bank, and no code depends on it. [U]
- 12 criteria, so no split. The 22 examples were run through a short calculation in memory, which also tried the properties on
  30000 random inputs without a counterexample. It was not saved, and it did not cover `findTransfers` or wrong input. [V]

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
