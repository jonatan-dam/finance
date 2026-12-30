---
id: T175
title: "Planner page: show the card balances next to the baseline (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#card-balances
allow_deps: false
depends_on: [T173, T174]
paths: []
created: 2026-12-30
source: roadmap G9
---
## Goal
Specify how the planner page shows, for each configured credit card, what the bank says is owed and from which day that balance is, next to a baseline from stored data. `readBaselineData` gives these balances
already (`cards`, `src/planner-baseline/SPEC.md` § Reading and debts, T173), but the page drops them (T174). They are for show only: a card balance is never in the plan, because the purchases on the card count
as spending already. The user of the app can then compare a balance with a credit line entered by hand. The new part gets the anchor `card-balances` and belongs to § Baseline from stored data. No code.

In scope:
- How the cards reach the page: what `StoredBaselineView` gets, which types are declared again in `types.ts`, and where the name of a card comes from. Only `run.ts` imports `src/planner-baseline`, as today.
- Where the cards stand on the list page and the compare page, and the exact texts: the amount and its day, a balance of 0, a balance where the bank owes the user of the app, and each reason for `unknown`
  (`not-configured`, `balance-includes-pending`, `no-balance`). A balance that is not known has its reason as text, never 0 or an empty cell.
- The text that says that a card balance is not in the plan, and why.
- Whether an old card balance is marked, by which day, and whether that or an unknown balance counts for the second sentence of the note on the compare page.
- A config without a credit card, and a page without `stored_baseline`, which stays exactly as it is.
- That the cards change neither the plan, the calculated results, the fingerprint nor the live updates, and that no name, id, day or amount of a card gets into a log.
- Which approved tests, helpers and rules of T132 change and how, each named with its file, among them those that compare the whole source block or a whole view.
- At most 12 acceptance criteria, with invariants and synthetic examples worked out by hand.
- The example in § Startup and reading of an exception from `stored`, as the SPEC-QUESTION in the task file of T174 recommends: a clock outside the years 1970 to 9999 instead of a record without a booking day.
- § Out of scope, with a `Follow-up task:` line for the code, and the lines in `src/planner-web/CLAUDE.md` and `src/planner-baseline/SPEC.md` that would otherwise be wrong.

Not in this task:
- Code, and any change to how `src/planner-baseline` reads a card balance (RD1 to RD12) or to `buildBaseline`.
- A card balance in the plan, a debt made from one, or a comparison that the app calculates.
- The balances of other accounts, which are not read.
- The demo with synthetic stored data, which has its own line in § Out of scope.
- A new config option, route, dependency or any write to the store.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Goal G9 names balances beside records and loan balances. The approved specs keep a card balance out of the plan and only show it, so showing it with its day is what is left of that part. [U]
- `src/planner-web/SPEC.md` § Out of scope lists the demo with synthetic stored data before the card balances. Neither needs the other, and "Done when" of G9 does not ask for the demo, so this task goes first and
  the spec phase corrects the order there. The demo stays a follow-up line. [U]
- Recommended: the existing `old_after_days` also marks an old card balance, so that no config option is needed. [U]
- Recommended: the name of a card is the `nickname` of its account, as for a loan. [U]
- Recommended: a failed read of a card balance stays an error of the whole baseline, as `src/planner-baseline/SPEC.md` § Reading and `src/planner-web/SPEC.md` § Errors and log say. [U]
- The risk is money: the page shows an amount and the sign decides who owes whom. [U]
