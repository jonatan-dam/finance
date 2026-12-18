# Plan: T045 Planner page: scenario bars and lending check badges

Spec: `src/planner-web/SPEC.md` § Scenario page, Bars and badges, with W83 to W91 and U1 to U10. Three source
files change and two are new, all in `src/planner-web/`. No new dependency, and nothing changes in
`src/planner`, `client/`, `client-files.ts` or `index.ts`.

State before the work: in `src/planner-web`, 167 tests in 8 files fail and 1079 pass [V: run 2026-12-18].
When the task is done, none fail.

`pnpm check:fast` stays red until step 4, since the tests for all steps are already there. After steps 1 to
3, run `pnpm typecheck` and the tests the step names: `pnpm test <file> -t <name>`, without `--`.

## Steps (at most 7)

1. **Stylesheet**: `src/planner-web/style.ts`.
   - Two new colour properties in both modes, with the contrast against `--background` in brackets
     [V: calculated 2026-12-18]. The other eight keep their values: `--limit` already has at least 3.6
     against `--baseline` and `--scenario` in both modes.

     | Property | Light | Dark |
     |---|---|---|
     | `--pass` | `#1b6e3a` (6.3) | `#7fd49a` (10.2) |
     | `--unknown` | `#8a5a00` (5.9) | `#f0b84a` (10.1) |

   - `.badge`: `border: 1px solid`, a small `border-radius` and padding, `display: inline-block`. No border
     colour, so that it follows the text. No background.
   - After it, one rule per status with only `color`: `.badge-pass` `--pass`, `.badge-fail` `--error`,
     `.badge-unknown` `--unknown`, `.badge-not-applicable` `--muted`. Only `.badge-unknown` also has
     `border-style: dashed`.
   - `[data-bar] svg`: `width: 100%`, `overflow: visible`, a fixed `height` in `rem` (without one, an `svg`
     with no `viewBox` is 150 px high [L]) and a small `margin-block`. The rule for plain `svg` stays, since
     the client's charts use it.
   - Small margins for the headings in `.comparison`. No `width` or `min-width` in `px`, and only plain
     selectors: the test's reader refuses pseudo-classes it does not know.

   Done when the W80 and W81 tests in `planner-web.stylesheet.test.ts` pass. Its W90 tests need the page
   markup of steps 2 to 4.

2. **Budget bars**: `src/planner-web/sides.ts` (new), `src/planner-web/bars.ts` (new),
   `src/planner-web/compare.ts`, `src/planner-web/preview-wire.ts`.
   - Move `Pair`, `pairs` and `lendingKey` unchanged from `compare.ts` to `sides.ts`. `compare.ts`, `bars.ts`
     and `preview-wire.ts` import them from there, so that `bars.ts` and `compare.ts` do not import each
     other. In `preview-wire.ts` only the import lines change.
   - `bars.ts` has a private `scale(values)`: the formula of § Charts with 1 000 units, every position 0 when
     all values are 0. It has the module's only `Math.round` outside the client code (W1 allows one). Do
     not import it from `client/`.
   - The position in per cent is `units / 10` and `%`, as a string. Take the difference for `width` in whole
     units first and only then divide, so that there is never more than one decimal.
   - A private `drawing(side, x, amount, limit)` makes the `svg` with `aria-hidden="true"`: the `axis` line at
     `x(0)`, the `rect` with the classes `bar <side>` from `min(x(0), x(amount))`, and with a limit the
     `limit` line last. Vertical positions are also per cent; the `rect` is a little lower than the lines, so
     that both lines can be seen at the end of a bar. No `viewBox`, `title`, `style` or text.
   - A private helper makes one side: an element with `data-bar="<side>.<path>"` that holds
     `<Baseline|Scenario>: <text>` as normal page text, and then the drawing if there is one.
   - `budgetBars(evaluation)` makes `<section class="comparison">` with `h2`, the note and the rows of the
     SPEC's table, each with an `h3`. Categories come from `pairs`, with the scenario's label if there is one,
     as in the full table. A side that does not have a category is left out.
   - Decide on "Not allocated" and "Shortfall" by comparing the exact øre of both sides with `ZERO`, never the
     rounded text. Choose the rows first: the scale is over the amounts of the rows that are shown.
   - In `comparePage`, the bars come right after `summaryBand`, from the same evaluation, with no element
     between. With an error in place of the band there are no bars.

   Done when the W84 and W85 tests in `planner-web.bars.test.ts` and the W72 tests in
   `planner-web.layout.test.ts` pass, and all `planner-web.preview-*.test.ts` still pass.

3. **Badges**: `src/planner-web/bars.ts`, `src/planner-web/compare.ts`.
   - `bars.ts` gets one table from each status to its symbol and word, typed as a `Record` over the planner's
     status type, so that a status without a word is a type error. No default case: `unknown` must never get
     another status's badge.
   - `statusWord(status)` gives the word, and `badge(status)` the
     `<span class="badge badge-<status>"><span aria-hidden="true">symbol</span> word</span>`.
   - `collapsible` takes a `summary` of text or `Html`. In `lendingSection` the `summary` keeps its form, with
     a badge in place of each status and the full stop right after it, outside the badge.
   - The "Status" row uses `statusWord`. The "Reason" row and every other row stay as they are. Rules and
     subjects are still escaped by `html`.

   Done when the W86 tests in `planner-web.bars.test.ts`, the W79 tests in `planner-web.layout.test.ts`,
   `planner-web.pages.test.ts`, `planner-web.layout-examples.test.ts` and
   `planner-web.layout-properties.test.ts` pass.

4. **Lending bars**: `src/planner-web/bars.ts`, `src/planner-web/compare.ts`.
   - `lendingBars(pair)` gives one `data-bar` element for each side that has the check, the baseline first,
     with the path `<side>.lending.<key>`. `lendingSection` puts them right after the `details`, outside it.
   - A side whose `limit` and `actual` are not null gets the text with the amounts and a drawing with a limit
     line. The scale is over the `actual` and `limit` of both sides of that check only.
   - Every other side gets the SPEC's text for its status, reason and rule, and no `svg`. The planner never
     gives `not-applicable` for the stress test; let that case say only `no amounts`, not another rule's
     reason.
   - Pass and fail come only from the planner's status. Never compare `actual` with `limit` here.

   Done when every test in `src/planner-web` passes, with `planner-web.bars.test.ts`,
   `planner-web.bars-examples.test.ts`, `planner-web.bars-properties.test.ts` and
   `planner-web.stylesheet.test.ts` complete, and then `pnpm check:fast`.

5. **Full check**: no new files.
   - Run `pnpm check`. If it stops at `format:check` with only a "Permission denied" for `.mcp.json` (see
     Risks), run the commands after it in the `check` script one by one and report the result of each.
   - Look at the diff from the start of this phase: only the five source files below and the hand-off files
     have changed. The tests and their helpers are untouched.

   Done when every part of `pnpm check` passes, apart from that one message.

## Files to touch
- `src/planner-web/style.ts`: two colours, the badges, the size of the server's bars.
- `src/planner-web/sides.ts` (new): `Pair`, `pairs` and `lendingKey`, moved from `compare.ts`.
- `src/planner-web/bars.ts` (new): scale, drawing, budget bars, badges and lending bars.
- `src/planner-web/compare.ts`: the bars after the band, the badges and bars of each lending check.
- `src/planner-web/preview-wire.ts`: import lines only.

## Acceptance criteria
- [ ] W83 The section between the band and "Changes", no `data-bar` with an error, the stored bars after a
      refused write: met by steps 2 and 4, checked by `planner-web.bars.test.ts`.
- [ ] W84 The rows, headings and texts; the two last rows left out only at exactly 0 on both sides: met by
      step 2, checked by `planner-web.bars.test.ts`.
- [ ] W85 One scale for the section: met by step 2, checked by `planner-web.bars.test.ts` and
      `planner-web.bars-examples.test.ts`.
- [ ] W86 One badge per status with class, symbol and word, the same words in the "Status" row: met by step 3,
      checked by `planner-web.bars.test.ts`, `planner-web.layout.test.ts` and
      `planner-web.bars-properties.test.ts`.
- [ ] W87 One `data-bar` element per side of each check, after its `details`, with its text: met by step 4,
      checked by `planner-web.bars.test.ts`.
- [ ] W88 A bar and a limit line for exactly `pass` and `fail`, on the check's own scale: met by step 4, checked
      by `planner-web.bars.test.ts`, `planner-web.bars-examples.test.ts` and
      `planner-web.bars-properties.test.ts`.
- [ ] W89 The parts, order and positions of every `svg`: met by steps 2 and 4, checked by
      `planner-web.bars.test.ts`.
- [ ] W90 Badge colours and borders, contrast of the limit line, size of the `svg`: met by step 1 with the
      markup of steps 2 to 4, checked by `planner-web.stylesheet.test.ts`.
- [ ] W91 Everything else unchanged, each `data-bar` once: met by leaving it alone (steps 2 to 5), checked by
      `planner-web.bars.test.ts`, `planner-web.layout.test.ts`, `planner-web.client-files.test.ts`,
      `planner-web.exports.test.ts`, the preview tests and the diff in step 5.

## Risks
- How the bars and badges look, and that a limit line at an edge can be seen, cannot be tested here: the tests
  read markup and CSS rules only [U]. The manual check in the SPEC, with `pnpm finance:demo`, is for the owner.
- `pnpm format:check` can fail inside the sandbox on `.mcp.json`, a placeholder that is not in the repository.
  `pnpm check` then stops before the tests. Do not delete, ignore or commit the placeholder; report it.
- A position from the scale could be taken for an amount: `bars.ts` uses the numbers of the scale only in
  attributes of the `svg`, and every text comes from `formatKroner` of a planner field. A property test
  checks this.
- The approved W1 test allows one `Math.round` in the server files, but cannot see where it stands
  [U: decision, tests phase]. The review should check that it is only in the scale of `bars.ts`.
- No test covers a check or a category that only the baseline has, since the planner cannot give one. The
  code handles each side on its own, and the review should look at those lines.
- Moving `pairs` and `lendingKey` touches the preview's file: the functions do not change, and the preview
  tests check its answers.

## Open questions
None

## Check commands
- `pnpm typecheck` and the step's tests after steps 1 to 3; `pnpm check:fast` after step 4; `pnpm check`
  before `/end-session`
