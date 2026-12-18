# Plan: T046 Planner page: live updates in the new scenario layout

Spec: `src/planner-web/SPEC.md` § Scenario page, Live updates, with W92 to W103, the amended W49, W56, W82
and W91, and the examples T1 to T10. All changes are in `src/planner-web/`. No new dependency, and nothing
changes in `src/planner`, `src/core` or `index.ts`.

State before the work: in `src/planner-web`, 111 tests in 8 files fail and 1242 pass [V: run 2026-12-18].
When the task is done, none fail.

The main idea: the server makes the four live parts as `WireLive` data first. The page is drawn from that data
and `preview-edits` sends the same data, so no text, path or position has two rules.

`pnpm check:fast` stays red until step 6, since the tests for all steps are already there. After steps 1 to 5,
run `pnpm typecheck` and the tests the step names: `pnpm test <file> -t <name>`, without `--`.

## Steps (at most 7)

1. **Live parts as data, page unchanged**: `wire.ts`, `bars.ts`, `summary.ts`, `live.ts` (new), `compare.ts`.
   - `wire.ts`: add `WireLive`, `WireBar`, `WireLine` and `WireCell` as in the SPEC, and `live?: WireLive` in
     the `result` answer.
   - `bars.ts`: split the geometry from the drawing. One function gives the position texts (`axis`, `x`,
     `width`) of an amount on a scale, and `drawing` takes those texts. `budgetBarRows(evaluation)` gives
     `WireLive["bars"]` with the whole text (`Scenario: 4 000 kr`) and the whole `data-bar` path, and
     `budgetBars` draws from it. The lending bars use the same two functions. The scale stays the only
     `Math.round` on the server (W1).
   - `summary.ts`: a figure is data of the type `WireLive["figure"]`. The rule in `leftOrShort` does not
     change; export it as the second figure's data. All five figures use one drawing function.
   - `live.ts` (server): `editLines(evaluation)` gives `WireLine[]` (savings, then the categories; texts from
     `formatKroner`), and `budgetCells(evaluation)` gives `WireCell[]` in the SPEC's order (texts from
     `formatMoney` and `formatMoneyDifference`). It imports nothing from `compare.ts`, so there is no cycle.
   - `compare.ts`: the edits form takes "In the scenario" and the `placeholder` from `editLines`. The scenario
     and difference cells of savings, categories, "Not allocated" and "Shortfall" come from `budgetCells` by
     path; a path that is not there gives an empty cell. The other cells stay as they are.

   Done when the tests that passed before still pass, with `planner-web.bars*.test.ts`,
   `planner-web.layout*.test.ts` and `planner-web.pages.test.ts` first. Nothing on the page changes in this step.

2. **Fingerprint and markup**: `fingerprint.ts` (new), `compare.ts`, `bars.ts`, `summary.ts`, `pages.ts`,
   `html.ts` (one comment).
   - `baselineFingerprint(plan)`: SHA-256 in lower-case hex (`node:crypto`) of `JSON.stringify` of one written
     form. Write each type of `Plan` out by hand as an object with its fields in a fixed order, typed as a
     `Record` over the type's keys, so that a field added later is a type error. Lists keep their order.
     Write a `Rate` with `rateToPercentString`: it holds bigints, so `JSON.stringify` of the plan itself throws
     [V: `src/core/rate.ts`, read 2026-12-18]. Put each kind of `amount`, `card` and `term` in with its `kind` or
     `method`. Never log it.
   - `postForm` can also take the fingerprint, for `data-baseline` next to `data-preview`. The edits form gets
     both only with an evaluation. The change form passes none, so its markup stays the same.
   - `data-live="figure"` on the second figure's `div`, `<div data-live="bars">` around the rows only (not the
     `h2` or the note), and `data-live-amount="<name>"` on each "In the scenario" cell.
   - One helper for a mark. It stands last in the three `h2` and in the `summary` of "Budget a month", with no
     white space or text after it. The table's `aria-label` keeps the plain name.
   - The message `<p data-live="message" role="status">` after the form, inside its section. The bar is the
     last element of the body, after the link "All scenarios".
   - The new text above the form (SPEC § Layout). `previewPanel` goes from `compare.ts` and stays for the change
     form. `comparePage` passes `script` only when the planner gave an evaluation.

   Done when W92, W93 and W96 in `planner-web.live.test.ts` pass, with `planner-web.preview-pages.test.ts`,
   `planner-web.layout.test.ts`, `planner-web.bars.test.ts` and `planner-web.suggestions.test.ts`.

3. **`live` in the answer**: `live.ts`, `preview.ts`.
   - `sameEdits(stored, typed)`: the same `savings` (missing is not 0) and the same set of locked categories,
     each with exactly the same øre. No categories and an empty list are the same. The order does not matter.
   - `wireLive(plan, evaluation, saved)` puts together the fingerprint, `saved`, the second figure, the bars,
     the lines and the cells.
   - Only `previewEdits` adds `live`, and only to a `result`. Compare the stored scenario's edits with the edits
     after `readBack`. `resultResponse` in `preview-wire.ts` does not change, and the order of the checks,
     statuses and other fields stay as they are.

   Done when all of `planner-web.live.test.ts` passes, and `planner-web.preview-routes.test.ts` and
   `planner-web.preview-properties.test.ts` still pass.

4. **Stylesheet**: `style.ts`.
   - `.live-bar`: `position: sticky`, `bottom: 0`, `background: var(--background)`,
     `border-top: 1px solid var(--line)` and a small padding. `html`: one `scroll-padding-bottom` in `rem`,
     larger than the bar with two lines of text.
   - `.live-mark`: `font-size: 1rem`, `font-weight: normal` and a small left margin.
   - No `display` for either: it would win over the browser's rule for `hidden`. No new colour, and no pseudo-class.

   Done when `planner-web.stylesheet.test.ts` passes.

5. **Shared client code**: `client/request.ts` (new), `client/index.ts`, `client/dom.ts`, `client/types.ts`.
   - Move unchanged from `index.ts` to `request.ts`: the options, `ownPath`, `readAnswer`, `controls`,
     `PREVIEW_DELAY_MS`, and the making of the `POST` for a form. `index.ts` exports `PREVIEW_DELAY_MS`
     again. So `index.ts` and the new `live.ts` do not import each other.
   - `dom.ts`: allow `aria-hidden`, `placeholder`, `data-bar`, `data-summary` and `data-edited`, and the tag `h3`.
   - `types.ts`: `ElementLike` gets `children`. The fake DOM already has it. Find the live parts from
     `doc.querySelector("main")`, so that `DocumentLike` needs nothing new.
   - Run `pnpm build:client`. Never edit `client-files.ts` by hand.

   Done when `planner-web.client.test.ts`, `planner-web.client-properties.test.ts`,
   `planner-web.client-files.test.ts` and `planner-web.exports.test.ts` pass, as before the step.

6. **Live updates in the client**: `client/live.ts` (new), `client/index.ts`, `client-files.ts` (generated).
   - `startPlannerClient` calls `startLive(env)` when there is no `#preview`. It stops unless there is a
     `form[data-preview][data-baseline]` with a path of its own and all the markup of step 2.
   - **Own content.** At the start, keep the child elements of the figure and of the bars, each placeholder
     (or none), each amount text, and the text and `edited` of each `data-value` element. Find elements by
     comparing attribute values, never with an id inside a selector.
   - **Which answer counts.** One counter goes up at each change and at each request. An answer is shown only if
     the counter is still the one of its request. A change is an event after which `env.formBody(form)` is
     another text than after the event before it, or than at the start.
   - **Order of the checks** for a `result`: the shape of `live`; another `baseline`; a line or cell that the
     page does not have; `saved`; else unsaved. Baseline before elements, so that a new category in the baseline
     file gives the message about the baseline. `asPreviewResponse` does not change: check the shape in `live.ts`,
     every field, also `side`.
   - **Showing.** Each answer first puts the own content back, and an unsaved one then puts `live` in. Check
     everything before the first change to the page, so that there is never a part of an answer. If drawing still
     throws, put the own content back and show "Live results are not available now.".
   - **Drawing.** Build the bars and the figure again with `createElement`, `createElementNS` and `textContent`.
     For text next to an element, set `textContent` first and then `append`. The `svg` has the same parts,
     classes and vertical positions as the server's `drawing`.
   - **Table cells.** Only change the text and `data-edited` of the `data-value` element, and add or remove the
     `.note` after it when `edited` changes. The client's note is `" edited"`, with the space inside, since it
     cannot add a text node of its own. White space does not count in the comparison (SPEC § Live updates).
   - **States.** One function sets marks, bar and message for a state. A hidden mark or bar has an empty text,
     so "updating" after "saved" does not show an old figure. The message "Same as the saved amounts." comes
     only if another state was shown before. "Updating…" changes only the marks and shows the bar.
   - **Field errors.** After each input named in the answer, touched or not, with `fieldMessage` of
     `render.ts`. The next shown answer removes them, not the next change. Use the conflict and session texts
     of `render.ts`.
   - Never set an input's value, move an input or touch a `details`.
   - Run `pnpm build:client` last, after the formatter.

   Done when every test in `src/planner-web` passes, and then `pnpm check:fast`.

7. **Full check**: no new files.
   - Run `pnpm check`. If it stops at `format:check` with only a "Permission denied" for a sandbox placeholder
     such as `.mcp.json`, run the commands after it in the `check` script one by one and report each result.
   - Look at the diff from the start of this phase: only the files below and the hand-off files have changed.
     The tests and their helpers are untouched.

   Done when every part of `pnpm check` passes, apart from that one message.

## Files to touch
- `src/planner-web/wire.ts`: the types of `live`.
- `src/planner-web/live.ts` (new): lines, cells, `sameEdits` and `wireLive`.
- `src/planner-web/fingerprint.ts` (new): the fingerprint of the baseline plan.
- `src/planner-web/bars.ts`, `src/planner-web/summary.ts`: data first, then the drawing; marks and `data-live`.
- `src/planner-web/compare.ts`: live parts from the data, the markup, no panel, script only with an evaluation.
- `src/planner-web/pages.ts`: `data-baseline` in `postForm`.
- `src/planner-web/html.ts`: the comment about which pages have the script.
- `src/planner-web/preview.ts`: `live` in the `preview-edits` result.
- `src/planner-web/style.ts`: the bar, the marks and `html`.
- `src/planner-web/client/request.ts` (new): the request code that both parts of the client use.
- `src/planner-web/client/live.ts` (new): the live updates.
- `src/planner-web/client/index.ts`, `client/dom.ts`, `client/types.ts`: the start, attributes, one member.
- `src/planner-web/client-files.ts`: generated by `pnpm build:client`.

## Acceptance criteria
Test files are in `src/planner-web/`.
- [ ] W92 The markup, only with an evaluation, and no `#preview`: met by step 2, checked by
      `planner-web.live.test.ts`.
- [ ] W93 The fingerprint: met by step 2, checked by `planner-web.live.test.ts`.
- [ ] W94 `live` is what the page shows after saving: met by steps 1 and 3, checked by
      `planner-web.live.test.ts` and `planner-web.live-properties.test.ts`.
- [ ] W95 `live.saved`: met by step 3, checked by `planner-web.live.test.ts` and
      `planner-web.live-properties.test.ts`.
- [ ] W96 Nothing else on the page changes with an edit: met by step 2, checked by `planner-web.live.test.ts`
      and `planner-web.live-properties.test.ts`.
- [ ] W97 One POST at the start, and nothing shown before the answer or after `saved`: met by step 6, checked by
      `planner-web.live-client.test.ts`.
- [ ] W98 "Updating…", the delay, events without a change, late answers: met by step 6, checked by
      `planner-web.live-client.test.ts` and `planner-web.live-properties.test.ts`.
- [ ] W99 The live parts after an unsaved answer: met by steps 1, 3 and 6, checked by
      `planner-web.live-client.test.ts` and `planner-web.live-properties.test.ts`.
- [ ] W100 The server's own results come back, with the reason and field errors: met by step 6, checked by
      `planner-web.live-client.test.ts` and `planner-web.live-properties.test.ts`.
- [ ] W101 Inputs, `details` and the rest untouched, only allowed texts and attributes: met by steps 5 and 6,
      checked by `planner-web.live-client.test.ts`.
- [ ] W102 The stylesheet: met by step 4, checked by `planner-web.stylesheet.test.ts`.
- [ ] W103 The change form as before, plain posts work, no writes: met by steps 2, 5 and 6, checked by
      `planner-web.live-client.test.ts`, `planner-web.preview-pages.test.ts`, `planner-web.client.test.ts` and
      `planner-web.writes.test.ts`.
- [ ] Amended W49, W56, W82 and W91, and the text above the edits form: met by steps 2 and 6, checked by
      `planner-web.preview-pages.test.ts`, `planner-web.live-client.test.ts`, `planner-web.layout.test.ts`,
      `planner-web.bars.test.ts` and `planner-web.suggestions.test.ts`.

## Risks
- The W48 test reads the client files as raw text, comments included. It refuses `eval` and `location` also
  inside other words, so `evaluation` and `allocation` cannot be used in `client/` [V:
  `planner-web.client-files.test.ts`, read 2026-12-18]. "Not allocated" is fine, and comes from the server.
- Step 1 changes the code behind money texts that are already right. The existing tests must pass after it,
  before any markup changes.
- The client has its own copy of the vertical positions and classes of a bar, since `WireBar` does not have
  them. W99 compares the drawn bars with the server's, so a difference fails the tests.
- An answer with fewer lines than the page has would leave own and new results side by side. The server never
  sends one for the same baseline. The client treats it as not valid, so the parts are never mixed. No test
  covers this, so the review should look at it.
- Whether the bar covers a field, whether the page jumps when a row comes or goes, and text that the browser
  puts back after a reload cannot be tested here [U]. The manual check for T046 in the SPEC is for the owner.
- The three SPEC-QUESTION lines in the task file belong to the tests gate. This plan follows the tests as they
  are.
- `pnpm format:check` can fail inside the sandbox on a placeholder that is not in the repository. Do not delete,
  ignore or commit it; report it.

## Open questions
None

## Check commands
- `pnpm typecheck` and the step's tests after steps 1 to 5; `pnpm check:fast` after step 6; `pnpm check`
  before `/end-session`
