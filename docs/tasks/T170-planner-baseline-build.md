---
id: T170
title: "Planner baseline: build the baseline from the records and the entries by hand"
module: planner-baseline
type: feature
risk: money
spec: src/planner-baseline/SPEC.md#baseline-from-stored-data
allow_deps: false
depends_on: [T130, T131, T147]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Build the pure function `buildBaseline` of `src/planner-baseline/SPEC.md` § Baseline from stored data (T130). Afterwards the module makes the planner's `Plan` from the stored bank records, the debts, the rules in
`planner_baseline` of the config and what the user of the app entered by hand. For each item it says where the number comes from and which months or day it is from, and it says what is missing or in doubt. It is the first
code of the module. It builds on the config fields (T131), on `findLoanPayments` (T147) and on `matchTransfers`, which are all there. Nothing calls it yet: reading the stored data and making the debts, and then the page,
have tasks of their own.

In scope:
- `src/planner-baseline/index.ts` with `buildBaseline` and the types of § Public API, and nothing else.
- The criteria PB1 to PB12, with the synthetic examples E1, E2 and E3, and a property test for each invariant.
- The internal helper that compares a record with a rule (§ How a rule compares), which uses the same white space as `src/config/SPEC.md` § Open questions says.
- The lines of the SPEC and of `src/planner-baseline/CLAUDE.md` that say that nothing is built yet, or that `findLoanPayments` is not built yet.

Not in this task:
- § Draft: reading and debts: `readBaselineData` and `baselineDebts`, with their types. The draft is not approved (T171). The types `StoredAccount`, `LoanDebt`, `LoanDebts` and `NoDebtReason` are part of § Public API, so
  they are built here; the tests pass the debts themselves.
- Any import of `src/store`, and any reading or writing.
- The page, its config option (T172), and any new config field.
- Any change to how payments on loans and transfers are found, or to `src/planner`.

## Acceptance criteria (copied from the approved SPEC section)
E1 to E3 and the invariants are in `src/planner-baseline/SPEC.md` (§ Synthetic examples, § Invariants). Each invariant gets a property test.

- [ ] PB1 The counted months follow § Months that count: `from` in the middle of a month, the month of the first record, `importedTo` on the last day of a month and
      one day later, `today`, more and fewer whole months than wanted (examples E1).
- [ ] PB2 Without counted months the three reasons are right, every rule that is not replaced by hand is absent with `no-months`, `rest` and `historyMonths` are null, and debts and items
      by hand are in the plan unchanged.
- [ ] PB3 Each field of a matcher compares as in § How a rule compares, for money out and money in. All fields of a matcher must fit, and one matcher of a rule is enough.
      A field without a value does not fit, apart from the name, which then uses the description. White space is what `\s` matches.
- [ ] PB4 A record that reaches the rules and fits several goes to the first by the order income, fixed cost, category and then config order, with `fits-several` on that item. An income
      rule never takes money out. Pending, vanished and off-budget records and those of other months are in no amount.
- [ ] PB5 Both sides of a transfer pair, also one with an off-budget account or with its other side in a month that does not count, are left out, and each side that is in a counted account
      and month is counted in `transfers`, with `fitsRule`. A sure payment on a loan with a debt from `input.debts` or by hand, or on a paid-off loan, is left out and counted in `loanPayments`.
- [ ] PB6 A record of an ambiguous transfer, an unclear loan record and a sure payment on, or return from, a loan without a debt are doubtful. With money out they go to the
      fixed-cost and category rules, and else to `unsorted`. With money in they go to `moneyIn`, also when an income, fixed-cost or category rule fits. `doubtful` has the right
      reason, number and amount for each.
- [ ] PB7 The amount of an income is right for `average` (rounded down) and `newest`, with special months left out and counted, with two payments in a month and with none. With
      special months only, the income is absent with `only-special-months`.
- [ ] PB8 The amount of a fixed cost is right for `average` (rounded up) and `newest`. Money that comes back lowers its month, and a total below 0 is raised to 0 with its note, for
      fixed costs and for categories.
- [ ] PB9 Every category has one amount per month, with 0 for a month without spending. `unsorted` is the last category whenever months are counted, and `moneyIn` has, per month,
      the money in without a rule and the doubtful money in.
- [ ] PB10 An item by hand replaces the stored one with its id in the same list only, with `origin.stored` as specified, and the order of the lists, of `items` and of `absent` is right.
      A debt by hand with a loan's id also makes that loan's payments left out.
- [ ] PB11 All categories are cut to `historyMonths`, also with a shorter and a longer history by hand. The three errors occur as specified, and each wrong use of § Errors and wrong use
      throws `TypeError` without a value in the message.
- [ ] PB12 The whole of example E2 gives the plan, the items with their notes and the rest shown there, each change of E3 has its effect, and `evaluateScenario` accepts the plan of E2.
      It also accepts the plan when each rule has an `id` of 64 characters and a `label` of 100 UTF-16 code units, the greatest that the config accepts.
      The module imports only what `src/planner-baseline/CLAUDE.md` allows.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Baseline from stored data was compared with today's code of `src/loans`, `src/reconcile`, `src/config`, `src/planner` and `src/core`. Four points were made exact (below, "Decided in the spec phase"), the lines
  that were out of date since T131, T143 and T147 were corrected, and PB1 to PB12 were copied to this file. Commit: "T170: hand-off spec".
- **Next step:** the spec gate, then the tests phase: tests for PB1 to PB12 and the invariants.
- **Failing checks:** none known; the tests were not run, because no code changed.
- **Files changed:** `src/planner-baseline/SPEC.md`, `src/planner-baseline/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The section is approved (T130), so the spec phase only copies PB1 to PB12 and corrects what no longer fits the code since T131 and T147. [U]
- The functions and the config types that the module needs are exported: `findLoanPayments`, `matchTransfers`, `PlannerBaselineConfig` and the types of its rules. [V] (read in the index files of `src/loans`, `src/reconcile`
  and `src/config`)
- The module has only its SPEC and its `CLAUDE.md` today, so no approved test of its own can change. [V] (listed in the repository)
- The limits of an `id` and a `label` in the config repeat those of `src/planner`. A test of this module finds a difference, as `src/config/SPEC.md` § Open questions asks. [U]
- The open questions of the SPEC (whether a bank keeps the text of a payee, the form of account numbers, the fields of the adapter `sb1`) do not block this task: the SPEC says what happens in each case. [V] (read in
  § Open questions there)
- The risk is money: the result is the income, the debts and the spending that the planner calculates with. [U]

Decided in the spec phase, in an unattended run:
- The section fits the code: the signatures and results of `findLoanPayments` and `matchTransfers`, the types of the rules, `Plan` and `IngestRecord` are what it uses. [V] (read in the code) No rule for the place of a record and
  no example was changed.
- E1 to E3 were followed once by hand and no difference was found. They were not run, so they stay [L] until the tests phase.
- White space in the comparison is what `\s` matches, as in the code of `src/loans` and in the config. It is now in § How a rule compares and in PB3. [U]
- `raised-to-zero` is given only for a month that the amount in the plan uses. The SPEC did not say what happens for an older month with `newest`, or for a category month that `historyMonths` cuts off; the note would then
  describe a change that is not in the plan. `totals` still shows those category months. [U]
- The comment on `RecordTotals.months` now agrees with § Monthly amounts: for a category these are all counted months. [U]
- The test of the greatest `id` and `label`, which `src/config/SPEC.md` § Open questions asks for, is part of PB12. [U]
- `sum` and `add` of `src/core` throw when a partial sum is outside the safe range. [V] (read in `src/core/money.ts`) The SPEC says that a partial sum never gives an error, so the plan phase chooses another exact way to add. [U]
- 12 criteria, not split: one function, and T130 decided this. [U]
- No new fact, config option or ADR is needed. [U]

## Before first use
- With the user's own data, outside this repository, once the page shows this baseline: check that each rule takes the records it should, and that a payee keeps the same name and account from month to month (also in the
  task file of T130).
