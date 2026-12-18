# Plan: T044 Planner page: summary band, editable budget and collapsible tables

Spec: `src/planner-web/SPEC.md` § Scenario page, Layout, with W72 to W82 and V1 to V11. Two source files
change and one is new. No new dependency, and nothing changes in `src/planner` or `client/`.

State before the work: 79 tests fail, all in the five new test files (layout 48, stylesheet 11,
suggestions 11, examples 6, properties 3), and the other 6338 pass [V: run 2026-12-18]. When the task is done,
none fail.

`pnpm check:fast` stays red until step 4, since the tests for all steps are already there. After steps 1 to
3, run `pnpm typecheck` and the tests the step names. Run one file with `pnpm test <file>`: with `--` before
the file name, vitest runs the whole suite [V: run 2026-12-18].

## Steps (at most 7)

1. **Stylesheet**: `src/planner-web/style.ts`.
   - `:root` gets the eight colour properties next to `color-scheme: light dark`. A second `:root` under
     `@media (prefers-color-scheme: dark)` defines the eight again, without `color-scheme`.
   - Values to use, with the contrast against `--background` in brackets [V: calculated 2026-12-18]:

     | Property | Light | Dark |
     |---|---|---|
     | `--background` | `#ffffff` | `#161616` |
     | `--text` | `#1c1c1c` (17.0) | `#ececec` (15.3) |
     | `--muted` | `#666666` (5.7) | `#a6a6a6` (7.4) |
     | `--line` | `#bdbdbd` | `#555555` |
     | `--error` | `#b3261e` (6.5) | `#ff8a80` (7.9) |
     | `--baseline` | `#8a8a8a` (3.4) | `#7d7d7d` (4.4) |
     | `--scenario` | `#3d74dc` (4.4) | `#4f83e6` (4.9) |
     | `--limit` | `#1c1c1c` (17.0) | `#ffffff` (18.1) |

   - `--limit` is close to the text colour on purpose: the limit line is drawn over the bars, and a red line
     has a contrast of only about 1.1 to the blue bar. These values give at least 3.6 against both bars.
   - Replace every literal colour: borders and `.axis` use `--line`, `.errors` and `.field-error` use
     `--error`, the bars and `.limit` use their own properties. `svg text` keeps `currentColor`.
   - `body` and `input` each set the background to `var(--background)` and the colour to `var(--text)`, in
     one rule only. `input::placeholder` gets `color: var(--muted)` and `opacity: 1`, since some browsers
     make placeholders paler [L].
   - Narrow screens: `.table-scroll` and `[data-preview-body]` get `overflow-x: auto`. `body` gets
     `overflow-wrap: break-word`, so that a long name without spaces does not widen the page. Do not use
     `anywhere`: it would break up the words in table cells instead of letting the table scroll.
   - The band's figures stand in a grid with `repeat(auto-fit, minmax(min(100%, 11rem), 1fr))` and a gap. No
     `width` or `min-width` in `px`. Also `summary { cursor: pointer; }`.
   - Only plain rules and one level of `@media`: the test's reader refuses anything else.

   Done when `pnpm test src/planner-web/planner-web.stylesheet.test.ts` passes (W80, W81).

2. **Order of the parts, collapsible sections and scrolling tables**: `src/planner-web/compare.ts`.
   - Add a small helper that puts a table in its own `<div class="table-scroll">`. Use it for the edits
     form's table, the three full tables and each lending table. "Save amounts" stays outside the box.
   - `compareTable` gets two forms: with a `caption` for the lending tables ("Result of the check", as
     today), and with `aria-label` and no `caption` for the full tables.
   - A helper makes `<details><summary>…</summary>…</details>`, with the `summary` as the first child and
     never with `open`. The three full tables use it, under the heading "Full tables" in place of "Results".
   - `lendingSection` becomes a `details` in place of the `section` and its `h3`. Its `summary` is `<rule>.` or
     `<rule>: <subject>.`, then ` Baseline: <status>.` and ` Scenario: <status>.`, each only when that side
     has the check. The rows inside do not change.
   - `results` is split, so that `comparePage` puts the parts in the order of § Layout: disclaimer, messages
     of a refused write, band or error, "Changes", edits form with the preview panel, full tables, lending
     checks, deduction, name forms, link to all scenarios. Without an evaluation, the error stands in the
     band's place and the last three result parts are left out.
   - Evaluate the scenario once, as today. Every `data-value` element and its text stay as they are.

   Done when the W78, W79 and W80 tests in `planner-web.layout.test.ts` pass, and
   `planner-web.pages.test.ts` and `planner-web.scenario-page.test.ts` still pass.

3. **Summary band**: new file `src/planner-web/summary.ts`, used in `src/planner-web/compare.ts`.
   - `summaryBand(evaluation)` gives `<section class="summary">` with `h2` "Summary", the note from the SPEC
     and a grid `div` with five figures. Each figure is one `div`: an `h3`, the amount in an element with
     `data-summary`, and the caption next to the difference in another such element. No other text, no
     colon after the caption, and no class or attribute that depends on an amount.
   - A private helper builds a figure from the heading, two paths, two amounts and the caption. Amounts use
     `formatKroner` and differences `formatKronerDifference`, always from the planner's own field.
   - The second figure, with `short`, `left`, `wasShort` and `wasLeft` for a `shortfall` or `unallocated`
     that is not `ZERO` in the scenario and the baseline:
     - show `shortfall` when `short`, or when `wasShort` and not `left`; otherwise `unallocated`;
     - when `short` and `wasLeft`, or `left` and `wasShort`, the difference is `difference.available` with
       the caption "Change in available money"; otherwise it is the shown field's own difference.
   - Compare the exact øre with `ZERO`, never the formatted text: a shortfall of 30 øre shows `0 kr` but is
     still a shortfall. From core, import only `ZERO` and types (W1).
   - `comparePage` puts the band in the place kept for it in step 2.

   Done when all of `planner-web.layout.test.ts` passes (W72 to W75, W78 to W80, W82).

4. **Suggestions in the edits form**: `src/planner-web/compare.ts`.
   - An input gets `placeholder="${formatKroner(shown.amount)}"` exactly when the line is in
     `scenario.budget` and its `edited` is false. It depends on neither the typed text nor the baseline.
   - The input's `value` does not change: typed text, else the locked amount with øre, else empty.
   - The text above the form becomes the one in § Layout, word for word, also with a planner error.

   Done when `planner-web.suggestions.test.ts`, `planner-web.layout-examples.test.ts` and
   `planner-web.layout-properties.test.ts` pass, and then `pnpm check:fast`.

5. **Full check**: no new files.
   - Run `pnpm check`. If it stops at `format:check` with only a "Permission denied" for `.mcp.json` (see
     Risks), run the commands after it in the `check` script one by one and report the result of each.
   - Look at the diff from the start of this phase: only the three source files below and the hand-off files
     have changed. `client/`, `client-files.ts`, `index.ts`, `src/planner` and the tests are untouched.

   Done when every part of `pnpm check` passes, apart from that one message.

## Files to touch
- `src/planner-web/style.ts`: the colour properties for both modes, scrolling boxes, the band's grid.
- `src/planner-web/compare.ts`: order of the parts, `details`, `.table-scroll`, placeholders, the new text.
- `src/planner-web/summary.ts` (new): the summary band. `compare.ts` already has 397 lines.

## Acceptance criteria
- [ ] W72 The order of the parts, each `data-value` once with its text as before: met by steps 2 and 3,
      checked by `planner-web.layout.test.ts` and `planner-web.pages.test.ts`.
- [ ] W73 The band's five figures with the planner's exact values: met by step 3, checked by
      `planner-web.layout.test.ts`, `planner-web.layout-examples.test.ts` and
      `planner-web.layout-properties.test.ts`.
- [ ] W74 The six rows for the second figure: met by step 3, checked by `planner-web.layout.test.ts` and
      `planner-web.layout-properties.test.ts`.
- [ ] W75 The same markup for every sign, no band with an error, the stored band after a refused write: met
      by steps 2 and 3, checked by `planner-web.layout.test.ts`.
- [ ] W76 Placeholders exactly on the lines that are not edited: met by step 4, checked by
      `planner-web.suggestions.test.ts`.
- [ ] W77 Posting as rendered changes nothing, typed text is kept: met by step 4, checked by
      `planner-web.suggestions.test.ts` and `planner-web.layout-properties.test.ts`.
- [ ] W78 The three full tables in closed `details`: met by step 2, checked by `planner-web.layout.test.ts`.
- [ ] W79 One `details` per lending check with the statuses in its `summary`: met by step 2, checked by
      `planner-web.layout.test.ts` and `planner-web.layout-properties.test.ts`.
- [ ] W80 Tables in `.table-scroll`, `overflow-x: auto`, no width in `px`: met by steps 1 and 2, checked by
      `planner-web.stylesheet.test.ts` and `planner-web.layout.test.ts`.
- [ ] W81 Eight colour properties for both modes, no other literal colour, the contrast ratios: met by
      step 1, checked by `planner-web.stylesheet.test.ts`.
- [ ] W82 Forms, script, preview panel, CSP, `CLIENT_FILES` and exports as before: met by leaving them alone
      (steps 2 to 5), checked by `planner-web.layout.test.ts`, `planner-web.client-files.test.ts`,
      `planner-web.exports.test.ts` and the diff in step 5.

## Risks
- How the page looks, and that it does not scroll sideways at 360 CSS pixels, cannot be tested here: the
  tests read markup and CSS rules only [U]. The manual look with `pnpm finance:demo`, in light and dark mode
  and in a narrow window, is for the owner and is already in `docs/STATUS.md`.
- `pnpm format:check` fails inside the sandbox on `.mcp.json`, a placeholder that is not in the repository. It
  finds nothing to fix in the 404 files it reads [V: run 2026-12-18]. Because of it, `pnpm check` stops before
  the tests. Do not delete, ignore or commit the placeholder; report it.
- A rounded amount gets into an input's `value` and then into storage: `formatAmount` stays the only source of
  an input's own text, and the W77 tests post the rendered form back.
- The other pages share the stylesheet, so their colours change too. This is intended
  [U: decision, spec phase]; their markup does not change.
- A lending check that only the baseline has cannot be reached with the planner's rules, so no test covers
  it. The summary text handles each side on its own, and the review should look at that line.
- The band and the suggestions do not follow the live preview until the follow-up task. The text above the
  form says so.

## Open questions
None

## Check commands
- `pnpm typecheck` and the step's tests after steps 1 to 3; `pnpm check:fast` after step 4; `pnpm check`
  before `/end-session`
