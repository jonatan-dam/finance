---
id: T173
title: "Planner baseline: read the stored data and make the debts"
module: planner-baseline
type: feature
risk: money
spec: src/planner-baseline/SPEC.md#reading-and-debts
allow_deps: false
depends_on: [T143, T170, T171]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Build the two functions of `src/planner-baseline/SPEC.md` § Reading and debts (T171). `readBaselineData` reads the imported days, records, loan balances and card balances from the store and never writes. `baselineDebts` (pure)
makes one debt per configured loan from its entered balance, or gives the reason for none. Together with `buildBaseline` (T170) the planner's baseline can then be built from stored data. Nothing calls the functions
yet: the page does that in the next task (T174).

In scope:
- `readBaselineData` and `baselineDebts`, with the types `BaselineData`, `CardBalance` and `BaselineDataError`, exported from `src/planner-baseline/index.ts`.
- The criteria RD1 to RD12, the synthetic examples E4 to E7, and a test for each invariant of the second part.
- The approved tests that § Approved tests that change names, all in `src/planner-baseline/planner-baseline.imports.test.ts`, and nothing else in them.
- § Errors and wrong use of the SPEC, only where it differs from the code of T170: a booked record without a booking day gives a `TypeError`, also when no month is counted; and `findLoanPayments` and `matchTransfers`
  are called, and so can throw, only when months are counted.
- The lines of the SPEC and of `src/planner-baseline/CLAUDE.md` that say that this part is not built yet.
- The text of other modules that § Text of other modules that changes of the SPEC names: two places in `src/reconcile/SPEC.md` and one rule in `src/push-command/SPEC.md` (done in the spec phase), and the comment above
  `readStoredBalances` in `src/reconcile/check-actual.ts` (in the implement phase: that comment and nothing else in the file).

Not in this task:
- Any change to the code of `buildBaseline` or to PB1 to PB12.
- The page and its call of the three functions (T174), and showing the card balances there.
- Any other change to another module (never its behaviour or tests), a new config field, or a write to the store.
- A balance brought forward to today, and dated extra payments or payment holidays in a debt (§ Out of scope there).

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-baseline/SPEC.md` § Reading and debts. Examples E4 to E7 and the invariants of the second part are there too; each invariant gets a test.

- [ ] RD1 The result has one entry per configured account, per configured loan and per account of kind `credit_card`, each list in config order. Accounts of every kind, on and off budget, are there.
      `importedTo`, `records` and `balances` are what `storedImportedTo`, `storedRecords` and `readLoanBalances` give, also for an account that was never imported (null and no records) and a
      loan without entries (no balances).
- [ ] RD2 The store calls are made in the order of the table in § Reading, one at a time: none starts before the one before it has answered. No other function of the store is called. For a card without rules
      `imports.balances` is not called.
- [ ] RD3 For each store call of each read, all three failures give `storage` with the right `part` and `id`: the call gives an error, throws, or rejects. No later store call is made, the
      promise never rejects, and the error has exactly its three fields.
- [ ] RD4 A stored state, record, loan document and card balance that is not valid gives `stored-invalid` with the right `part` and `id`, and no later store call is made. A failure of only the second read of a
      card's imported day has the part `card-balance`.
- [ ] RD5 When an import is saved between any two store calls, the read succeeds, and the records of an account hold every record of the import that saved its `importedTo`. The next call gives the new data.
- [ ] RD6 The balance of a card is right in each row of example E4: the type, the highest number, both signs, 0, and the three reasons for `unknown`. `referenceDate`, `balance_check_from`, the tolerance and the
      imported day change nothing.
- [ ] RD7 For each loan the first line of the table in § Debts from the loans that applies decides, also when later ones apply too. A loan with the balance 0 is `paid-off` also without a rate, and a loan with
      `principal_ore` but without a balance up to `today` is `no-balance`. Each loan is in exactly one list, in config order.
- [ ] RD8 Each field of a debt is as stated, for a loan with a fixed payment, a serial loan and an annuity with a term, with and without a fee. The remaining months are those on the day of the balance, also
      with a payment holiday before that day under `extend` and `keep-end`, and extra payments and later holidays change nothing (example E5).
- [ ] RD9 The rate is that of `today` and not of the day of the balance, from the config and from a fact, and `rate` has the fact's id and its label as stored. No series, no period, an unknown value, a wrong unit and a rate
      below 0 each give `no-rate` (example E6).
- [ ] RD10 `term-ended` is decided on `today`. `no-schedule` is given for a payment that does not cover the interest, for more than 1200 remaining months whatever `max_schedule_rows` is, and for an
      amount outside the safe range; a lower `max_schedule_rows` and `interest_rounding` change nothing (example E5).
- [ ] RD11 Each wrong use of § Wrong use throws `TypeError` with the name of the argument and without a value, also when the loan it is about would be absent, and `today` is checked first. No argument is changed.
- [ ] RD12 Example E7: from a store, the three functions in a row give the baseline of E2, and `evaluateScenario` accepts it. `src/planner-baseline/index.ts` exports exactly the names of
      § Public API and § Public API of the second part, and the module imports only what `src/planner-baseline/CLAUDE.md` allows.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; the code is ready for review.
- **Done:** all 4 steps of the plan. `baselineDebts` (`debts.ts`), `readBaselineData` (`read.ts`), both exported from `index.ts`, and the one comment in `src/reconcile/check-actual.ts`. Commits: `T173: read the stored data and make the
  debts` (steps 1 and 2), `T173: comment of readStoredBalances names when the order holds` (step 3).
- **Done before (tests phase):** interface stubs (`index.ts`, `types.ts`) and the tests below. Commit: `T173: hand-off tests`. All test files are in `src/planner-baseline/`:
  - `planner-baseline.reading.test.ts`: RD1 to RD4, RD6 with E4, and the invariants about the reading (only reads, never rejects, all or nothing, a card balance is only in `cards`).
  - `planner-baseline.reading-store.test.ts` (a real store): RD5, RD12 with E7, and that a read leaves the stored data as it was.
  - `planner-baseline.debts.test.ts`: RD7, RD8 and RD10 with E5, RD9 with E6, RD11.
  - `planner-baseline.debts.properties.test.ts`: the invariants about the debts.
  - `planner-baseline.reading.exports.test.ts`: RD12, the types and signatures (by the type checker).
  - `planner-baseline.wrong-records.test.ts`: the two corrections of § Errors and wrong use. The code exists, so they pass already.
  - `planner-baseline.imports.test.ts` (approved file): RD12, exports and imports; only the five tests of § Approved tests that change are amended, with new names where the old one was wrong, and the heading texts around them.
- `Proof: 197 tests in 7 files pass with the throwaway implementation. Shown to fail: 180 on the stubs, 14 on 30 deliberate faults, 2 by the type check only. Not checked (names that existed before): 1. Slow (over 1 s): none.`
- **Next step:** the review of the branch, then the merge gate.
- **Failing checks:** the parts of `pnpm check` were run one by one, because the whole stops in the AI sandbox. All 474 tests of the module pass. `pnpm test`: 9 of 17384 tests fail, all B11 and B14 of `src/actual-sync`,
  which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm format:check` reports one internal error, on a placeholder file of the sandbox that is not in the repository, and nothing on a file of the repository. Types, lint,
  `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed (implement phase):** `src/planner-baseline/debts.ts`, `src/planner-baseline/read.ts`, `src/planner-baseline/index.ts`, `src/reconcile/check-actual.ts`, `docs/tasks/T173-baseline-reading-debts.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The section is approved (T171), so the spec phase copies RD1 to RD12 and corrects only what no longer fits the code. [U]
- Every function that this part calls is exported by its module today. [V] (read in the index files of `src/ingest`, `src/reconcile` and `src/loans`)
- The two corrections of § Errors and wrong use are the follow-ups in the task file of T170. They describe what the code does and change no behaviour, so they are done here and not in a task of their own. [U]
- Examples E4 to E7 were worked out by hand and not run, so they stay [L] until the tests phase. If one is wrong, the phase says so and does not bend the code to it.
- The risk is money: the debts and their rates go into the plan. [U]
- No new fact, dependency, secret, port or host is needed: the caller passes a store that is open already. [V] (read in § Reading and debts)

Decided in the spec phase, in an unattended run:
- § Reading and debts fits the code: the signatures, results and errors of the functions it names in `src/ingest`, `src/reconcile`, `src/loans` and `src/store`, and the way the planner builds the schedule of a debt. [V] (read
  in the code) RD1 to RD12, the invariants and E4 to E7 are unchanged.
- E4, E5 and E6 were followed once more by hand against `src/reconcile` and `src/loans`, and no difference was found. They were not run, so they stay [L].
- § Errors and wrong use now has the two corrections. The `TypeError` for a booked record without a booking day comes after `reserved-id` and before `manual-history-empty`, and holds for every configured account, also one that
  is off budget. [V] (read in `src/planner-baseline/build.ts` and `months.ts`)
- Recommended for the tests phase: a new test for each of the two corrections, because no approved test decides them. They describe code that exists, so they pass from the start. PB11 keeps its text and its tests. [U]
- The SPEC and `src/planner-baseline/CLAUDE.md` already say "built by T173", because the branch is merged as a whole. Until the implement phase is done, that is ahead of the code. [U]
- `src/planner-baseline/CLAUDE.md` § Imports is one list now. The module may import the same as before; new is that its tests may call `src/store`, for a real store in RD5 and RD12. [U]
- `src/planner-web/SPEC.md` and its `CLAUDE.md` still say "not built yet" about the page; T174 changes that. [U]
- 12 criteria, not split: T171 decided this. [U]
- No ADR and no config option is needed. [U]

Decided in the tests phase, in an unattended run:
- Examples E4 to E7 were run as tests in the proof, and every expected value of the SPEC held. The SPEC still says "not run [L]", because this role may not change it. Recommended: the implement phase changes that sentence. [U]
- The tests of the two corrections are in a file of their own, so that no approved file but `planner-baseline.imports.test.ts` changes. [U]
- The import test keeps its old strictness: a type from `src/loans`, `src/reconcile` or `src/ingest` needs `import type`, not `import { type … }`. [U]
- Not tested: an exception of the schedule functions that is no `RangeError` (§ Debts from the loans, line 5). No input was found that gives one there. That what `scheduleInputFromConfig` throws propagates is tested. [U]

Decided in the plan phase, in an unattended run:
- The sentence of the SPEC that E4 to E7 were "not run [L]" stays in this task: the implement phase may not write a SPEC. [V] (read in the role settings) Recommended instead: the spec phase of T174 changes it. [U]
- An error of `scheduleInputFromConfig` other than `term-ended` cannot occur after the checks. If it does, `baselineDebts` throws an `Error` with a fixed message and does not turn it into a reason, which would hide a fault. [U]
- The planner does not export how it builds the schedule of a debt, so `debts.ts` repeats these few lines; the module may take only types from the planner. [V] (read in `src/planner` and in the module's `CLAUDE.md`)

Decided in the implement phase, in an unattended run:
- Steps 1 and 2 of the plan are one commit, because both replace a stub in `index.ts`. No other deviation from the plan. [U]
- The two cases that cannot occur after the checks of `baselineDebts` throw an `Error` with a fixed message. They have no test, because no input was found that gives one. [U]

Decided after round 1 of the spec gate, in an unattended run:
- `src/reconcile/SPEC.md` § Rules from the config said that no other module reads the sign of a stored balance. RD6 makes that wrong, so the line now names `src/planner-baseline`, and the SPEC lists it in § Text of other modules
  that changes. It is amended here and not in a task of its own, because the two must agree when the branch is merged. [U]
- The SPEC and `CLAUDE.md` files of all modules, the ADRs and the runbooks were searched for other statements about who reads balances, signs, records or loan balances. No other line becomes wrong through this task. [L] (a search
  by words, not a full reading)
- Found on the way and not changed: `src/reconcile/SPEC.md` § Open questions, Transfer matching, says that a pair "is only shown". That has not been so since T170, which uses pairs and has the limit in `src/planner-baseline/SPEC.md`
  § Out of scope, Known limits. Recommended: a later text task corrects it; this task does not change how pairs are used. [U]

Decided after round 2 of the spec gate, in an unattended run:
- The order "balance before records" protects a comparison: an import in between can then only add records with higher numbers. A card balance is only shown, so the order of § Reading stays, and the contract of
  `readStoredBalances` is made exact instead. [U] The function itself does not depend on the order: it never reads the records. [V] (read in `src/reconcile/check-actual.ts`)
- The comment in `src/reconcile/check-actual.ts` repeats the contract, so it changes in this task too, in the implement phase, because the spec role may not write code. It is a comment only: no behaviour and no test of
  `src/reconcile` changes. [U]
- The SPEC and `CLAUDE.md` files, the ADRs, the runbooks and the comments in the code were searched once more, for the order of reads, for who calls or reads what, and for the functions of `src/ingest`, `src/reconcile` and
  `src/loans` that this part calls. Found besides: the list of callers in `src/reconcile/SPEC.md` § Balance in Actual, which is amended. [L] (a search by words, not a full reading)
