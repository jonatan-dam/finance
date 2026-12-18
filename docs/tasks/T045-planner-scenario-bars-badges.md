---
id: T045
title: "Planner page: scenario bars and lending check badges"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#scenario-page
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal
Second half of the new scenario page layout (follows T044). The server draws bars that compare the
baseline with the scenario, so they also show without scripts. Each lending check gets a status badge for
each side (pass, fail, not applicable or unknown) and, where the amounts are known, a bar with a limit line.
Every bar and badge also has its meaning as text, and works on narrow screens and in light and dark mode.

Not in this task:
- Follow-up task: Planner page: live updates in the new scenario layout.

## Acceptance criteria (copied from the approved SPEC section)
`src/planner-web/SPEC.md` (§ Scenario page, Bars and badges, and examples U1 to U10; § Layout, W72, W79, W81
and V11 are amended there too)
- [ ] W83 With an evaluation, the section "Baseline and scenario" stands between the summary band and
      "Changes", with its note. With a baseline error, a planner error or amounts too large, the page has
      no `data-bar`. A refused write (422) shows the stored scenario's bars.
- [ ] W84 The section has the rows of § Bars and badges in the stated order, with their headings, and for
      each side one `data-bar` element with the stated text from the planner's exact value. "Not allocated"
      and "Shortfall" are each left out exactly when they are 0 øre on both sides; 1 øre on one side keeps
      the row.
- [ ] W85 Every bar of the section has the `x` and `width` that the scale gives over all amounts shown in
      the section (examples U1 to U3).
- [ ] W86 Each status in a check's `summary` is one badge with the stated classes, symbol and word, for each
      of the four statuses and for a check that only one side has. The symbol is in an `aria-hidden` element,
      the text without it is as stated, and the "Status" row has the same words.
- [ ] W87 Each side of each check has one `data-bar` element with the stated text, for every row of the text
      table. It comes after the check's `details` and before the next check, and is not inside a `details`.
- [ ] W88 Exactly the sides with `pass` or `fail` have a bar and a limit line. Their positions follow the
      scale over that check's amounts on both sides, a negative `actual` and the limit 0 included
      (examples U4 to U8).
- [ ] W89 Every `svg` in the compare page as the server sends it stands in a `data-bar` element and has
      `aria-hidden="true"`, no text and no `title`. Its parts, classes and order are as stated, every
      horizontal position is per cent with at most one decimal, and no element has a `style` attribute.
- [ ] W90 In the stylesheet, each badge class takes the stated colour property for its text and border, and
      only `badge-unknown` is dashed. `--limit` has a contrast of at least 3 against `--baseline` and
      `--scenario` in both modes, calculated in the test. The server's `svg` elements have `width: 100%` and
      `overflow: visible`.
- [ ] W91 The `data-value` and `data-summary` elements and their texts, the forms, the script element, the
      preview panel, `CLIENT_FILES`, the wire format with the planner's status words, the CSP and the exports
      of `index.ts` do not change. Each `data-bar` value is on the page at most once.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waits for the tests gate.
- **Done:** tests for W83 to W91, the (T045) invariants and U1 to U10, and the approved tests that T045
  amends. No stubs: the public API does not change. Commits: "T045: hand-off spec", "T045: hand-off tests".
- New test files in `src/planner-web/`:
  - `planner-web.bars.test.ts`: W83 to W89, and the new parts of W91 (each `data-bar` once, the preview keeps
    the planner's status words).
  - `planner-web.bars-examples.test.ts`: U1 to U10, written out.
  - `planner-web.bars-properties.test.ts`: the three (T045) invariants.
- Changed test files in `src/planner-web/`:
  - `planner-web.stylesheet.test.ts`: W90, and W81 with ten colours.
  - `planner-web.layout.test.ts`: W72 with the budget bars in the order, W79 with the new words. Its W72, W73
    and W82 tests also cover the unchanged parts of W91.
  - `planner-web.layout-examples.test.ts`: V11. `planner-web.pages.test.ts`: the status words in W18.
  - `planner-web.exports.test.ts`: W1, `Math.round` (see the decisions below).
- Helpers in `tests/helpers/`: `planner-web-bars.ts` (new), `planner-web-layout.ts`, `css.ts`, `html.ts`.
- Proof: 276 tests in 8 files pass with the throwaway implementation. Shown to fail: 166 on the stubs, 7 on 20
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 103.
- **Next step:** the tests gate, with a look at the `Math.round` decision below; then the plan phase.
- **Failing checks:** `pnpm test` fails in the new and amended tests until T045 is implemented, as intended.
  `pnpm typecheck`, `pnpm fixtures:check` and eslint on the module and the helpers pass. In the sandbox,
  `pnpm format:check` prints "Permission denied" for the placeholder `.mcp.json`. The full `pnpm check` was
  not run.
- **Files changed:** the test and helper files above, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Scope is the follow-up task named in T044 and in `src/planner-web/SPEC.md` § Out of scope
  [V: decision, owner, 2026-12-18].
- Module, type, risk and dependencies are the same as in T043 and T044 [U].
- The planner already gives each check's status, reason, limit and actual [V: `src/planner/types.ts`, read
  2026-12-18], so `src/planner` should not need to change [L].
- The status `unknown` has its own badge, never shown as one of the other three [U].
- Bars are drawn from the exact øre, for geometry only, as in § Charts [U].

Decided by the owner in the spec phase [V: decision, owner, 2026-12-18]:
- The budget bars show the rows of today's chart plus "Not allocated", on one scale, right after the summary.
- "Not allocated" and "Shortfall" are left out when both sides are 0. Other rows always stay.
- A badge has a word, a symbol and a colour. The words are Pass, Fail, Unknown and Not applicable, also in
  the status row of the table inside.
- A check's bars are always visible, right below its closed section.
- The text of a limit says which way it goes: "at most", or "at least" for the stress test.
- A side without amounts has no bar, but a short text that says why.
- The preview panel and its charts stay as they are until the live-updates task.

Settled in the spec phase:
- 9 criteria, so no split [U: decision].
- The changed words amend the approved T044 checks for W79 and V11, and two new colours amend W81. Tests that
  look for the planner's words on the compare page change in the tests phase [U: decision].
- Bars use SVG with positions in per cent and no `viewBox`, and all text is page text. In the preview's
  charts the text shrinks with the chart on a narrow screen [L]. The CSP does not change [L].
- The bars are hidden from screen readers, since the visible text next to each says the same [U: decision].
- Fail uses `--error` and not applicable uses `--muted`; only `--pass` and `--unknown` are new [U: decision].
- The texts for "not applicable" follow from the planner's rules, since the planner gives no reason there
  [V: `src/planner/lending.ts`, read 2026-12-18].
- Amounts are in whole kroner, as in the summary band; the tables inside keep øre [U: decision].

Settled in the tests phase:
- The approved W1 test allowed `Math.round` only in `client/` and `client-files.ts`. T045 asks for the same
  formula on the server, so the test now allows one use in all server files together, for that scale. This
  makes an approved test less strict; the SPEC text of W1 does not name `Math.round` [U: decision].
- No page test covers a check or a budget row that only the baseline has, since the planner cannot give one
  [V: `src/planner/lending.ts` and `src/planner/types.ts`, read 2026-12-18].
- The tests read "right after" as: no other element in between, apart from one around the bar itself
  [U: decision].
- The stylesheet tests work out which rules apply to the real elements of a page, so the selectors are free.
  A badge needs the same border on every side [U: decision].
- The HTML reader of the tests now accepts elements that close themselves inside an `svg`, as browsers do
  [U: decision].
