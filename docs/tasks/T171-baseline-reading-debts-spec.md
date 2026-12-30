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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
