---
id: T213
title: "Loan interest: read the accounts and balances of the loans"
module: loan-interest
type: feature
risk: money
spec: src/loan-interest/SPEC.md#loan-interest-of-a-year
allow_deps: false
depends_on: [T210]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
The new module `src/loan-interest` gets its first code: `readLoanInterestData(store, loans)` reads from the store what the interest of any income year needs. That is the imported day and the records of each account that a loan names, and the
entered balances of each loan. An account or a loan that cannot be read is marked with its reason and does not stop the others. T210 specified it in `src/loan-interest/SPEC.md` § Loan interest of a year, with YR1 to YR6 and the example R1.
It builds on `storedImportedTo` and `storedRecords` of `src/ingest` and on `readLoanBalances` of `src/loans`.

The spec phase checks that YR1 to YR6 still fit the code of these three functions and of the store, and copies the criteria.

Not in this task:
- The interest of an income year (`loanInterestOfYear`) and its types: it is a draft in the same file, without criteria, and waits for two facts.
- The planned payment days of a loan (T212), and any other change in `src/loans`, `src/ingest` or `src/store`.
- The command that shows the projection, and any output.
- Any write to the store, a new stored document, or a new config field.

## Acceptance criteria (copied from the approved SPEC section)
R1 and R2 are in `src/loan-interest/SPEC.md` § Synthetic examples.

- [ ] YR1 `src/loan-interest/index.ts` exports the function `readLoanInterestData` and the types `LoanInterestReadError`, `LoanAccountData`, `LoanBalanceData` and `LoanInterestData`, and nothing else. The module imports only what
      `src/loan-interest/CLAUDE.md` allows, and uses no clock, no randomness, no process and no console.
- [ ] YR2 The store calls of R1 are exactly the stated ones, in that order, and none starts before the one before it has answered. An account that two loans name is read once. No other function of the store is called, and without a loan none is.
- [ ] YR3 `importedTo`, `records` and `balances` are what `storedImportedTo`, `storedRecords` and `readLoanBalances` give. For an account without an imported day (never imported, or only incomplete answers) `records` is `[]` and `imports.records` is not
      called. A loan without entries has `balances` `[]`.
- [ ] YR4 For each store call, each of these makes only that account or loan `not-read` with `storage`: the call gives an error, throws, or rejects. All later reads are made, and the promise never rejects.
- [ ] YR5 A stored state, record or loan document that opens but is not valid gives `stored-invalid` for its account or loan only, as in R2. A `not-read` element has exactly its three keys, and no marker placed in the store's errors, or in the documents
      that are not valid, is in the result.
- [ ] YR6 When an import is saved between any two store calls, the read succeeds, and the records of an account hold every record of the import that saved its `importedTo`. Records are compared by id, because the later import can have changed one.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement done: the three steps of `docs/tasks/T213-plan.md` are finished, without a deviation.
- **Done in the implement phase:** `readLoanInterestData` in its own file, and its export in place of the stub. Commit "T213: read the accounts and balances of the loans".
- **Proof: 67 tests in 3 files pass with the throwaway implementation. Shown to fail: 60 on the stubs, 5 on 20 deliberate faults, 2 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.**
- **Done in the plan phase:** the plan. Commit "T213: hand-off plan".
- **Done in the tests phase:** the stubs, one shared helper and three test files. Commits "T213: hand-off tests" (two sessions; the second ran the proof and only moved a type in the reading test).
  - `src/loan-interest/loan-interest.exports.test.ts`: YR1 (exported names, types and signature, allowed imports, no clock, randomness, process or console).
  - `src/loan-interest/loan-interest.reading.test.ts`: YR2 to YR5 with R1 and R2 on a store that notes its calls, and the invariants.
  - `src/loan-interest/loan-interest.reading-store.test.ts`: YR6, R2, documents that do not open, a closed store, and "nothing is written", on a real store.
- **Next step:** the review of the branch.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md` § Known limits); the other 20 615 pass, with all 67 of `src/loan-interest`. Every other part of `pnpm check` passes. The parts were run separately, and the full suite in two shards.
- **Files changed:** in the implement phase `src/loan-interest/read.ts`, `src/loan-interest/index.ts`, this file and `docs/STATUS.md`; in the plan phase `docs/tasks/T213-plan.md`, this file and `docs/STATUS.md`; in the tests phase `src/loan-interest/index.ts`, `src/loan-interest/types.ts`, the three test files above, `tests/helpers/loan-interest.ts`, `docs/tasks/T213-loan-interest-reading.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The signature, the order of the reads, the errors and the criteria come from T210 and are not chosen again here. [U]
- The task waits for no open fact and not for `projectTax`: what is read does not depend on them. [V] (read in `src/loan-interest/SPEC.md` § Purpose and § Out of scope)
- It does not build on T212, so it can run while that one waits. T212 moves § Planned payment days out of the same SPEC file; this task leaves that section, DL1 to DL6 and W1 to W9 alone, and changes only the lines about the reading. [U]
- `storedImportedTo`, `storedRecords` and `readLoanBalances` are exported already. [V] (read in `src/ingest/index.ts` and `src/loans/index.ts`)
- The imports are those that `src/loan-interest/CLAUDE.md` allows. "No code yet" in that file and in the SPEC is corrected by this task. [U]
- The risk is money: a payment that is not read would make the interest of a year too low. [U]
- No new dependency, outside host or port, and no new way to store a secret: the caller opens the store. [U]

Decided in the spec phase, in an unattended run:
- YR1 to YR6 fit the code: an import writes its records and its state in one commit and no call deletes a record (YR6), a stored record can be passed as a `LoanPaymentRecord`, and the three functions give `stored-invalid` as the SPEC says. [V] (read in `src/store/import-data.ts`, `src/ingest` and `src/loans`; not run)
- YR5 is clearer, not different: a document that the store cannot open gives `storage`, as the store reports it, and one that opens but is not valid gives `stored-invalid`. The markers are those in the store's errors and in the documents that are not valid, because the texts of valid records belong in the result. [U]
- YR6 is clearer, not different: records are compared by id, because a later import can change a record, for example from pending to booked. [U]
- Records are passed on with all their fields, also those that `LoanPaymentRecord` does not name. YR3 already says so; copying only some fields would be a second rule. [U]
- R2 is new: R1 shows only the calls, and R2 shows a result. It was worked out by hand. [U]
- The table of readers in `src/ingest/SPEC.md` § What it means for the readers does not change here: reading applies none of its rules. The follow-up spec task of the interest adds the module there. [U]
- Six criteria, so no split. No new fact, no ADR and no open question for this task. [U]

Decided in the tests phase, in an unattended run:
- YR1 is tested as: the module loads exactly `storedImportedTo`, `storedRecords` and `readLoanBalances` from `src/ingest` and `src/loans`, because the SPEC reads with these and their rules are never copied. [U]
- Anything that a store call throws or rejects with gives `storage`, also an object whose `kind` is `stored-invalid`: only an answer of the three functions can say that. [U]

Decided in the plan phase, in an unattended run:
- The function gets its own file, `src/loan-interest/read.ts`, like the reading in `src/planner-baseline`. Its small helper for one read is written again and not shared, because that would change a module outside this task. [U]
- "No code yet" is in neither the SPEC nor the `CLAUDE.md` of the module any more, so the implement phase changes no text there. [V] (searched on 2027-01-02)
