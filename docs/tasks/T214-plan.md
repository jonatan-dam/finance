# Plan: T214 Planner web: the page for the investment overview

Source: `src/planner-web/SPEC.md` § Investments (T141), W116 to W127, J1 to J9 and the invariants marked T141. Three new files in
`src/planner-web` hold the texts, the pages and the handler of the two routes. The rest is small changes in files that exist. No dependency,
config option, host, secret or stored form is added, and no figure is computed here.

Approved tests, frozen: every `*.test.ts` in `src/planner-web`, everything in `tests/helpers`, and `fixtures/planner-web/investments-example.json`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck` passes. In `src/planner-web` 165 tests fail, as many as the proof in the
task file says, because the pages do not exist.

What the code builds on [V] (read there):
- `readInvestments(documents)` and `investmentOverview(investments)` of `src/investments`. Only the second may throw the `RangeError` that is
  shown as "Amounts are too large to calculate".
- `html` in `html.ts` escapes every text, also in `title`. `pageReply`, `messagePage` and `notFound` in `pages.ts` make the answers.
- `drawing`, `verticalLine` and `sideBar` in `bars.ts` already draw an axis and a `rect` as § Shares and bars asks.
- The W1 test allows eight values from `core`, among them `ZERO`, `isNegative` and `toDecimalString`. `isZero`, `toOre`, `add` and `sum` are not
  allowed, so a comparison with zero is `=== ZERO`, as in `format.ts`.

## Steps (at most 7)
1. Texts and bar: new `src/planner-web/investment-figures.ts`, and `format.ts`, `bars.ts`, `style.ts`. Done when `pnpm typecheck` and `pnpm lint` pass;
   the tests reach this code in step 3.
   - `format.ts`: `formatGain` (`formatMoney`, with `+` above 0, and `0,00 kr` at 0) and `formatShare` (two decimals, from the digits of the integer
     with `padStart` and `slice`, no division). `index.ts` does not export them.
   - `investment-figures.ts`: the texts of the two tables of § Texts for figures. One `Readonly<Record<Reason, string>>` per figure, so that the
     type check finds a missing reason; paid in and gain have different texts for `not-entered`.
   - The share text takes the share and the value: 0 with a value above 0 is `less than 0,01 %`. It serves funds and groups.
   - The marks of a fund as a list of `{ name, text }` in the order `before-opening`, `later`, `covered`, and those of the total in the order
     `without`, `days`, `outdated`. One helper gives `1 movement` or `2 movements`. One helper turns ids into names, in the given order.
   - `bars.ts`: let `drawing` also take the class `share`, and export `shareBar(path, text, width)`, which has no drawing when `width` is null. The
     width comes from the same digits, without zeros at the end: `85.53%`, `100%`, `0%`. The bars of the compare page keep their exact markup.
   - `style.ts`: `.bar.share` with the colour `--scenario`, and nothing else.
2. Pages: new `src/planner-web/investment-pages.ts`, and `describe.ts`. Done when `pnpm typecheck` and `pnpm lint` pass; the tests reach it in step 3.
   - `overviewPage(csrf, investments, overview)` and `fundPage(csrf, fund, overview)`, where `overview` is null when the amounts are too large. Shared
     parts: the three notes, a figure with `data-figure`, a mark with `data-mark`, and a table in its own `div.table-scroll`.
   - The text for large amounts is the constant `TOO_LARGE` of `describe.ts`, which gets an `export`.
   - Overview: the parts 1 to 5 in the order of the SPEC. Without funds the text "No funds are entered yet." replaces the parts 2 to 4. With null the
     text for large amounts and a list of links to the funds replace them.
   - Each total stands in the `.figures` grid with its name before it and its own marks right after it, before the next figure.
   - In the table of funds `data-figure` is on the cell itself. The class `amount` is only on a cell with a known amount, so a reason is not aligned
     to the right. "Notes" has the marks or `None`.
   - Shares: "By fund", then "By group" only when a fund has a group. A group's text has its value and `, without <names>` as the SPEC says.
   - Fund page: the group line, "Figures" (figures, then all marks, then the note), "Entries" and the three tables. With null the text for large
     amounts stands in place of the figures, their marks and their note, and the tables have no column "How it counts".
   - "How it counts" comes from the position: the first `coveredByOpening`, the last `later.count` (0 without a value), and the others. No day is
     compared. The last value is `Newest`.
   - Build the rows with `map`. Never spread the movements into arguments: a test has 90 072 of them.
3. Routes and handler: new `src/planner-web/investments.ts`, and `types.ts`, `routes.ts`, `scenarios.ts`, `handler.ts`, `pages.ts`, `run.ts`. Done when
   the tests named under § Check commands for this step are green.
   - `types.ts`: `RouteName` gets `investments` and `investment-fund`; `investmentEntries` becomes required and its comment about the stub goes.
   - `routes.ts`: the two GET routes at the end of the table. The fund id uses the group `id` with the form of the SPEC; the comment on
     `RouteMatch.id` then says "scenario or fund id".
   - `scenarios.ts`: leave the two names out of `ScenarioRoute`. Nothing else changes there.
   - `investments.ts`: `INVESTMENT_ROUTES`, a guard like `isPreviewRoute`, and one function that does the rows of the table "Handler" in order: one
     call of `list` (`storage-error`), `readInvestments` (`investments-error`), the fund by id (404 with the logout form), no funds, and then
     `investmentOverview`. Its `try` holds that one call and nothing else, and passes on everything that is not a `RangeError`.
   - It takes only `investmentEntries`, the CSRF token and the id, not the whole `deps`, so it cannot reach `baseline`, `stored` or `scenarios`.
   - `handler.ts`: dispatch to it after the session check. The pipeline and its order do not change.
   - `pages.ts`: the list page ends with the section "Investments" and its one link, also on its 422 answer. It reads no entry.
   - `run.ts`: pass `store.investmentEntries`. Commit steps 1 to 3.
4. Demo: `src/planner-web/demo.ts`. Done when the tests named under § Check commands for this step are green.
   - `writeFiles` also reads `fixtures/planner-web/investments-example.json`, checks its mark before it writes anything, and never copies it. It gives
     the store path, the key bytes and the documents back together with the environment. The key comes from one call of `randomBytes`.
   - A new function opens the store with the constants of step 7 of `run.ts`, overwrites the key array with zeros in a `finally` of `openStore`, calls
     `add` once, and closes the store in a `finally`. An error gives `store: <kind>` through `refuse`.
   - It runs before the line "Demo with synthetic data" and before `runPlannerWeb`. The `rmSync` that exists deletes the directory in every case.
   - Correct the comment at the top of the file. Commit this step.
5. All checks: no new files, only fixes in the files below. Done when every part of `pnpm check` passes, except what `docs/STATUS.md` § Known limits
   names for the AI sandbox.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or file outside the list, and that `client-files.ts` is unchanged.
   - Report the result of each part, also of one that fails.

## Files to touch
- `src/planner-web/investment-figures.ts`: new, the texts of figures, reasons, shares and marks.
- `src/planner-web/investment-pages.ts`: new, the overview page and the fund page.
- `src/planner-web/investments.ts`: new, the handler of the two routes.
- `src/planner-web/format.ts`: `formatGain` and `formatShare`.
- `src/planner-web/bars.ts`: `shareBar`, and `drawing` with the class `share`.
- `src/planner-web/style.ts`: the colour of `.bar.share`.
- `src/planner-web/describe.ts`: `export` in front of `TOO_LARGE`.
- `src/planner-web/types.ts`: two route names, and the port is required.
- `src/planner-web/routes.ts`, `src/planner-web/scenarios.ts`, `src/planner-web/handler.ts`: the two routes and their dispatch.
- `src/planner-web/pages.ts`: the section on the list page.
- `src/planner-web/run.ts`: passes the store's entries on.
- `src/planner-web/demo.ts`: the third source file and the invented entries.
- `docs/tasks/T214-investment-overview-page.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: `index.ts` (the tests phase added the type), `client/`, `client-files.ts`, `SPEC.md` and `CLAUDE.md` of the module, `src/investments`, `src/store`,
`src/config`, `data/`, `package.json`, and every test, helper and fixture.

## Acceptance criteria
The test files below are in `src/planner-web` and start with `planner-web.`.

- [ ] W116 The exported type with store's shape, nothing else new, and the import rules: met by steps 3 and 4, checked by `exports.test.ts` and
      `investments-routes.test.ts`
- [ ] W117 Routes of J8 with status, route, event and security headers; a 401 without investment data: met by step 3, checked by
      `investments-routes.test.ts` and `logging.test.ts`
- [ ] W118 `add` never called, `list` once per request that reaches the two handlers, independent of the planner in both directions: met by step 3,
      checked by `investments-routes.test.ts`
- [ ] W119 The texts of the total and the funds of J1 and J2, in order, each name a link: met by steps 1 to 3, checked by
      `investments-overview.test.ts`
- [ ] W120 The exact text of each reason in each place: met by steps 1 to 3, checked by `investments-overview.test.ts`
- [ ] W121 Each mark exactly under its condition, for 1 and 2 movements, and `None` without one: met by steps 1 to 3, checked by
      `investments-overview.test.ts`
- [ ] W122 Share texts, widths, groups and drawing; the colour; no `style` attribute: met by steps 1 to 3, checked by `investments-overview.test.ts`
- [ ] W123 Fund page with figures, marks, tables and "How it counts", equal to the overview: met by steps 1 to 3, checked by
      `investments-fund.test.ts`
- [ ] W124 No funds, each storage error, `stored-invalid`, amounts too large, and a `RangeError` of `list` as `internal-error`: met by steps 2 and 3,
      checked by `investments-errors.test.ts`
- [ ] W125 Notes, escaping, unique paths, `div.table-scroll`, no script, the link on the list page, and a log without data: met by steps 2 and 3,
      checked by `investments-errors.test.ts`
- [ ] W126 Entries of the store on the page; the demo with the amounts of J1, no copy, and its errors: met by step 3 (`run.ts`) and step 4 (demo),
      checked by `investments-startup.test.ts`, `demo.test.ts` and `startup-command.test.ts`
- [ ] W127 Every invariant marked T141: met by steps 1 to 3, checked by `investments-properties.test.ts`

## Risks
- Money: a reason shown as 0, or a sum that leaves a fund out without a word, would mislead. Mitigation: each text is chosen from `known` and
  `reason` of the overview, the records of reasons are exhaustive, and no default text exists.
- Money: a `RangeError` of `list` or of the page itself must not look like "too large". Mitigation: the `try` in step 3 holds one call only.
- Privacy: an id, name or amount in the log or in a 401. Mitigation: the log keeps its four fields, and no entry is read before the session check.
- A change in `bars.ts` could change the compare page or differ from the client's drawing. Mitigation: only a wider type for the class and one new
  export; the tests of bars and live updates run after step 3.
- Import cycles: `bars.ts` imports `pages.ts`. Mitigation: the new files import both, and neither of the two imports a new file.
- A bar that is missing for a share of 0. Mitigation: a known share always has a drawing, with the width `0%`; only null has none.
- The demo leaves a key or an open store behind when something throws. Mitigation: the two `finally` blocks of step 4; the tests look at both.
- The SPEC gives no order for the three marks of the total value. The plan takes the order of its table, and the tests accept each order. [U]
- The layout on a narrow screen is not tested by a program. It stays in the task file under "Before first use", and does not stop the work.

## Open questions
None

## Check commands
Commands in one group do not depend on each other: start them at the same time, as separate calls. The groups run one after the other. Write a test path
without `--`, as `pnpm test <path>`.
- After step 1 and after step 2: `pnpm typecheck` and `pnpm lint`.
- After step 3:
  1. `pnpm typecheck` and `pnpm lint`;
  2. `pnpm test` with the paths of `investments-routes`, `-overview`, `-fund`, `-errors` and `-properties`, and of `exports`, `logging`, `pages`, `bars`, `live`
     and `stylesheet`. In `investments-startup` the two tests of `runPlannerWeb` pass now; those of the demo wait for step 4.
- After step 4: `pnpm test` with the paths of `investments-startup`, `demo` and `startup-command`. Then `pnpm check:fast`.
- Step 5, before `/end-session`, every part of `pnpm check`:
  1. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`;
  2. `pnpm test` by itself, because it already uses several workers and some tests have a time limit;
  3. `pnpm test:tools` and `pnpm test:golden`.
