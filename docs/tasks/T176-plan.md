# Plan: T176 Planner page: show the card balances next to the baseline

Source: `src/planner-web/SPEC.md` § Card balances (W140 to W150, S10 to S13, two invariants marked T175) and its four approved test files, which are frozen. `readBaselineData` gives `cards` already, so the code only
passes them on (`run.ts`) and shows them (`sources.ts`). Both pages call `sourceBlock`, so neither page file changes.

## Steps (at most 7)
1. The data: `src/planner-web/types.ts` and `src/planner-web/run.ts`. Done when `pnpm typecheck` passes and the test on types in `planner-web.cards-properties.test.ts` passes.
   - `types.ts`: `cards?:` becomes `cards:`. The comment above it keeps its first line and loses the one about the interface stub. Nothing else in the file changes.
   - `run.ts`, in `storedSource`: make `cards` from `data.value.cards`, the same entries in the same order, each with `label` (the `nickname`) and `onBudget` (the `on_budget`) of the account with that id in `config.accounts`.
     Add `cards` to the object in the last `ok(...)`.
   - An id that is not in the config is a fault: throw an `Error` with a fixed message and no id, as `absentLabel` does.
   - `cards` goes to neither `baselineDebts` nor `buildBaseline`. No new read of the store.
2. The part: `src/planner-web/sources.ts`. Done when all four `planner-web.cards*.test.ts` files pass, and all `planner-web.stored-*.test.ts` files still pass.
   - The three reasons are a `Record` over the union of reasons, like `ABSENT`, so that a missing reason is a type error.
   - One function gives the line of a card, in the order of the table in the SPEC: `<label>: `, text 1, the mark for old, text 3. Handle `unknown` first: it has no amount, no day and no mark, and only text 3 can follow.
   - The amount is `formatMoney(owed).replace("-", "")`, work on the text as in `formatKroner`. The words come from `isNegative(owed)` and `owed === ZERO` of core. No `abs` or `negate`: the import test refuses them.
   - Old is `isOldDay(day, age)`, which is there already, with `age.days` in the text. Do not write the rule a second time.
   - The part is `<div data-baseline-cards>` with exactly three elements: `h3`, `p` and `ul`, and one `<li data-card="…">` per card. It is `NOTHING` when `cards` is empty. `listed` does not fit, since its entries have no attribute.
   - Put it last in `sourceBlock`, after the paragraph about doubt and before `</div>`, with no white space added when there is no card.
   - All text goes through `html`, so the nickname and the id are escaped. `needsALook` does not change: the note is not about cards.
3. The comment of `old_after_days` in `src/config/types.ts`. Done when it is word for word that of `src/config/SPEC.md` (`A loan balance, a card balance on the planner page, or the newest month used, more days old than this …`).
   - Only this comment. No type, schema or default changes.
4. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - Read the texts in `sources.ts` once next to the table and the paragraph of § Card balances.
   - `git diff --stat main...HEAD` names no file of `src/planner-baseline`, and not `compare.ts`, `pages.ts`, `wire.ts`, `client/`, `client-files.ts`, `demo.ts`, `config/example.json` or `package.json`.

## Files to touch
- `src/planner-web/types.ts`: `cards` is required; its comment.
- `src/planner-web/run.ts`: `cards` in the view, with the nickname and `on_budget` from the config.
- `src/planner-web/sources.ts`: the part with the card balances.
- `src/config/types.ts`: one comment.
- `docs/tasks/T176-planner-page-card-balances.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] W140 No part, card or heading with an empty `cards` or without `stored`: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W141 The part of S10 on the list page, last in the block, with the other parts as before: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W142 The words for the sign, and the amount without `-`: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W143 The text of each reason, without an amount, a day or a mark for old: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W144 Old from the first day before `oldBefore`: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W145 Text 3 for a card off budget, and never for one on budget: met by step 2, checked by `planner-web.cards.test.ts`.
- [ ] W146 The same part on the compare page, and none with a baseline error: met by step 2, checked by `planner-web.cards-compare.test.ts`.
- [ ] W147 The note does not change because of a card: met by step 2 (`needsALook` stays as it is), checked by `planner-web.cards-compare.test.ts`.
- [ ] W148 Example S13 through `runPlannerWeb`: met by steps 1 and 2, checked by `planner-web.cards-startup.test.ts`.
- [ ] W149 Escaping, log, stderr, types, exports and imports: met by steps 1 and 2, checked by `planner-web.cards-compare.test.ts` (escaping), `planner-web.cards-properties.test.ts` (types and log), `planner-web.cards-startup.test.ts`
      (stderr), `planner-web.exports.test.ts` (exports) and `planner-web.stored-properties.test.ts` (only `run.ts` imports `src/planner-baseline`).
- [ ] W150 Both invariants marked T175: met by step 2, checked by `planner-web.cards-properties.test.ts`.

## Risks
- Money: a wrong word for the sign says that the wrong side owes. The sign of `owed` is settled in `src/planner-baseline` (above 0: the user of the app owes) [V]; step 2 only chooses words, and W142 and S13 check both directions.
- Whether a real bank gives the balance of a card with the sign that the profile says is [U]. It is under "Before first use" in the task file, never checked by an AI session, and the balance is never in the plan.
- `pnpm typecheck` fails between the two changes of step 1. Make both before running it. The test helpers give `cards` already [V].
- An approved test refuses numeric literals that equal a value in `data/` [V]. The code needs none: use `ZERO`, not a number.
- `1 days` is right for `old_after_days` 1: the SPEC has one text, and an approved test expects it [V].
- State before the code, run in the plan phase on 2026-12-30: `pnpm typecheck` passes; 57 of the 59 card tests fail, as they must. In the whole suite only 9 other tests fail, all B11 and B14 of `src/actual-sync`, which are known to fail in the
  AI sandbox only [V]. Report them as such.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14. Run the other parts by themselves.
- `docs/STATUS.md` has 60 lines, the most it may have [V]. Change lines, do not add any.

## Open questions
- Four places still say that T176 is to be built or describe the optional stub: `src/planner-web/SPEC.md` § Card balances (its first line, and the paragraph on `cards?:`), `src/planner-web/CLAUDE.md` (the line on card balances) and
  `src/planner-baseline/SPEC.md` § Out of scope. They are out of date once this task is merged, and neither the implement phase nor this one may write those files. No code or test depends on them. Recommended: build as planned, name
  them in Progress at the end of the implement phase, and let the next spec phase of this module (the demo with synthetic stored data) change them.

## Check commands
- `pnpm test <path>` takes a path or the start of one, for example `pnpm test src/planner-web/planner-web.cards` (about 1 s). Leave out the `--`: with it, all 608 test files run [V] (tried on 2026-12-30).
- After steps 1 and 2: `pnpm typecheck`, and `pnpm test src/planner-web/planner-web.cards src/planner-web/planner-web.stored src/planner-web/planner-web.exports`. `pnpm check:fast` can pass only after step 2.
- Before `/end-session`: every part of `pnpm check`. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check` do not depend on each other and can run at the same time; then
  `pnpm test`, `pnpm test:tools` and `pnpm test:golden`, one after the other.
