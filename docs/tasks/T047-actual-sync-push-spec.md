---
id: T047
title: Actual sync: push transactions and balances (spec)
module: actual-sync
type: spec-only
risk: money
spec: src/actual-sync/SPEC.md#push
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal

Write the Push section of `src/actual-sync/SPEC.md`: how the app sends clean transactions and account
balances to the user's self-hosted Actual Budget through `@actual-app/api`. The spec defines how stored
records map to Actual transactions, how pending, booked, changed and vanished items are mirrored, how a
repeated or interrupted push stays free of duplicates, and what pushing a balance means. It also covers
the account mapping, the øre conversion at the boundary, error results and what may be logged. No code.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/actual-sync/SPEC.md` § Acceptance criteria › Push (T047); awaiting the spec gate.

- [ ] P1 `resolvePushTargets` returns a target for each account whose `actual.account_id` is an open Actual
      account, with `start_date` copied. It returns an issue `unmapped`, `not-found` or `closed` for every
      other account. Each account appears exactly once, in input order, and one account's issue does not
      affect the others.
- [ ] P2 A pending record without an entry is created with its `transactionDate` and `cleared: false`. A
      booked one is created with its `bookingDate` and `cleared: true`. `importedId` is the record id,
      `amount` is the same integer, `payeeName` is the description (null for `""`), and the create object has
      no other keys.
- [ ] P3 When a pending record with an entry becomes booked, the plan has one update of that entry and no
      create. `changes` holds exactly the fields among date, amount and cleared that differ.
- [ ] P4 An entry that the user has re-dated, re-priced or marked cleared or uncleared, and that is neither
      reconciled nor split, is updated back to the record's values.
- [ ] P5 A `vanished` record with one entry that is neither reconciled nor split gives one delete, and its
      id is not in `pushedAfter`. If the same record is later `pending` or `booked`, it is created again.
- [ ] P6 A reconciled or split entry that differs from its record, or whose record is `vanished`, gives no
      operation and one `kept` item, `locked` or `split` (`locked` when both apply). When nothing differs,
      it is not in `kept`.
- [ ] P7 A pending or booked record on or after the start date, whose id is in `pushed` but which has no
      entry, gives no create and one `kept` item `deleted`. Its id stays in `pushedAfter`.
- [ ] P8 Several entries with the same record's id give no operation and one `kept` item `duplicate`.
- [ ] P9 A record without an entry and dated before `startDate` gives nothing; one dated exactly on
      `startDate` is created. A pending record from before the start date is created once it is booked on or
      after it. A record before `startDate` that has an entry is still updated or deleted.
- [ ] P10 Entries whose `importedId` is null or matches no given record never appear in the plan, also when
      their amount and date equal a record's. Ids in `pushed` without a given record stay in `pushedAfter`.
- [ ] P11 Each `PushError` kind is returned for its case with the right `index` (null for the target's
      date), and an error gives no plan. No error holds a record id, amount or description.
- [ ] P12 `actualBalance` returns the sum of the cleared or reconciled entries and the sum of the others. A
      split entry counts once, and an empty list gives zero for both.
- [ ] P13 The functions do no I/O and do not change their inputs. `index.ts` exports exactly the names in
      §Push, and the boundary test sees no import outside the allowed list in `CLAUDE.md`.
- [ ] P14 Every synthetic example in the SPEC passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** § Push of the SPEC, ADR 0014 (proposed), module rules, five placeholder facts (commit
  "T047: hand-off spec"); criteria, decisions and status (commit "T047: hand-off spec, task file and status").
- **Next step:** `pnpm task approve T047 spec` or `pnpm task reject T047 spec "<reason>"`. Then create the two
  follow-up tasks named under Decisions, and check the five facts before the connection spec.
- **Failing checks:** none (`pnpm test`, `public:check`, `secrets:scan`; the full `pnpm check` was not run).
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`,
  `docs/adr/0014-actual-push-ownership.md`, `data/facts.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Risk is `money` because amounts cross the boundary; the spec also covers the security side (API key
  handling, network to the Actual server only, logging). [U]
- `allow_deps: false`: this task writes no code. `@actual-app/api` is not in `package.json` yet, so the
  later implementation task needs `allow_deps: true`. [U]
- Amounts in the API are integers, value times 100 [V] (fact `actual.api.amount_integer_minor_unit`);
  plain numbers, not bigint [L].
- Out of scope: the fetch schedule and storing import plans (ingest), comparing balances and matching
  transfers (reconcile), and sending alerts. [U]

Settled in the spec phase (2026-12-19; design decisions, recorded in ADR 0014 where lasting):
- Split: T047 specifies the pure push logic. API calls, key handling, logging of a run, the local budget
  copy and version differences move to a follow-up task: "Actual sync: connection to the Actual server
  (spec)". So the security side named above is covered there, except that record ids are never logged.
- 14 criteria, not split further: they all describe one pure planner and its small helpers.
- "Push balances" means reading back. The app never writes a balance; the user enters the starting balance
  in Actual, and reconcile compares the cleared balance with the bank's.
- Input type: the module has its own structural `PushRecord`; `IngestRecord` is assignable. Nothing moves
  to `src/core`.
- Account mapping: new config fields `accounts[].actual.account_id` and `.start_date`, in a follow-up task
  "Config: map accounts to Actual with a start date".
- User edits: the app owns amount, date and cleared status; payee only on creation; category and notes never.
  Reconciled, split and user-deleted entries are left alone and reported.
- Pending items are pushed uncleared. Vanished ones are deleted unless reconciled or split. Booked entries
  get the booking date. Hand-typed entries are never matched.
- An entry that the user deletes between an interrupted push and the next one comes back once. [U]

Still open, with placeholder facts in `data/facts.json`; needed for the connection spec:
- `actual.api.imported_id` [?] (could also change the id form used by Push), `actual.api.import_matching` [?],
  `actual.api.transfer_side_effects` [?], `actual.api.local_budget_copy` [?],
  `actual.api.version_compatibility` [?].
