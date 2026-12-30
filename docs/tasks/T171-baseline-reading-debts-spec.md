---
id: T171
title: "Planner baseline: read the stored data and make the debts (spec)"
module: planner-baseline
type: spec-only
risk: money
spec: src/planner-baseline/SPEC.md#reading-and-debts
allow_deps: false
depends_on: [T132, T143, T170]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Complete § Draft: reading and debts of `src/planner-baseline/SPEC.md`, so that it can be approved and built: `readBaselineData` reads the stored records, imported days, loan balances and card balances, and
`baselineDebts` makes one debt per configured loan from its entered balance, or gives the reason for none. Their results are what `buildBaseline` (T170) takes, and the page calls all three in a row
(`src/planner-web/SPEC.md` § Startup and reading). The draft has the types, the rules and the examples so far, but no acceptance criteria. The functions of `src/loans` that it waited for are built now (T143). No code.

In scope:
- A check of each rule and type of the draft against the code that it names, as it is today: `storedImportedTo` and `storedRecords`, `loanBalances.list`, `readLoanBalances` and `latestLoanBalance`, `readStoredBalances` and
  `balanceCheckRules`, `resolveLoanRate`, `scheduleInputFromConfig`, `amortisationSchedule` and `scheduleFromPayment`. What differs is corrected in the draft, not in the other module.
- The order of the reads and what an import at the same time can do, the first failure that ends the read, and what the error may name.
- The balance of a card: which stored balance counts, the sign, the reasons for `unknown`, and that it is never in the plan.
- When a loan gives a debt, its values, the day of its balance and its rate with the label, and each reason for none. A balance is never made up from `principal_ore`.
- Wrong use and errors, privacy, invariants, and synthetic examples worked out by hand, those of the draft included.
- At most 12 acceptance criteria for both functions together. If it needs more, the SPEC divides them over two follow-up tasks with at most 12 each.
- The heading and the text that call the part a draft, the exports of `src/planner-baseline/index.ts`, and the import rules and invariants in `src/planner-baseline/CLAUDE.md`, `src/store` and `src/facts` among them.
- `src/planner-web/SPEC.md` § Baseline from stored data (T132), only where it names something of the draft that changes, and its sentences that call it a draft.
- § Out of scope, with a `Follow-up task:` line for the code.

Not in this task:
- Code, and any change to `buildBaseline` or its approved criteria PB1 to PB12.
- What the page shows, its errors and its config option (T132, T172), and showing the card balances there.
- A balance brought forward to today, and dated extra payments or payment holidays in a debt: a `Debt` has no place for them.
- Any new config field, and any write to the store.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-baseline/SPEC.md` § Reading and debts. One follow-up task builds them; this task has no code.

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
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** `src/planner-baseline/SPEC.md` § Reading and debts replaces the draft: types, order of the reads, failures, an import at the same time, card balances, debts, wrong use, privacy, RD1 to RD12, invariants,
  examples E4 to E7, and the approved tests that the code changes. The lines that said T170 "builds" the first part are in the past tense, and § Out of scope names the code as a follow-up task.
  `src/planner-baseline/CLAUDE.md` has the new invariants and imports. `src/planner-web/SPEC.md` no longer calls the part a draft. Commit: `T171: hand-off spec`.
- **Next step:** the spec gate. Then a task for the code: `Planner baseline: read the stored data and make the debts`.
- **Failing checks:** `pnpm test`: 9 of 17105 tests, all B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). Types, lint, format, tool tests, golden, fixtures, secrets and public check
  pass, each run on its own.
- **Files changed:** `src/planner-baseline/SPEC.md`, `src/planner-baseline/CLAUDE.md`, `src/planner-web/SPEC.md`, `docs/tasks/T171-baseline-reading-debts-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- `src/planner-baseline/SPEC.md` § Out of scope names this spec after the building and before its own code. [V] (read there)
- The task waits for T170, because both change the same SPEC and the types `StoredAccount` and `LoanDebts` are then fixed in code. [U]
- The rules of the draft are the recommended ones: the first failure ends the whole read, a debt has the rate of today and the remaining months on the day of its balance, and a card balance is only shown. The spec phase keeps
  them unless the code shows that one cannot work. [U]
- Recommended: the names `readBaselineData` and `baselineDebts` and the kinds and parts of the read error stay as they are, because the approved section of the page uses them (T132). [U]
- `readStoredBalances` has one more error code in its type, `amount-out-of-range`; the draft counts every other error as `stored-invalid`, so it is covered. [V] (read in `src/reconcile` and in the draft)
- The page needs both functions before its own code can be built. [V] (read in `src/planner-web/SPEC.md` § Out of scope)
- The store is open already where the page runs, so no new secret, port or host is needed. If the spec phase finds that one is, that is a question for the owner. [U]
- The risk is money: the debts and their rates go into the plan. [U]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- 12 criteria for both functions, so one follow-up task with the code. [U]
- What differed between the draft and the code, and is corrected in the SPEC [V] (read in `src/loans`, `src/reconcile`, `src/ingest`, `src/planner` and `src/store`):
  - Payment holidays are not without effect: with `extend`, `scheduleInputFromConfig` leaves past ones out of the count of payments, so more months remain.
  - `amortisationSchedule` can throw a `RangeError` instead of giving an error. The draft named only errors.
  - The planner uses the default conventions, so `interest_rounding` and `max_schedule_rows` of a loan have no effect on a debt, and more than 1200 months fail.
  - "A debt never stops the planner" was too wide: the planner never gives its error `loan` for it, but sums near the end of the safe range can still throw.
  - `readStoredBalances` reads the imported day of a card a second time, and its type has the reason `no-usable-balance`, which it never gives.
- A `RangeError` from the schedule is `no-schedule`, so one loan with an extreme amount does not stop the others. Any other exception propagates. [U]
- The type of the read error is called `BaselineDataError` and not `BaselineReadError`: `src/store` and `src/planner-web` export that name for the baseline file. The names of the functions and the kinds and parts of the
  error stay. The page's section never used the name of the type. [U]
- Any exception in a read is `storage`, also one from a check of what was read. [U]
- `balance_check_from`, the tolerance, the reference date and the imported day do not decide which card balance is shown, because they are for a comparison with the records. [U]
- `baselineDebts` also refuses a balance of another loan and an amount below 0, which `latestLoanBalance` does not check. An amount of the wrong loan would otherwise go into the plan. [U]
- After an extra payment under `keep-payment` the monthly cost of a debt can be too low. It is written down as a known limit with a debt by hand as the way out; `src/loans` has the same limit. [U]
- Examples E4 to E7 were worked out by hand against the code and not run: this role may not write a scratch file. They stay [L] until the tests phase.
- The two follow-ups of T170 about § Errors and wrong use (`docs/STATUS.md`) are about `buildBaseline` and so not in this task. [U]
- No new fact, config option, ADR, dependency, secret, port or host is needed. [V] (each function and config field that the SPEC names exists)
