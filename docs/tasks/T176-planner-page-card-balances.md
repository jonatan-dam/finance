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
From `src/planner-web/SPEC.md` § Acceptance criteria, Card balances. View V and the examples S10 to S13 are in § Synthetic examples there; "the part" is `data-baseline-cards`.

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
      show them. `CardBalance` of `types.ts` and that of `src/planner-baseline` are mutually assignable, and `cards` is a required field of `StoredBaselineView`. `index.ts` exports
      the same names as before, and still only `run.ts` imports `src/planner-baseline`.
- [ ] W150 Property tests (fast-check) check both invariants marked T175 in § Invariants, over lists of 0 to 6 cards of every kind.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done: all 4 steps of `docs/tasks/T176-plan.md` are built, with no deviation.
- Proof of the tests phase: 59 tests in 4 files pass with the throwaway implementation. Shown to fail: 57 on the stubs, 2 on 18 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Done:** the code. Commits: `T176: show the card balances in the source block` and `T176: name the card balance in the comment of old_after_days`. Before it, the plan (`T176: hand-off plan`), and in the tests phase: the types `CardBalance` and `ShownCard`, and `cards?:` in the stub; the two changes to `tests/helpers/planner-web-stored.ts` that § Card balances names; the tests below. Commit: `T176: hand-off tests`.
  - `planner-web.cards.test.ts`: W140 to W145, with the examples S10 and S11 on the list page.
  - `planner-web.cards-compare.test.ts`: W146, W147 (example S12), and the escaping in W149.
  - `planner-web.cards-startup.test.ts`: W148 (example S13) and stderr in W149, with a synthetic store.
  - `planner-web.cards-properties.test.ts`: W150, and the types and the log in W149.
  - Already covered by approved tests: the exports of `index.ts` (`planner-web.exports.test.ts`), and that only `run.ts` imports `src/planner-baseline` (`planner-web.stored-properties.test.ts`); both W149.
- **Next step:** the review of the branch. After the merge, the next spec phase of this module brings the lines up to date that still say that this task is to be built: `src/planner-web/SPEC.md` § Card balances (first line, and the paragraph on
  `cards?:`), `src/planner-web/CLAUDE.md` (card balances) and `src/planner-baseline/SPEC.md` § Out of scope.
- **Failing checks:** in the AI sandbox `pnpm check` as one command cannot pass, so its parts were run one by one. All 59 card tests pass. `pnpm test`: 9 tests fail, all B11 and B14 of `src/actual-sync`, known to fail in the sandbox only.
  `pnpm format:check`: one error, on a placeholder that the sandbox puts in the root folder and git does not have; `biome ci` on `src`, `tests`, `docs`, `data`, `config`, `fixtures`, `scripts` and `package.json` passes.
  Types, lint, tools tests, golden, fixtures, secrets and public check pass.
- **Files changed:** in the implement phase `src/planner-web/types.ts`, `src/planner-web/run.ts`, `src/planner-web/sources.ts`, `src/config/types.ts`, this file and `docs/STATUS.md`; before it `docs/tasks/T176-plan.md`, `src/planner-web/types.ts`, `src/planner-web/planner-web.cards.test.ts`, `src/planner-web/planner-web.cards-compare.test.ts`, `src/planner-web/planner-web.cards-startup.test.ts`,
  `src/planner-web/planner-web.cards-properties.test.ts`, `tests/helpers/planner-web-cards.ts`, `tests/helpers/planner-web-stored.ts`, `docs/tasks/T176-planner-page-card-balances.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The spec phase takes the criteria from the part of T175 and writes no new rules, unless that part has a gap. [U]
- The page only formats: the amount, its sign and its day come from `readBaselineData`. [V] (`src/planner-web/CLAUDE.md`; `src/planner-baseline/SPEC.md` § Reading and debts)
- Approved tests change only where the part of T175 names them. [U]
- The risk is money: the page shows an amount and the sign decides who owes whom. [U]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The part of T175 has one gap, about the order of the work and not about what the page shows. `cards` is a required field, but the tests phase may change `types.ts` and not `run.ts`, and `pnpm typecheck` must pass at the
  tests gate. So the field is optional in the interface stub, the implement phase makes it required, and W149 now also checks that it is. T038 did the same. [V] (read in `.claude/roles.json`, `scripts/task.mjs`, `run.ts` and
  the task file of T038) The choice itself is [U].
- The test that `cards` is required must fail when it runs and not in `pnpm typecheck`, as DX12 does in `src/config/config.dated-plan-types.test.ts`. [U]
- Nothing else in the part changes: W140 to W148 and W150, the texts, the invariants and the examples S10 to S13 are those of T175. 11 criteria, so no split. [U]
- The part was compared with the code of T173 and T174: the shape of `CardBalance`, the store calls, the headings, the rule for "old", the test helpers that it names, and the bank profile that S13 changes. All fit. [V] (read on 2026-12-30)
- S13 is still not run: this role may not write a script. It was followed by reading the code of the config, `src/reconcile` and `src/planner-baseline`. The tests phase runs it. [L]
- The tests phase has run S13, and its lines hold as they are written. [V] (`pnpm test:prove`, 2026-12-30)
- No new fact, config option, ADR, dependency, route, secret, port or host is needed. [V] (the part uses only what exists)

Decided in the plan phase, in an unattended run; the choice is the recommended option:
- Lines in two SPECs and one `CLAUDE.md` still say that this task is to be built. The implement phase may not write them, so the next spec phase of this module changes them (plan, § Open questions). [U]

## Before first use
- With synthetic data only, look at the card balances on the list page and the compare page in a browser, also in a narrow window.
- With the user's own data, outside this repository, check that the balance of each card, its sign and its day are shown right (`src/planner-baseline/SPEC.md` § Open questions of the second part). Never by an AI
  session.
