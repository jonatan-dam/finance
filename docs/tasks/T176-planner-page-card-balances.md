---
id: T176
title: "Planner page: show the card balances next to the baseline"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#card-balances
allow_deps: false
depends_on: [T173, T174, T175]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Build the part of `src/planner-web/SPEC.md` § Baseline from stored data that T175 specifies (anchor `card-balances`). With `planner_web.stored_baseline` in the config, the page shows for each configured credit card
what the bank says is owed and from which day that balance is, or why it is not known, and says that it is not in the plan. It uses the `cards` that `readBaselineData` gives already (T173) and the source
block of T174. Without the option the page stays exactly as it is.

Not in this task:
- Any change to the plan, to `src/planner-baseline` or to how a card balance is read.
- A comparison that the app calculates, a debt made from a card balance, and the balances of other accounts.
- The demo and `config/example.json`.
- A new config option, route or dependency, and any write to the store.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from the part of T175 and writes no new rules, unless that part has a gap. [U]
- The page only formats: the amount, its sign and its day come from `readBaselineData`. [V] (`src/planner-web/CLAUDE.md`; `src/planner-baseline/SPEC.md` § Reading and debts)
- Approved tests change only where the part of T175 names them. [U]
- The risk is money: the page shows an amount and the sign decides who owes whom. [U]

## Before first use
- With synthetic data only, look at the card balances on the list page and the compare page in a browser, also in a narrow window.
- With the user's own data, outside this repository, check that the balance of each card, its sign and its day are shown right (`src/planner-baseline/SPEC.md` § Open questions of the second part). Never by an AI
  session.
