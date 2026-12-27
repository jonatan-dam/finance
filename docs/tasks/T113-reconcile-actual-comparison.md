---
id: T113
title: "Reconcile: compare Actual's cleared balance with the bank's stored balance"
module: reconcile
type: feature
risk: money
spec: src/reconcile/SPEC.md#balance-in-actual
allow_deps: false
depends_on: [T089, T111]
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
`src/reconcile` can compare the cleared balance that a push read back from Actual with the newest usable stored balance of the bank, for one
account. It gets the seven types and the three functions `compareWithActual`, `readStoredBalances` and `checkActualBalance` of
`src/push-command/SPEC.md` § Balance in Actual (T111), which has the approved signatures, rules, faults, invariants and the examples J1 to
J20. They reuse the rules of the balance check for a usable balance, the sign and the tolerance (`src/reconcile/SPEC.md` § Balance check,
T089). This is the first of the two `Follow-up task:` lines in `src/push-command/SPEC.md` § Out of scope; nothing calls the functions yet.

The spec phase adds a short section § Balance in Actual, with the anchor `balance-in-actual`, to `src/reconcile/SPEC.md`. It says what the
module offers and refers to the approved section for the rules, without writing them a second time or changing them. BA1 to BA7 are the
acceptance criteria of this task, with the same ids and the same meaning.

Not in this task:
- The push command's part: the lines, the exit code and `--show-amounts` (BA8 to BA12, the second follow-up line).
- Any change to the rules, results or exports of the balance check and of the transfer matching.
- An import from `src/actual-sync`: Actual's balance comes in as an amount.
- Writing or correcting anything in Actual or in the store, storing the result, and an alert for it.

## Acceptance criteria (copied from the approved SPEC section)
BA1 to BA7 of `src/push-command/SPEC.md` § Acceptance criteria, Balance in Actual, word for word. "§Balance in Actual", "Wrong input", the
five rules, the invariants for `compareWithActual` and the rows J1 to J20 are in that file; BC11 is in `src/reconcile/SPEC.md`. BA2 to BA5
and BA7 need no store. The tests are in `src/reconcile`.

- [ ] BA1 `src/reconcile/index.ts` also exports exactly the seven types and three functions of §Balance in Actual, with these signatures.
      The module imports only what `src/reconcile/SPEC.md` §Privacy and imports allows, so nothing of `src/actual-sync`.
- [ ] BA2 Every row J1 to J20 below passes as a test of `compareWithActual`; the fixture carries `"_synthetic": true`.
- [ ] BA3 A balance that fails one of the five rules has no effect on the result: it is the same as without that balance. Each rule is tested
      on both sides of its limit, for rule 5 with `day` equal to `startDate` and one day before it. Without a usable balance the result is
      `unknown` with `no-usable-balance`, also when `cleared` is 0.
- [ ] BA4 A difference equal to the tolerance is `equal`, in either direction, and one øre more is not. It is then `mismatch` exactly when a
      second newest usable balance exists and its difference is above the tolerance too, whatever its size and sign, and else
      `unconfirmed`. `day` and `difference` are always those of the newest usable balance.
- [ ] BA5 `compareWithActual` throws `RangeError` in each case of "Wrong input", for the first group also when the result would be `unknown`.
      With `M` = `Number.MAX_SAFE_INTEGER`, one balance of 0 with number 1 and `cleared` 0, records with number 2, booking dates after the
      day of the balance and the amounts `M`, 1 and −1 give the difference `M` in any order; the amounts `M` and 1 throw in both orders.
      No message holds a value of the input, and the input is not changed.
- [ ] BA6 `readStoredBalances` gives the reason of `balanceCheckRules` without a store call when there are no rules. Else it reads the balances
      and the state once each, in that order, never the records, and gives them as `read`. Each fault in a stored balance that BC11 names
      and a state that is not valid give `stored-invalid`. An error and a rejection of each read give `storage`, and no further read
      follows a failure. It never rejects and never calls `commit`.
- [ ] BA7 `checkActualBalance` returns each `unknown` and `error` of `stored` unchanged. With `read`, it gives the result of `compareWithActual`
      for the booked records; pending and vanished ones, also with a wrong `rawRef`, have no effect. A wrong `rawRef` of a booked
      record gives `stored-invalid`, and an amount out of range `amount-out-of-range`. It never throws, and with distinctive markers in
      the records no `unknown` or `error` result holds one.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done; all 6 steps of `docs/tasks/T113-plan.md` are built. Ready for the review.
- **Done:** four commits: "T113: share the rules of the balance check inside the module", "T113: compare the cleared balance with the newest
  usable stored balance", "T113: one way to read the balances and the imported day" and "T113: read and check for Actual, and export the
  three functions". No test, helper, fixture or SPEC changed in this phase. The tests, per file in `src/reconcile`:
  - `balance-check.exports.test.ts` (approved before): BA1, the list of all exports. Only that check and its title changed, as the SPEC allows.
    Its unchanged import check covers the second sentence of BA1.
  - `actual-comparison.exports.test.ts`: BA1, the seven types and three signatures.
  - `compare-with-actual.test.ts`: BA2 (J1 to J20, and which records count), BA3 (each rule on both sides of its limit, and
    `no-usable-balance`), BA4.
  - `compare-with-actual.input.test.ts`: BA5.
  - `compare-with-actual.properties.test.ts`: the six invariants for `compareWithActual`, and BA3 and BA4 for generated input.
  - `read-stored-balances.test.ts`: BA6.
  - `check-actual-balance.test.ts`: BA7, and the two functions together with a real store.
- **Next step:** the review of the branch, with a run of `pnpm check` outside the AI sandbox.
- **Failing checks:** the parts of `pnpm check` were run one by one, not as one command. All 482 tests of `src/reconcile` pass, and typecheck,
  lint, `test:tools`, golden, fixtures, secrets and `public:check` pass. `pnpm test`: 9 of 12554 tests fail, all B11 and B14 of
  `src/actual-sync`, the two groups that the plan expects to fail in the sandbox; that module does not import `src/reconcile`.
  `pnpm format:check` reports only a sandbox placeholder file that it may not read; the files of `src/reconcile` pass.
- **Files changed:** `src/reconcile/compare.ts`, `compare-actual.ts` (new), `read.ts`, `check.ts`, `check-actual.ts` (new) and `index.ts`;
  `docs/tasks/T113-reconcile-actual-comparison.md` and `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The approved rules stay in `src/push-command/SPEC.md`, and `src/reconcile/SPEC.md` refers to them, because one rule in two places can
  drift apart. [U]
- Exactly one check in an approved test may change, its title included: the list of exports in `src/reconcile/balance-check.exports.test.ts`,
  as § Balance in Actual, "What this changes", says. [V: read 2026-12-27]
- No new config option, fact, dependency or change to stored data is needed. [V: read 2026-12-27 in the approved section]
- Where the specs and the module's `CLAUDE.md` say that this part is not built yet, only the words about `src/reconcile` change; the command's
  part stays "not built yet" until its own task. [U]
- The spec run was unattended, so there was no interview. The approved section was compared with the code of `src/reconcile` as it is: the
  existing checks of a stored balance, of a `rawRef` and of the config fit it. No rule, criterion or example changed. [V: read 2026-12-27]
- The lines of `src/actual-sync/SPEC.md` that say "not built yet" stay, because they are about what the command shows. [U]
- The tests read "A `RangeError` gives `amount-out-of-range`" as it stands, so `checkActualBalance` gives that code also for a `cleared` that
  is not a safe integer. A booked record with a fault gives `stored-invalid` also when no balance is usable, because the records are taken
  before the comparison. [U]
- The plan shares the code of the balance check inside the module (the usable balances, the sign, the first two reads) and does not copy it.
  This moves code in `compare.ts` and `check.ts` without changing a rule, a result or an export of `index.ts`. [U]
