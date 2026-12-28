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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
