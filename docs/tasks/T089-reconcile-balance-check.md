---
id: T089
title: "Reconcile: balance check of stored records"
module: reconcile
type: feature
risk: money
spec: src/reconcile/SPEC.md#balance-check
allow_deps: false
depends_on: [T087, T088]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The app can compare, for each configured account, how much the bank's balance changed with the booked records that were stored in
between, and reports each difference in øre with the days between which it arose. This builds § Balance check of
`src/reconcile/SPEC.md` (BC1 to BC12, approved in T085): `compareBalances`, `balanceCheckRules` and `checkBalances`. It only reads the
store, and never corrects anything. It is the third follow-up task of the balance check in § Out of scope there. It builds on the
config fields of T087, `storedImportedTo` of T088, `storedRecords` (T067) and `imports.balances` of the store (T065).

The task also corrects one comment in `src/core/types.ts`, as that follow-up task says: the comment of `AccountBalance.amount` gets
the text of `src/core/SPEC.md`. The type does not change.

Not in this task:
- The command that runs the check and shows the result (`src/check-command`). Until then nothing starts the check.
- Transfer matching (TM1 to TM12) and its config section.
- Comparing Actual's balance with the bank's balance, and alerts (roadmap G5).
- A change to the behaviour of `src/ingest`, `src/config` or `src/store`.

## Acceptance criteria (copied from the approved SPEC section)
§ Balance check, § Privacy and imports, the invariants for `compareBalances` and the examples B1 to B18 are in
`src/reconcile/SPEC.md`. BC2 to BC8 need no store; BC9 to BC12 use a fake or temporary store.

- [ ] BC1 `src/reconcile/index.ts` exports exactly the types and the three functions of §Balance check, with these
      signatures. A test that reads the module's source files (not its tests) finds only the imports that §Privacy and
      imports allows.
- [ ] BC2 Every row of the Balance check examples below passes as a test of `compareBalances`; the fixture carries
      `"_synthetic": true`.
- [ ] BC3 A record counts for a balance exactly when its number is at or below that of the balance, whatever its booking
      date: a record booked on the day of a balance, one that arrives with the next response, and one that arrives late
      with an earlier booking date each behave as in §Which records count for a balance.
- [ ] BC4 A balance that fails one of the four rules of §Which balances are used has no effect on `kind`, `from`, `to`,
      `compared`, `difference` and `gaps`: they are the same as without it. Each rule is tested on both sides of its
      limit (`day` equal to `rules.from` and to `importedTo`, `bookingDate` equal to `referenceDate`, and `bookingDate`
      equal to `day` in rule 4). `newerNotCompared` counts every balance with a number above that of the newest one
      used, of any type.
- [ ] BC5 A step equal to the tolerance opens no gap, and one øre more does. Steps within the tolerance that together are
      above it open one gap. A later step that solves one gap, or a run of gaps, within the tolerance removes exactly
      those, chosen as in §Gaps, step 3, and the others keep their days and differences.
- [ ] BC6 `confirmed` is false exactly for a gap that the newest used balance opened. `kind` is `equal` without gaps,
      `mismatch` with at least one confirmed gap, and else `unconfirmed`. Fewer than two used balances give `unknown`
      with `too-few-balances`, never `equal`.
- [ ] BC7 `compareBalances` throws `RangeError` in each case of §Wrong input, a wrong number of a balance that is not used
      included. It does not change its input, and the order of `balances` and `records` has no effect on the result. With
      `M` = `Number.MAX_SAFE_INTEGER`, records with number 1 and the amounts `M`, 1 and −1 do not throw in any order,
      with two balances of 0 (`equal`, difference 0); the amounts `M` and 1 throw in both orders.
- [ ] BC8 `balanceCheckRules` gives each result of §Rules from the config: a bank without a profile, a bank and a profile
      that are not in the config, a profile without `balance_type`, one without `balance_check`, `includes_pending`
      true, and the rules with both values of `sign`, with and without `balance_check_from`.
- [ ] BC9 `checkBalances` returns one result per configured account, in config order, and an empty list without accounts.
      For an account without rules it makes no store call. For every other one without a failure it reads the balances,
      the imported day and the records once each, in that order. It never calls `commit`, and the stored data is the
      same before and after.
- [ ] BC10 With a store that holds records, a state and balances in the forms of `src/ingest`, `checkBalances` gives the
      result of `compareBalances` for the same data. Pending and vanished records have no effect on it.
- [ ] BC11 Each fault in a stored balance (a missing or extra key, another account, an amount that is not `Money`, an
      empty type, a wrong date, a wrong `rawRef`, a number that occurs twice) and a wrong `rawRef` of a booked record
      give `stored-invalid` for that account. An error or a rejection of each of the three reads, and an amount out of
      range, give the code in the table of §Reading the stored data. After a failure there is no further read for that
      account. The other accounts get their normal result.
- [ ] BC12 `checkBalances` never rejects and writes nothing to `console`. With distinctive markers in the text of a
      stored balance, a record and a store rejection, no `error` or `unknown` result and no message of a `RangeError`
      holds a marker.

The comment in `src/core/types.ts` (see Goal) has no test; the code review checks it.

## Before first use
- With each bank that gets `balance_check`: check whether the bank gives a balance as of an earlier day without a reference date.
  That would cause false gaps [?] (from T085; `src/reconcile/SPEC.md` § Open questions). Needs a person with a real bank connection.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all six steps of the plan are finished.
- **Done:** commits `T089: compare saved balances with booked records`, `T089: read the rules of the balance check from the config`,
  `T089: check stored balances and raw references`, `T089: check the balances of every configured account`,
  `T089: correct the comment on the sign of a balance`. All 183 tests in `src/reconcile` pass. No test file, helper, fixture or SPEC
  changed in this phase.
- `Proof: 183 tests in 7 files pass with the throwaway implementation. Shown to fail: 177 on the stubs, 3 on 101 deliberate faults,
  3 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.` (from the tests phase)
- **Next step:** the review of the branch, then the merge gate.
- **Failing checks:** `pnpm check` stops at `pnpm test` inside the AI sandbox: 9 of 10771 tests fail, all B11 and B14 of
  `src/actual-sync`, which are known to fail there (`docs/STATUS.md`). Types, lint and format passed before it. The later parts were
  run one by one and pass: `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`.
- **Files changed:** `src/reconcile/compare.ts`, `src/reconcile/rules.ts`, `src/reconcile/dates.ts`, `src/reconcile/stored.ts`,
  `src/reconcile/check.ts`, `src/reconcile/index.ts`, `src/core/types.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- § Balance check is already approved with 12 criteria, so the spec phase copies BC1 to BC12 and changes the SPEC only where T087 or
  T088 made a line out of date, for example "not in `src/config` yet". [U]
- The invariants and the property tests for `compareBalances` in § Invariants, and the examples B1 to B18, belong to this task. Those of
  transfer matching do not. [V] (read from the SPEC)
- BC1 lists the exports of the balance check alone. The later task for transfer matching may extend that list. [V] (read from the SPEC)
- The risk is money: the check adds and compares amounts. [U]

Decided in the spec phase (no interview; each is the recommended answer):
- § Wrong input said both that a sum out of range throws "as core `sum` does" and that the order of the records has no effect. Core
  `sum` throws on a partial sum [V] (read in `src/core/money.ts`), so the two cannot both hold. Order without effect is kept: the
  values are exact, and the SPEC names the ones that throw when they are outside the safe range. BC7 has an example. This
  goes further than the first line above allows, because the contradiction would have reached the tests. [U]
- The checks of numbers and tolerance come first and cover every balance and record; amounts are only added with two used balances. [U]
- `compareBalances` does not check whether dates are valid: it only compares them, and `checkBalances` checks what it reads. [U]
- A bank or profile that is not in the config gives `not-configured`, not an exception. The types allow it; a loaded config never
  has it. [U]
- Each read of `checkBalances` is checked before the next one starts, so an invalid balance is reported before a later store error.
  A store call that throws counts as one that rejects: `storage`. [U]
- BC1 also covers the allowed imports, which no criterion tested. The date check that a stored balance needs is an internal helper of
  this module, because `src/ingest` does not export its own and only `storedRecords`, `storedImportedTo` and types may be used. [U]
- The two finished follow-up tasks in § Out of scope are replaced by references to T087 and T088, whose SPEC sections hold the rules. [U]
- Not split: 12 criteria, approved as one part. No new config option, public fact, dependency or ADR, and no new open question. The
  fact `enable_banking.balance_semantics` stays [?]; the code does not depend on it. [U]
- The examples B1 to B18 were followed by hand again and agree with the rules; no code was run on them or on the invariants. [U]

Decided in the tests phase:
- The examples and the invariants now ran as tests on code that follows the SPEC, and hold. The properties also held with four other
  seeds and 20,000 runs each. [V] (run on 2026-12-27)
- A store call that rejects or throws with a `RangeError` must give `storage`, not `amount-out-of-range`: the table of § Reading the
  stored data ties the second code to `compareBalances` alone. [V] (read from the SPEC)
- A result never holds -0, because its amounts are `Money`; the tests compare strictly. [V] (read in `src/core/types.ts`)
- Each error kind of the store gives `storage`, also those that a read does not give today. [V] (read from the SPEC: "a store call gives
  an error")
- BC1 also refuses a dynamic `import()` in this module, because it would give every export of `src/ingest`. [U]
- That the SPEC does not name a check of a stored balance's `day` is left as it is: no test covers a wrong one. [U]

Decided in the plan phase:
- Sums, drift and steps are computed in `bigint` and become `Money` only after a range check, because core `sum` throws on a partial
  sum. [V] (read in `src/core/money.ts`)
- The run of gaps that a step solves is found by a plain search. In a sketch of the worst case, a new gap at every balance, it took
  about 0.7 s for 1000 balances [V] (run on 2026-12-27); good enough for this task. [U]
- `checkBalances` gives `amount-out-of-range` for anything that `compareBalances` throws, because it must never reject. For checked
  data that is only a `RangeError`. [U]
- The comment in `src/core/types.ts` gets the text of `src/core/SPEC.md` word for word, "see Rules" included. [U]

Decided in the implement phase:
- All files were written before the first commit, and then committed by plan step. So the checks ran on the whole, and not on each
  commit alone. No other deviation from the plan. [V] (this session)
- A profile is looked up only among the own keys of `config.profiles`, so a name that every object has gives `not-configured`. [U]
