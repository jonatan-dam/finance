---
id: T130
title: "Planner baseline: build it from the stored data (spec)"
module: planner-baseline
type: spec-only
risk: money
spec: src/planner-baseline/SPEC.md#baseline-from-stored-data
allow_deps: false
depends_on: [T127, T128, T129]
paths: []
created: 2026-12-28
source: roadmap G9
---
## Goal
Create `src/planner-baseline/SPEC.md` and `src/planner-baseline/CLAUDE.md` for the part that builds the planner's baseline (`Plan` in `src/planner/SPEC.md`
§ Scenarios) from the stored records, the bank's balances and the entered loan balances. Today the baseline is only a file that the user of the app writes by hand
(`src/planner-web/SPEC.md` § Baseline document), and both specs name the building as a later task. It is a module of its own, because `src/planner` is pure and
may import neither the config nor the store, and `src/planner-web` may not import `src/ingest` or `src/loans`. Roadmap G9 asks for it. No code.

In scope:
- What each part of a `Plan` comes from: incomes, debts, fixed costs, categories with their past months, and borrowers. What stored data cannot give (a gross
  income with its tax card, the income and other debt of a borrower, a credit limit) stays entered by hand.
- Which stored records count (§ Stored records of `src/ingest/SPEC.md`): only booked ones or also pending ones, which accounts, and which calendar months, with
  `planner.past_spending_months`. What happens with a month that was not imported in full, with too few months, and with a month without spending. The planner needs the
  same number of months for every category and amounts of 0 or more.
- The rules that make a record an income, a fixed cost or spending in a category: what they compare with, by the names of the fields that a route delivers, what
  happens when a record fits two rules or none, and money that comes back. The section names the config fields for the rules with their form, limits and
  defaults; T131 builds them.
- How one monthly amount is made from several records, for an income and for a fixed cost, in whole øre. Among others a month with two payments, a month
  with none, and the months of `tax.holiday_pay_month` and `tax.half_tax_month`.
- What must not count as income or spending: transfers between the user's own accounts (`findTransfers`, `src/reconcile/SPEC.md` § Transfer matching) and the payments on
  a loan (`src/loans/SPEC.md` § Payment detection, T129), which the debt already holds. What happens with a pair or payment that is not certain.
- A debt from a loan in the config: the newest entered balance (`latestLoanBalance`), the rate on the day (`resolveLoanRate`), the remaining term or the fixed payment, and
  the fee. What happens with a loan without an entered balance, without a rate, with an ended term, or that is paid off.
- What a bank's balance is used for, and the sign of a debt on a credit card (`balance_check` of the profile).
- How the parts entered by hand and the parts from the store are put together, and which one counts when both give the same item.
- What the result says about each number: whether it is from stored data or entered by hand, the day or the months it is from, the label of a rate, and what is
  missing and why. The page (T132) shows this.
- The errors: a store call that fails, a stored document that is not valid, and an amount out of range. Nothing is skipped silently.
- Who reads the store and who computes: a pure part with the stored data and today's date as arguments, and a part that only reads. No write of any kind.
- At most 12 acceptance criteria for the pure part and the reading part together, with invariants and synthetic examples. If they need more, the SPEC divides them
  over two follow-up tasks with at most 12 each.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and the config fields themselves (T131).
- How the page shows the result, and how it chooses between the file and the stored data (T132).
- Any change to `Plan`, to the planner's rules or to the baseline document by hand.
- Reading categories or amounts from Actual, a new field in an adapter, and finding incomes or costs without a rule by guess.
- Recognising loan payments (T129) and entering balances, which belong to roadmap G8.

## Acceptance criteria (copied from the approved SPEC section)
These are the criteria of the first part of the module: building the baseline. One follow-up code task builds them; this task itself has no code. The sections and the examples E1 to E3
are in `src/planner-baseline/SPEC.md`. Reading and debts have no criteria here: they are a draft, for a follow-up spec task (see Decisions).

- [ ] PB1 The counted months follow § Months that count: `from` in the middle of a month, the month of the first record, `importedTo` on the last day of a month and
      one day later, `today`, more and fewer whole months than wanted (examples E1).
- [ ] PB2 Without counted months the three reasons are right, every rule that is not replaced by hand is absent with `no-months`, `rest` and `historyMonths` are null, and debts and items
      by hand are in the plan unchanged.
- [ ] PB3 Each field of a matcher compares as in § How a rule compares, for money out and money in. All fields of a matcher must fit, and one matcher of a rule is enough.
      A field without a value does not fit, apart from the name, which then uses the description.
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
      The module imports only what `src/planner-baseline/CLAUDE.md` allows.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec done; waits for the spec gate (round 2).
- **Done:** repaired what round 1 of the spec gate found (S5): one rule for doubtful money in. It skips all rules and goes to `moneyIn`, so it is never an income and lowers no cost. Changed for
  this: § Purpose, the table and the text of § Which item a record belongs to, two comments in § Public API, PB4, PB6, PB9, one new invariant, two new rows in E3, one known limit,
  and the invariant in `src/planner-baseline/CLAUDE.md`. From the sessions before: the task is split after the runner's check of its size. `src/planner-baseline/SPEC.md` now specifies building the baseline (`buildBaseline`, PB1 to PB12) and its config options;
  reading the store and making the debts is a draft at its end, marked as not approved and without criteria, with two follow-up tasks (spec, then code) in § Out of scope.
  `src/planner-baseline/CLAUDE.md` agrees with that. From the session before: the line in `src/planner/SPEC.md` § Out of scope. No new fact was needed. Commits: `T130: hand-off spec`.
- **Next step:** the spec gate. Then T131 (config fields) and the follow-up tasks in the order of § Out of scope. T132 (page, spec) depends only on this task, but is best written after the
  spec of reading and debts. The code tasks first need functions of `src/loans` that are not built yet.
- **Failing checks:** none known. Types, lint, format, fixtures, secrets and `pnpm public:check` were run and pass (the format check prints a
  message about `.mcp.json`, an unreadable placeholder of the AI sandbox that is not in the repository). The tests were not run: no code changed.
- **Files changed:** `src/planner-baseline/SPEC.md`, `src/planner-baseline/CLAUDE.md`, `src/planner/SPEC.md`, `docs/tasks/T130-planner-baseline-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- No module can do this today without breaking an import rule. [V] (read in `src/planner/CLAUDE.md`, `src/planner-web/CLAUDE.md` and `src/loans/CLAUDE.md`)
- The module is `src/planner-baseline`. It may import the index files of `core`, `config`, `facts`, `store`, `ingest`, `reconcile`, `loans` and `planner`; the spec phase
  leaves out what it does not need. It never imports `src/planner-web`, whose `run.ts` calls it. [U]
- The source is the store only, as roadmap G9 says. The categories that the user of the app sets in Actual are not read back. [V] (read in `docs/ROADMAP.md`; not reading them
  is also in § Out of scope of `src/actual-sync/SPEC.md`)
- The rules are in the instance config, next to the detection rules of the loans, and not in the baseline file. So a baseline file of version 1 keeps its form. [U]
- No name of a payee, shop, bank or employer is in the code, the SPEC or a fixture. Examples use invented values. [V] (the hard rules of `CLAUDE.md`)
- Spending that fits no rule is shown as an amount of its own and never dropped, so that the budget is not better than the data. [U]
- An item that is entered by hand counts before the stored one with the same id, and the result says so. [U]
- A baseline is computed again each time and not stored, as for the pairs of transfers and the comparisons of loan balances. [U]
- A loan without an entered balance is reported as missing. A balance is never made up from `principal_ore`. [U]
- An income from stored records is net, because a bank record holds what was received. [L]
- Whether a bank delivers the name of a payee in a form that stays the same from month to month is not known. [?] The rules must say what happens when it changes.
- The functions of § Monthly balances (`readLoanBalances`, `latestLoanBalance`) are specified but not built yet, and neither is payment detection. This task needs only their
  SPEC sections; the follow-up tasks that build this module need the code. [V] (searched in `src/loans`)

Taken in the spec phase, without an interview (unattended run); each is the recommended option:
- Split after the runner's check of the size (20 criteria, at most 12). This task keeps building the baseline (PB1 to PB12, which were PB9 to PB20 in the version that was sent back).
  Reading the store and making the debts go to a follow-up spec task. This differs from the goal, which allows two code tasks from one SPEC. [U]
- Building is the first part, and not reading, because T131 (config fields) and T132 (page) start from its rules, options and result types. So that it can be tested and merged alone, it takes
  the records and the finished debts as arguments. The result no longer passes card balances through, which it only copied: the caller has them from the reading. [U]
- The eight criteria for reading and debts were never approved and are removed. Their rules, types and examples stay in the SPEC as a draft that is marked as not approved: the
  follow-up task starts from it, and T132 can see what is planned. The decisions below about a card's balance, the rate and age of a debt, and the first read that fails belong to the
  draft, and that task can still change them. [U]
- Where the data leaves a doubt, the budget must not look better than the data. So doubtful money out (an ambiguous transfer, an unclear loan
  record, a payment on a loan that gives no debt) goes on to the rules for costs and else counts as spending without a rule. [U]
- After round 1 of the spec gate: doubtful money in skips all rules, not only those for incomes, and is shown in `moneyIn` and `doubtful`. Lowering a cost would make the budget better
  than the data just as an income would. The price is that a real income can be missing in a month; the user of the app can enter it by hand. [U]
- Spending without a rule is a category `unsorted` in the plan, so that the budget and the stress test count it. Money in without a rule is shown but is not an income. [U]
- Only booked records of on-budget accounts in whole months count. The existing `on_budget` is used and not a new list of accounts. A new date `planner_baseline.from` says from when the records
  are complete, because the store does not keep it. [U]
- When several rules fit, the first counts: incomes, fixed costs, categories, and then the order in the config. The item gets a note. [U]
- A monthly amount is the average (income rounded down, cost up) or, per rule, the newest month. For an income the holiday-pay and half-tax months are left out, unless its rule says otherwise. [U]
- A card's balance is shown and never put in the plan: the purchases are spending already, and a debt needs a rate, a term and a limit. [U]
- A debt has the rate of today and the remaining months on the day of its balance; the balance is not brought forward. [U]
- Histories of different lengths are cut to the shortest, those by hand too, because the planner needs equal lengths. An empty one by hand is an error. [U]
- The first read that fails ends the whole read, so no baseline is built from a part of the data. [U]
- The config refuses `planner_baseline` without `planner` or `reconcile`. T131 builds that. [U]

## Before first use
- With the user's own data, outside this repository: check that each rule takes the records it should, and that a payee keeps the same name and account from month to month.
