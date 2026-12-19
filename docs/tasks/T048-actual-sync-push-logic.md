---
id: T048
title: "Actual sync: implement the push logic"
module: actual-sync
type: feature
risk: money
spec: src/actual-sync/SPEC.md#push
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement the Push section of `src/actual-sync/SPEC.md` (specified in T047) as pure functions:
`resolvePushTargets`, `planPush` and `actualBalance`. From the stored records and the entries Actual holds
now, the app decides what to create, update, delete or leave alone, so that a repeated or interrupted push
never makes duplicates and never overwrites what belongs to the user. Nothing talks to the Actual server yet.

Not in this task:
- The connection to the server (API calls, API key, logging, local budget copy): needs its own spec task.
- The config fields `accounts[].actual.account_id` and `.start_date`: a follow-up config task. The functions
  take their own structural input type, so they do not wait for it.
- Storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
Copied from `src/actual-sync/SPEC.md` § Acceptance criteria › Push (T047, amended in T048).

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
- [ ] P4 An entry that the user has re-dated, re-priced or marked cleared or uncleared, and that is not
      reconciled, split or a transfer, is updated back to the record's values (transfers: P15).
- [ ] P5 A `vanished` record with one entry that is not reconciled, split or a transfer gives one delete, and
      its id is not in `pushedAfter`. If the same record is later `pending` or `booked`, it is created again.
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
- [ ] P15 A transfer entry that is neither reconciled nor split gives no operation and one `kept` item
      `transfer` when its record is `vanished` or has another amount, also when date or cleared differ too.
      When only date or cleared differ, it is updated as usual. When nothing differs, it is not in `kept`. A
      transfer that is also reconciled or split follows P6 (`locked`, then `split`).

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waiting for the spec gate.
- **Done:** § Push amended (transfers, scope of the `pushed` list, checked facts), ADR 0014 accepted, module
  rules, criteria P1 to P15 copied here (commit "T048: hand-off spec").
- **Next step:** `pnpm task approve T048 spec` or `pnpm task reject T048 spec "<reason>"`; then the next
  phase, starting from P1 to P15, the invariants and X1 to X19 in the SPEC.
- **Failing checks:** none (`pnpm test`, `public:check`, `secrets:scan`; the full `pnpm check` was not run).
- **Files changed:** `src/actual-sync/SPEC.md`, `src/actual-sync/CLAUDE.md`,
  `docs/adr/0014-actual-push-ownership.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The behaviour was specified in T047 as P1 to P14 and X1 to X16. The spec phase confirmed them and changed
  one thing: how transfers are handled (P15, X17 to X19, and the new field `ActualEntry.transfer`).
- Transfers (owner decision, 2026-12-19): never deleted and the amount never changed, because Actual would
  also delete or change the other account's entry [V] (fact `actual.api.transfer_side_effects`, read from
  the source, not run). The difference is kept with reason `transfer`; date and cleared are still updated.
- The `pushed` list belongs to one pair of app account and Actual account; a new mapping starts with an
  empty list (owner decision, 2026-12-19). `planPush` does not change; the storing task implements it.
- 15 criteria, not split (owner decision, 2026-12-19): nearly all describe the one function `planPush`.
- ADR 0014 is accepted (owner, 2026-12-19), with the transfer rule and the list scope added.
- Two accounts mapped to the same Actual account are to be rejected by the config (follow-up config task),
  not by `resolvePushTargets`. [U]
- `allow_deps: false`: the push logic does no I/O, so `@actual-app/api` is not needed here. The task that
  implements the connection needs `allow_deps: true`. This corrects the note in `docs/STATUS.md`. [L]
- Risk is `money` because amounts cross the boundary to Actual. [U]
- The `actual.api.*` facts were checked on 2026-12-19 [V]. Still unknown: whether very long record ids work
  as `imported_id`. If not, the connection spec chooses a shorter form, which could change the id form used
  here. [?]
