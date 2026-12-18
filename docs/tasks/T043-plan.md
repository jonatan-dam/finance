# Plan: T043 Planner page: new scenario layout, whole kroner and signed differences

Spec: `src/planner-web/SPEC.md` § Scenario page (T043), § Pages and § Wire format; `src/planner/SPEC.md`
P37 and P38. Five source files change, with no new file and no new dependency.

State before the work: `pnpm test -- src/planner src/planner-web` has 74 failing tests in 9 files, all from
the T043 stubs [V: run 2026-12-18]. When the task is done, none fail.

`pnpm check:fast` stays red until step 4, since the tests for all steps are already there. After steps 1 to 3,
run `pnpm typecheck` and the test files that the step names.

## Steps (at most 7)

1. **Planner: two more differences**: `src/planner/types.ts`, `src/planner/evaluate.ts`.
   - `Difference`: make `available` and `unallocated` required and drop "Optional in the stub only" from
     their comments.
   - `differenceOf`: add `available` and `unallocated` with the existing `change` helper, from
     `e.budget.available` and `e.budget.unallocated`, in the SPEC's field order. Change nothing else.

   Done when `pnpm test -- src/planner/` passes (P8, P37, P38, E2, E33, E34).

2. **The three formatters**: `src/planner-web/format.ts`, `src/planner-web/index.ts`.
   - `formatKroner(m)`: take `toDecimalString(m)`, drop the sign and the `.`, and read the digits as a
     `bigint` of øre. Krone is `(øre + 50n) / 100n`. Group the digits with U+00A0 and append U+00A0 `kr`.
     Put `-` in front only when `isNegative(m)` and the krone amount is not `0n`.
   - Grouping: let `GROUP_BREAK` also accept the end of the string, `(?:\.|$)`, and use it for both forms.
     `formatAmount` stays the same, because its text always ends in two decimals.
   - `formatMoneyDifference(m)`: `No change` when `m === ZERO`, else `formatMoney(m)` with `+` in front
     unless `isNegative(m)`.
   - `formatKronerDifference(m)`: `No change` when `m === ZERO`. `Under 1` U+00A0 `kr` when `formatKroner(m)`
     equals `formatKroner(ZERO)`. Else `formatKroner(m)` with `+` as above. A small private helper for the
     sign serves both.
   - From core, only `isNegative` and `ZERO` are new in this file, and both are on W1's list. Do not import
     `roundTo`, `isZero`, `isPositive`, `sign` or `abs`.
   - Write U+00A0 through the existing `NBSP` constant, not as a raw character in a text.
   - `index.ts`: delete the stubs, the `Money` import and the stub sentence in the header. Add the three
     names to the re-export from `./format.js`.

   Done when `planner-web.formatting.test.ts` and `planner-web.exports.test.ts` pass (W1, W20, W63 to W65).

3. **Compare page**: `src/planner-web/compare.ts`.
   - Add `differenceCell(path, amount)` beside `cell`: an empty cell for undefined, else the same `td` and
     `data-value` markup with `formatMoneyDifference(amount)`. Use it for every `difference.*` path: totals,
     budget rows, savings and categories. `cell` keeps `formatMoney` for the two sides.
   - `budgetRow`: all three fields now have a difference, so the `shortfall` condition goes away.
   - Add `kronerText(amount: Money | null)`: `-` for null, else `formatKroner`. Export it for step 4.
   - Edits form: "In the scenario" and "Past average" use `kronerText`. The input keeps `formatAmount`.
   - Deduction: `formatKroner(estimate.yearly)`.
   - Leave `itemRows`, `lendingSection`, the past-average rows and `describe.ts` as they are (W67, W69).

   Done when `planner-web.pages.test.ts`, `planner-web.properties.test.ts` and
   `planner-web.examples.test.ts` pass, and in `planner-web.scenario-page.test.ts` everything except the
   W71 test of the server's own answer.

4. **Preview**: `src/planner-web/preview-wire.ts`, the comment in `src/planner-web/wire.ts`, and the `export`
   of `amountText` in `compare.ts`.
   - Amounts of both sides, limits, actuals and the deduction: `{ ore: value, text: kronerText(value) }`.
   - A row's difference: `{ ore: value, text: formatKronerDifference(value) }`, with `ore` exact. Make the
     type of `Cells.difference` `Money | undefined`, since a difference is never null in the planner.
   - The `budget` rows pass `difference[field]` for all three fields.
   - Update the header comment, which says that the texts are the compare page's, and the comment on
     `WireAmount.text`, as in the SPEC's § Wire format. Types do not change.
   - `amountText` is then used only in `compare.ts`: drop its `export`.
   - Nothing in `client/` changes, so `client-files.ts` must not change either (W71).

   Done when `pnpm test -- src/planner-web` passes, with W53, W70, W71, Z3, Z4, Z17 and Z18.

5. **Full check**: no new files.
   - Run `pnpm check`. Look at `git diff` from the start of this phase: only the files below have changed.
   - Search `src` for "not implemented" and "stub" to see that no T043 stub text is left.

   Done when `pnpm check` passes.

## Files to touch
- `src/planner/types.ts`: `available` and `unallocated` required in `Difference`.
- `src/planner/evaluate.ts`: the two fields in `differenceOf`.
- `src/planner-web/format.ts`: the three formatters.
- `src/planner-web/index.ts`: re-exports instead of stubs.
- `src/planner-web/compare.ts`: signed differences, two new cells, whole kroner in the edits overview and
  the deduction.
- `src/planner-web/preview-wire.ts`: whole-krone texts, signed differences, two new differences.
- `src/planner-web/wire.ts`: one comment.

## Acceptance criteria
- [ ] P37 `difference.available` and `difference.unallocated`, and no other new field: met by step 1, checked
      by `planner.evaluation.test.ts` and `planner.examples.test.ts` (E33, E34).
- [ ] P38 The two difference identities: met by step 1, checked by the property in
      `planner.evaluation.test.ts`.
- [ ] W63 The three exports and the formatting table, with W1's core names unchanged: met by step 2, checked
      by `planner-web.formatting.test.ts` and `planner-web.exports.test.ts`.
- [ ] W64 `formatKroner` against core's `roundTo`, and the edges of the safe range: met by step 2, checked
      by `planner-web.formatting.test.ts`.
- [ ] W65 `No change`, `Under 1 kr` and the signs: met by step 2, checked by
      `planner-web.formatting.test.ts`.
- [ ] W66 Øre on both sides and signed differences on the compare page: met by step 3, checked by
      `planner-web.scenario-page.test.ts`, `planner-web.pages.test.ts` and
      `planner-web.examples.test.ts` (X9, X31, X32).
- [ ] W67 Differences for "Available" and "Not allocated", other cells still empty: met by steps 1 and 3,
      checked by `planner-web.scenario-page.test.ts`.
- [ ] W68 Edits form in whole kroner, inputs with øre, posting changes nothing: met by step 3, checked by
      `planner-web.scenario-page.test.ts`.
- [ ] W69 Change descriptions keep øre: met by leaving `describe.ts` alone (step 3), checked by
      `planner-web.scenario-page.test.ts`.
- [ ] W70 Exact `ore` and whole-krone `text` in a `result`: met by step 4, checked by
      `planner-web.preview-routes.test.ts` and `planner-web.preview-properties.test.ts`.
- [ ] W71 The panel and charts show the texts unchanged and draw from `ore`: met by step 4 with no change in
      `client/`, checked by `planner-web.scenario-page.test.ts` and `planner-web.client-files.test.ts`.

## Risks
- A rounded amount gets into an input or a stored value: `formatAmount` stays the only source of an input's
  text, and the W68 property posts the filled-in form back.
- The new differences can leave the safe range in a scenario that could be calculated before, when income,
  fixed costs and debt costs all change by extreme amounts. `subtract` then throws `RangeError`, and the page
  shows "Amounts are too large to calculate", as the SPEC says for results outside the range [V:
  `src/planner-web/SPEC.md` § Pages, "Amounts too large"]. It needs amounts near 90 000 billion kroner, so
  accept it.
- The change to `GROUP_BREAK` touches `formatMoney` and the input texts: W20's table and the round-trip
  property cover both.
- A row in whole kroner can look 1 kr off. This is intended [V: decision, owner, 2026-12-18] and must not
  be "fixed" by subtracting rounded amounts.
- How the new texts look in a browser is not tested [U]; the manual check is already in `docs/STATUS.md`.

## Open questions
- `src/planner-web/SPEC.md` W53 contradicts W18 and the table in § Scenario page about the interest
  deduction. W53 says that `formatMoney(ore)` equals the compare page's text for every `ore` in a result, but
  the page shows the deduction with `formatKroner`. The approved tests and this plan follow W18 and the
  table. Recommendation: approve the plan as it is, and add "except the deduction, which is
  `formatKroner(ore)`" to W53 in the next spec change of this module. The code is the same either way.

## Check commands
- `pnpm typecheck` and the step's test files after steps 1 to 3; `pnpm check:fast` after step 4;
  `pnpm check` before `/end-session`
