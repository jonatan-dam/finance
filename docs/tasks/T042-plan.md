# Plan: T042 Planner web: property tests for the preview and charts

Spec: `src/planner-web/SPEC.md` § Invariants (the T039 lines), § Client scripts, § Charts, § Wire format and
§ Routes. Tests only, two new files, no new dependency.

**Route:** implement this in an ad-hoc session without a role on the task branch, not with `pnpm task`. The
runner aborts the implement phase when a `*.test.ts` file changes after the plan gate (see Risks).

Below, "the client file" is `src/planner-web/planner-web.client-properties.test.ts` and "the routes file" is
`src/planner-web/planner-web.preview-properties.test.ts`.

Rules for both files:
- **Counts (C1).** Each property keeps a counter outside `fc.assert` and checks it afterwards, for example
  "at least 20 runs had a bar with a negative value". Seeds are fixed, so the counts are stable. Where a
  count is not natural, use a fixed example next to the property.
- **Fixed seed.** The routes file gets it from `tests/helpers/planner.ts` (through
  `tests/helpers/planner-web.ts`). `tests/helpers/planner-web-client.ts` does not load that file, so the
  client file calls `fc.configureGlobal({ seed: 26026, numRuns: 100, includeErrorInReport: true })` itself.
- **Swallowed errors.** `startPlannerClient` catches errors while drawing and shows "Preview not available."
  instead. So each client test also checks that a `result` gave a table; a test that only looks for bad
  texts would pass on a client that draws nothing.

## Steps (at most 7)

1. **Client file: set-up and answer order (P1)**: the client file.
   - Seed as above. Generator for an answer number `i`: a `result` with tag `i`, `planner-error` and
     `baseline-error` with a line that names `i`, `field-errors` for `savings` with a message that names
     `i`, `refused` with any reason, a body that is not JSON (HTML type; also JSON type with broken text),
     and a rejected request.
   - Generate a list of steps: "send the next request" (type in `savings`, move the clock on by
     `PREVIEW_DELAY_MS`) or "answer one of the open requests". At the end, answer all that are still open,
     in a generated order.
   - The model has two values: the number of the latest request, and the expected view. The view changes only
     when the answer to the latest request arrives. The expected view (texts of `[data-preview-body]` and
     the field messages) is written out in the test for each kind; it is not read from a second client.
     Compare after every step, after `settle()`.
   - A second property answers everything without `settle()` in between, then settles once: the view is the
     latest request's answer.
   - Count: runs where an earlier answer arrived after the latest one and had another view.

   Done when both properties pass and the count is above its limit.

2. **Chart geometry (P2, P3)**: the client file.
   - øre generator: a mix of 0, ±1, `±Number.MAX_SAFE_INTEGER`, the values next to those, small numbers, any
     safe integer and null. A chart's values are either independent or all equal. Include a side that is null
     as a whole, as well as `{ ore: null }`.
   - One checker for one domain, `checkDomain(drawn, values)`, where `drawn` has the left and right edge of
     each bar (and the position of each limit line) with its value, and `values` has every non-null value of
     the domain, also the ones that are not drawn. It checks:
     - every edge is an integer in `0..CHART_UNITS`, read from an attribute that matches `/^\d+$/`;
     - sorted by value, the left edges never go down and the right edges never go down. This covers "a larger
       value never gives a bar that ends further left" for values on both sides of 0;
     - every bar has one edge at `x(0)`, and a value of 0 or null has width 0 there;
     - a bar or line with the largest value ends at `CHART_UNITS` when that value is positive;
     - each position is the SPEC's scale: with `BigInt`, `|x·(hi−lo) − (v−lo)·CHART_UNITS|` is at most half
       of `hi−lo`, with a tolerance of one part in 10^9 for the floating-point division. When `hi = lo`,
       every position is 0.
   - P2: rows with a unique key, some with `inBudgetChart: false` and extreme values, which must not change
     the domain. At least one charted row. Bars are found by `data-key` and `data-side`.
   - P3: unique check keys per side from a small shared pool, so that keys are on one side or both. One
     domain for each group, over `actual` and `limit` of both sides, also when the other value of the pair is
     null. Groups come from `topGroups` in the SPEC's order (the baseline's keys, then the scenario's own).
     Sides are read from the bar's class, because lending bars have no `data-side`. The number of bars and of
     `limit` lines in a group equals the number of sides where both values are non-null.
   - Counts: charts with a negative value, with only values ≤ 0, with a span above
     `Number.MAX_SAFE_INTEGER`, with all values 0, and lending groups with a drawn and a not-drawn side.

   Done when both properties pass with all counts above 0.

3. **Texts and attributes (P4, P5)**: the client file.
   - Generator: every kind of answer, with strings full of markup characters (the idea of `hostileText` in
     `planner-web.properties.test.ts`, rewritten here), never blank. Field errors name a generated subset of
     the form's inputs and some unknown names; the test types in another generated subset first.
   - Text check on the whole document: collect the `FakeText` nodes that were not there before the client
     started. Each must be a string of the answer, a fixed text, or one of the SPEC's combinations (bar
     titles, status texts). `expectOnlyAllowedTexts` is not strict enough here: it lets two unknown texts
     through. Two texts are not worded in the SPEC (the deduction label and the first column header). Read
     them once from the fixed `result()` example and allow exactly those.
   - Positive check: a `result` shows every heading, amount text and status of the answer; error lines are
     all shown; field messages are there for exactly the fields that were typed in and are in the answer.
   - Never elements: the created element names are in the list of HTML and SVG elements the client builds,
     and the tree (element names and attribute names) is the same as for the same answer with each string
     replaced by a plain word.
   - P5: the names in `doc.record.set` and `doc.record.removed` are all in `ALLOWED_ATTRIBUTES`, over the
     same answers plus the non-JSON and rejected ones. The SPEC's list is written out in that helper.
   - Counts: each kind of answer, runs with a shown field message, and runs with a markup character in a
     `<title>`.

   Done when both properties pass with the counts above 0.

4. **Paths (P6)**: the client file.
   - Generate `source` and `preview` values: plain paths, the same with `//`, `/\`, a scheme, no slash, a
     space, a tab or a query in them, the empty string, and any string.
   - After start, answers with path-like strings in them, and input: every request with method GET went to
     exactly `source` and every POST to exactly `preview`; each such value starts with a single `/`; and
     `new URL(value, <a synthetic origin>)` keeps that origin. No other request was sent.
   - The other way, so that the test is not empty: for a source made only of `/`, letters, digits, `-`, `_`
     and `.` (the form of the server's own paths), the GET is sent, and with such a preview path the POST too.
   - Counts: values that gave a request and values that were refused, for each of the two attributes.

   Done when the property passes with the counts above 0.

5. **Routes file: no write, and no data without session and token (P7, P8)**: the routes file.
   - P7: generate the route (`client-script`, `evaluation`, `preview-edits`, `preview-change`), method, host,
     session, content type, token, origin, site, body size, scenario id (stored, missing, odd), `revision`
     (right, stale, bad, absent), fields (valid for the route, or spoiled), and state (normal, baseline
     missing, unreadable scenario, `get` fails or throws). Weight the right value as `requestArb` in
     `planner-web.properties.test.ts` does. Always: `h.repo.writes` is empty and `h.repo.all()` is unchanged.
     Count the `result` answers for each JSON route and the 200s for `client-script`.
   - P8: right host and method, everything else generated. The session is absent, unknown, malformed, logged
     out or idle too long; or it is live and the POST's `x-csrf-token` is absent, empty, the right one with
     one character changed, added or removed, or any other string. The form field `csrf` is always right, as
     it must not help. The expected answer follows the pipeline order: no live session gives 401 and
     `{ kind: "refused", reason: "session" }`; then 415 `media-type`, 413 `too-large`, 403 `csrf`. Compare the
     whole parsed body with `toEqual`.
   - Control in each P8 run: the same request with a live session, the right token and nothing else wrong
     gives a `result`. Send it first, so that the idle time does not affect it.

   Done when both properties pass with the counts above their limits.

6. **Amounts, and the preview against the saved page (P9, P10)**: the routes file.
   - Baseline documents from generated plans: copy `baselineDocument(plan)` from
     `planner-web.properties.test.ts` into this file (it is not exported, and that file is frozen). Use
     `caseArb`, with `numRuns` 60 as in the existing tests.
   - P9: `checkAmounts(body)` walks the parsed JSON and takes every object with an `ore` or a `text` key. It
     must have exactly these two keys; `ore` is a safe integer or null; `text` is `formatMoney(ore)` from
     `index.ts`, or `-`. Run it on `evaluation` with facts made unknown (`unknownFactsArb` with
     `plannerData({ unknown })` as the harness context), and on every `result` in P10. Counts: null amounts,
     negative amounts, results.
   - P10, edits: a stored scenario with `changes` and `edits` from the case; post new generated edits, some
     fields empty, amounts typed in different ways (`1 234,56`, `1234.56`, `1234,56`). Preview first, then
     post the same fields to `/edits` (303), then read the compare page.
   - P10, changes: store all changes of the case but the last, and turn the last into form fields with a
     `fieldsOf(change)` in this file. A `set-borrower` for an id that does not exist yet gets the target
     `new`. Preview, post to `/changes` (303), read the page.
   - Comparison: turn the `result` into a record from the page's `data-value` paths to texts, and expect it
     to equal `cells(root)` without the paths a preview does not have (`incomes.`, `debts.`,
     `.pastAverage`). `toEqual` then finds a missing text on either side. `edited` equals `data-edited`. For
     a `planner-error`, the page has no amounts and shows the same lines.
   - Fixed examples: one for each kind in `CHANGE_POSTS` on baseline B, so that every kind is reached. Counts:
     `result` answers for edits with at least one filled field, and for changes.

   Done when all pass with the counts above their limits.

7. **Show that each property can fail, then check everything (C2, C3)**: no source file is left changed.
   - One at a time, make the change in the table below, run the one file, note the property that fails, and
     undo it with an edit. Afterwards `git diff --stat` shows no source file. Write the result for P1 to P10
     in Progress; write "not tried" for any that was not done.
   - The client tests import `client/*.ts`, so do not run `pnpm build:client` for this.

   | Property | Change that must make it fail |
   |---|---|
   | P1 | `client/index.ts`: show every answer, without `id === latest` |
   | P2 | `client/charts.ts`: `width` is the distance from 0 to `x(v)`, not from `x(0)`; or include rows outside the chart in the domain |
   | P3 | `client/charts.ts`: the domain from `actual` only |
   | P4 | `client/render.ts`: show `String(ore)` for an amount; or the raw `reason` of a refusal |
   | P5 | `client/dom.ts` and `charts.ts`: set one more attribute, such as `data-ore` |
   | P6 | `client/index.ts`: `ownPath` accepts every string that starts with `/` |
   | P7 | `preview.ts`: a preview calls `update` before it answers |
   | P8 | `handler.ts`: read the token of the JSON routes from the form field when the header is absent |
   | P9 | `preview-wire.ts`: `text` is `""` when `ore` is null |
   | P10 | `preview.ts`: `preview-edits` keeps the stored edits |

   - Run `pnpm check`, then compare `git diff --name-only main...HEAD` with C3.

   Done when `pnpm check` passes, the diff holds only the files of C3, and Progress has the C2 list.

## Files to touch
- `src/planner-web/planner-web.client-properties.test.ts` (new): P1 to P6.
- `src/planner-web/planner-web.preview-properties.test.ts` (new): P7 to P10.
- `docs/tasks/T042-preview-chart-property-tests.md` (Progress) and `docs/STATUS.md`: through `/end-session`.
- Not touched: the source files (only for a moment in step 7), SPEC, existing tests, `tests/helpers/`,
  `package.json`.

## Acceptance criteria
- [ ] P1 answer order: met by step 1, checked by the client file.
- [ ] P2 budget chart geometry: met by step 2, checked by the client file.
- [ ] P3 lending chart geometry, bars and lines only with both values: met by step 2, checked by the client
      file.
- [ ] P4 texts, field messages and `<title>` included, never elements: met by step 3, checked by the client
      file.
- [ ] P5 attributes: met by step 3, checked by the client file.
- [ ] P6 paths: met by step 4, checked by the client file.
- [ ] P7 no write: met by step 5, checked by the routes file.
- [ ] P8 exactly the `refused` answer: met by step 5, checked by the routes file.
- [ ] P9 `WireAmount`: met by step 6, checked by the routes file.
- [ ] P10 preview equals the saved page: met by step 6, checked by the routes file.
- [ ] C1 the generators reach the cases: met by steps 1 to 6, checked by the counts and fixed examples.
- [ ] C2 each property can fail: met by step 7, checked by the list in Progress.
- [ ] C3 `pnpm check` passes and the diff is limited: met by step 7, checked by `pnpm check` and
      `git diff --name-only main...HEAD`.

## Risks
- **The runner cannot finish this task.** Its implement phase aborts on a new `*.test.ts` file after the plan
  gate [V: `scripts/task.mjs`, `postcondition`, and `frozen_test_globs` in `.claude/roles.json`, read
  2026-12-18]. Mitigation: stop the runner after this plan and follow the task file: ad-hoc session, then
  `/review-task T042` and `/security-pass T042`. The chore phases have no security pass, so run it by hand.
- **Step 7 edits source files for a moment.** The guard limits writes by role, and a session without a role
  has no such limit [V: `.claude/hooks/guard.mjs`, read 2026-12-18]. In a role session the edits are refused:
  write "not tried" in Progress, do not work around the guard.
- **Size.** Ten properties in one session is the upper end. If the context limit comes first, hand off after
  step 4: the client file is complete by then, and the routes file does not depend on it.
- **P6 is read one way.** The client refuses more than the SPEC asks: a value such as `/a?x=1` starts with a
  single `/` but gives no request, because its pattern allows path characters only [V: code read]. The task
  says "a request goes out only when", so this is not a deviation [U]. Do not test that every value with a
  single `/` gives a request.
- **A null side in the budget chart.** The bar's title is then `<heading>, <side>: ` with nothing after it
  [V: code read]. The SPEC asks for two bars in each group and does not say what the title is without an
  amount. The approved W61 test accepts the empty text, so P4 allows this one combination [U].
- **Values near the safe-integer limits.** `hi − lo` is then rounded, which could break the rules. A run of
  the SPEC's formula over 300 000 generated sets gave no position outside the range, no wrong order and no
  position more than half a unit off [V: run locally 2026-12-18]. No deviation is expected.
- **A real deviation.** If a property finds one, stop and report it with the smallest failing input. Do not
  change the source or weaken the test.
- **Copied code.** `baselineDocument`, the text generator and the page comparison exist in frozen test files
  and are not exported. Moving them to `tests/helpers/` needs the owner's agreement, so this task copies or
  rewrites them [U].
- **Time.** The test runner stops a test after 5 s by default [L]. The page comparisons do several requests a
  run. Lower `numRuns` to 60 first, then give that one test a longer limit; do not drop a generator case.

## Check commands
- `pnpm -s exec vitest run src/planner-web/planner-web.client-properties.test.ts` (and the routes file) while
  working; `pnpm test -- <file>` runs the whole suite here [V: T039 Progress]
- pnpm check:fast after each step; pnpm check before /end-session
