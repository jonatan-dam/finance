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
§ Transfer matching, § Privacy and imports, the invariants for `matchTransfers` and the examples T1 to T22 are in
`src/reconcile/SPEC.md`. TM2 to TM8 need no store; TM9 to TM12 use a fake or temporary store.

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
- **Phase and state:** implement phase done; ready for the reviews.
- **Done:** all 5 steps of `docs/tasks/T092-plan.md`, without deviations. Commits: `T092: count day numbers in the date helper of
  reconcile`, `T092: match transfers between records`, `T092: share the store read helper of the balance check`,
  `T092: find transfers in the stored records`. No test, helper, fixture or SPEC changed in this phase.
- **Done before:** the plan (`T092: hand-off plan`), and tests for TM1 to TM12 (`T092: hand-off tests`). The approved test files, all
  in `src/reconcile/`:
  - `balance-check.exports.test.ts` (approved, changed): the list of exports now also has the names of TM1. Only that check and
    its title changed.
  - `transfer-matching.exports.test.ts`: TM1, the types and signatures.
  - `match-transfers.test.ts`: TM2 (T1 to T22 from the fixture), TM3, TM4, TM5, TM6, TM7.
  - `match-transfers.input.test.ts`: TM8.
  - `match-transfers.properties.test.ts`: the eight invariants for `matchTransfers`, and the order of the result (TM7).
  - `find-transfers.test.ts`: TM9 (also T1 to T22 through a real store) and TM10.
  - `find-transfers.failures.test.ts`: TM11 and TM12. Both `find-transfers` files check in every test that nothing is written to
    `console`.
- **Proof (tests phase):** 155 tests in 7 files pass with the throwaway implementation. Shown to fail: 146 on the stubs, 1 on 26
  deliberate faults, 3 by the type check only. Not checked (names that existed before): 5. Slow (over 1 s): none.
- **Next step:** the review of the branch, then the merge gate.
- **Failing checks:** only the 9 tests of B11 and B14 in `src/actual-sync`, which fail inside the AI sandbox (known, see
  `docs/STATUS.md`; the plan expects it). `pnpm check` was run as its nine parts, side by side, not as one command: `test` has those 9
  failures and 10956 passes (all 332 tests of `src/reconcile` pass). `typecheck`, `lint`, `format:check`, `test:tools`,
  `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass. In `test:tools` the suite "box: what a check can reach" was
  skipped, because the sandbox allows no box inside it.
- **Files changed (implement phase):** `src/reconcile/dates.ts`, `src/reconcile/match.ts`, `src/reconcile/read.ts`,
  `src/reconcile/check.ts`, `src/reconcile/transfers.ts`, `src/reconcile/index.ts`, `docs/STATUS.md`, this file.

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

Decided in the plan phase:
- The helper in `src/reconcile/check.ts` that turns a failing store call into a code moves to an internal file, so that
  `findTransfers` uses it too. The behaviour of the balance check does not change. [U]
- Matching goes only through the distances that occur between records, never through every number up to `maxDays`. [U]
- No `try` around `matchTransfers` in `findTransfers`: the SPEC says that it does not throw after the checks, and gives no code for
  it. [U]

Decided in the tests phase:
- The same `id` twice in one account gives `stored-invalid` whatever the status of the two records, because §Reading the stored
  records names no status. The tests include a booked one with a pending one, and a pending one with a vanished one. [U]
- A store call that throws instead of rejecting gives `storage`, as in the balance check: `findTransfers` never rejects. [U]
- The message for a wrong `maxDays` must contain `maxDays` and not its value ("names only the argument"). For a wrong record the
  tests only require that the message holds no value of a record. [U]
- The test of a `maxDays` of 2^53 − 1 has a limit of 2 s, but a test runner cannot stop a loop that never yields. An implementation
  that tries every distance would hang there instead of failing. [L]

Decided in the spec phase (no interview; each is the recommended answer):
- 12 criteria, so no split. [U]
- The approved section was read again beside the code of T089 and T091 and needs no new rule. [U]
- `src/config/SPEC.md` loses one sentence, which said that T092 would correct the SPEC of `src/reconcile`. That is now done. [U]
- The two follow-up lines for T091 and T092 in `src/reconcile/SPEC.md` § Out of scope now name the tasks. Only the one for the check
  command is still a follow-up task. [U]
