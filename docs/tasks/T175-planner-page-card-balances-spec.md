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
From `src/planner-web/SPEC.md` § Acceptance criteria, Card balances. View V and the examples S10 to S13 are in § Synthetic examples there; "the part" is `data-baseline-cards`. T176 builds them.

- [ ] W140 With view V, whose `cards` is empty, neither the list page nor the compare page has a `data-baseline-cards` or `data-card` element or the
      text `Card balances`. Without `stored`, no page has them.
- [ ] W141 With the cards of example S10, the list page has the part once, as the last part of the source block: the heading, the paragraph word for word, and
      exactly the lines of S10 with their `data-card`, in that order. The other parts are those of example S1.
- [ ] W142 A known balance gives the words for its sign and the amount without `-`: above 0, 0 and below 0, 1 øre on each side of 0, and the largest and
      smallest safe integer (examples S10 and S11).
- [ ] W143 Each of the three reasons for `unknown` gives its text, and the line then has no `kr`, no day and no mark for old, also when `oldBefore` is
      far in the future.
- [ ] W144 A card balance is marked old exactly from the first day before `oldBefore`, with the `days` of the view (example S11).
- [ ] W145 A card that is off budget has text 3 at the end of its line: with a known balance, with an old one (after the mark) and with each
      reason for `unknown`. A card that is on budget never has it.
- [ ] W146 The compare page has the same part inside the closed `details` "Sources of the baseline": with an evaluation, with a planner error and after
      a refused write (422). With a baseline error, one with the part `card-balance` included, no page has it.
- [ ] W147 The note on the compare page has only its first sentence when a card balance is old, not known for each reason, or of a card off budget, each tried
      alone on view V. With example S2 and the same cards it has both sentences (example S12).
- [ ] W148 With `runPlannerWeb` and example S13: the line of the card is on the list page, with the nickname, `on_budget` and the balance from the config and the store, and the
      rows are those of S1. A balance that is stored during the run is in the next page load, without a restart. The change of the profile and that of
      `on_budget` in S13 give their lines. A stored balance that is not valid gives `Stored data is not valid (card balance of acc-002)`, and no part.
- [ ] W149 A nickname and an id with `<>&"'` are escaped on both pages. No nickname, id, day or amount of a card is in a log entry or on a stderr line, after the list page was seen to
      show them. `CardBalance` of `types.ts` and that of `src/planner-baseline` are mutually assignable. `index.ts` exports the same names as before, and still only `run.ts`
      imports `src/planner-baseline`.
- [ ] W150 Property tests (fast-check) check both invariants marked T175 in § Invariants, over lists of 0 to 6 cards of every kind.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, after a repair for round 1 of the spec gate; waits for the spec gate (round 2).
- **Repaired (S5 and S6):** in `src/planner-web/SPEC.md` the table of display forms, the rule on signs and "All amounts are `formatMoney`" have the exception for a card balance. The same search found two more places, also
  amended: "What is old", and the note, where "a balance" could be read as that of a card. All of them, and the invariant on money values, are named in the list "Existing rules and approved tests that change".
  Commit: `T175: hand-off spec`.
- **Done:** `src/planner-web/SPEC.md` § Card balances: types, texts, places, what the cards never change, and the helpers that change; W140 to W150, two invariants and the examples S10 to S13. The order in § Out of scope and the
  example of an exception from `stored` are corrected. `src/planner-web/CLAUDE.md`, `src/planner-baseline/SPEC.md` and `src/config/SPEC.md` have the lines that would otherwise be wrong. Commit: `T175: hand-off spec`.
- **Next step:** the spec gate. Then T176 builds the part.
- **Failing checks:** `pnpm format:check`: one error, "permission denied" on `.mcp.json`, a placeholder of the AI sandbox that is not in the repository; no other finding. `public:check`, `fixtures:check` and `secrets:scan` pass.
  Types, lint and tests were not run: only Markdown files changed.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/planner-baseline/SPEC.md`, `src/config/SPEC.md`, `docs/tasks/T175-planner-page-card-balances-spec.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Goal G9 names balances beside records and loan balances. The approved specs keep a card balance out of the plan and only show it, so showing it with its day is what is left of that part. [U]
- `src/planner-web/SPEC.md` § Out of scope lists the demo with synthetic stored data before the card balances. Neither needs the other, and "Done when" of G9 does not ask for the demo, so this task goes first and
  the spec phase corrects the order there. The demo stays a follow-up line. [U]
- Recommended: the existing `old_after_days` also marks an old card balance, so that no config option is needed. [U]
- Recommended: the name of a card is the `nickname` of its account, as for a loan. [U]
- Recommended: a failed read of a card balance stays an error of the whole baseline, as `src/planner-baseline/SPEC.md` § Reading and `src/planner-web/SPEC.md` § Errors and log say. [U]
- The risk is money: the page shows an amount and the sign decides who owes whom. [U]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- 11 criteria for one small part of the page, so no split. [U]
- The reason "the purchases count as spending already" does not hold for a card that is off budget: only records of accounts on budget are counted. [V] (read in `src/planner-baseline/SPEC.md` § Months that
  count and § Which item a record belongs to) So the paragraph speaks of cards on budget, and the line of a card off budget says that its purchases do not count. The view gets `onBudget` for this. [U]
- That the spending on a card off budget can be missing from the plan is written down as a known limit in `src/planner-baseline/SPEC.md`. Whether the page should warn more clearly, or the config refuse it, is not in this task. [U]
- The cards are the last part of the source block, a list with an element of its own, so the earlier parts and their tests stay as they are. [U]
- Words say who owes whom, and the amount has no `-`: a minus beside "owe" could be read both ways. The `-` is left out of the text, so no function of `core` for arithmetic is needed. [U]
- A card balance does not count for the second sentence of the note: that sentence is about the numbers that are calculated with. A bank that never gives a usable balance would otherwise keep it there for good. [U]
- `cards` in the view is required and not optional, so that `run.ts` cannot leave it out unnoticed. It costs two lines in a shared test helper. [U]
- The recommended choices above are taken: `old_after_days`, the `nickname`, and a failed read as an error of the whole baseline. [U]
- The SPEC-QUESTION of T174 is settled as recommended: the example of an exception from `stored` is a clock outside the years 1970 to 9999. No behaviour changes. [V] (T174 ran both cases)
- `src/config/SPEC.md` is amended in three places that describe `old_after_days`; no rule of the config changes. The same comment in `src/config/types.ts` is for the implement phase of T176. [U]
- The examples S10 to S13 were worked out by hand against the code and not run. The amounts and the day that is 45 days before 2026-05-10 were calculated in Node.js. [L]
- Round 2: the display rule stays (words and no `-`). The older rules in `src/planner-web/SPEC.md` that said otherwise got an exception for a card balance, and the note now says "a loan balance". No criterion, text or example changed. [U]
- No new fact, config option, ADR, dependency, route, secret, port or host is needed. [V] (each function and config field that the section names exists)
