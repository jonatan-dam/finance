# Plan: T216 Planner web: enter investments by hand

Source: `src/planner-web/SPEC.md` § Investment forms (T215), W151 to W161, K1 to K23 and the invariants marked T215. Four new files in
`src/planner-web` hold the reading, the comparison with what is stored, the pages and the steps of a request. The rest is small changes in
files that exist. No dependency, config option, host, secret or stored form is added. Nothing of § Draft is built.

Approved tests, frozen: every `*.test.ts` in `src/planner-web` and everything in `tests/helpers`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck` passes. In `src/planner-web` 257 tests in 9 files fail, as many as the proof
in the task file says, and 1906 pass.

What the code builds on [V] (read there):
- `createInvestmentDocument(draft, current, today)` and `readInvestments(documents)` of `src/investments`. The first normalises and trims the
  name and the group, and checks the amount before the day, and today after both.
- `postForm`, `errorList`, `pageReply`, `redirect` and `notFound` in `pages.ts`. `errorList` already writes "Nothing was saved." and
  `<field>: <rule>` per line, which is the form of every message of the SPEC.
- `matchRoute` joins the methods of a path for `Allow` and names its first route, so the GET route must stand before the POST route.
- The W1 test forbids numbers that are values in `data/`, among them 4, 5, 7, 22, 25 and 90. 0, 1, 2, 12 and 16 are free. It also forbids
  `new Date` and values from `core` other than its eight; `ZERO` is one of these.

## Steps (at most 7)
1. Reading and comparing, without a page: new `investment-input.ts` and `investment-entries.ts`, and `limits.ts`. Done when `pnpm typecheck` and
   `pnpm lint` pass; the tests reach this code in step 4.
   - `limits.ts`: `INVESTMENT_ID_BYTES = 16` and `EARLIEST_ENTRY_DAY = "1900-01-01"`, written exactly so, because a test reads the text.
   - `investment-input.ts`, `readDay(text)`: trim, then the pattern `YYYY-MM-DD` with the months 01 to 12 and the days 01 to 31 in the pattern
     itself, then not before `EARLIEST_ENTRY_DAY` as a text comparison, then `Date.UTC(year, month - 1, day) < Date.UTC(year, month, 1)`. The
     comparison with 1900 comes before `Date.UTC`, which reads the years 0 to 99 as 1900 to 1999.
   - `investment-input.ts`, `readAmount(text)`: trim, the pattern of the SPEC, then `parseMoneyInput`. Both functions give null for a text that
     cannot be read. An empty amount of an opening is handled by the caller, so that `readAmount("")` is always null.
   - `investment-entries.ts`, `keyOf(document)`: one text from the kind and the id, for a value also the day, made with `JSON.stringify` of an array.
   - `countsAlready(document, investments)`: what counts for the key is equal in every field. A movement is looked up by its fund and its id, so the
     same id in another fund is not equal.
   - `changedSince(documents, stored, revision)`: step 8. True when `revision` is above the number of stored documents, or when a stored
     document has a key of the form and stands at or after `revision`, or has it at any place when the key is that of a fund or a movement.
   - `anotherCounts(document, investments)`: step 9. An opening counts for the fund, or a value other than the one in the document for its day.
     False for a fund and a movement.
2. Pages of the forms and the links: new `investment-form-pages.ts`, and `routes.ts` and `investment-pages.ts`. Done when `pnpm typecheck` and
   `pnpm lint` pass; the tests reach it in step 4.
   - `routes.ts`: `ENTRY_KINDS` (the six kinds) with the type `EntryKind`, `NEW_FUND_PATH` and `entryPath(fundId, kind)`. The table of routes waits for
     step 3.
   - One exhaustive record per form with the link text, the note and the fields, so that the type check finds a missing one. The title comes from the
     link text. The fund page takes its link texts from the same record.
   - `formPage(...)`: with a refusal the message box and the typed texts, else empty fields. The order is: message box, `Fund: <name>`, the note,
     the form, and the link last. 422 with a refusal, else 200. No script.
   - The fields: `day` as `type="date"`, `amount` as `type="text"` with `inputmode="decimal"`, the others as text. Each has `autocomplete="off"`, a label
     around it, and no placeholder. Use a small function here and leave `textField` as it is.
   - The hidden `revision` comes from `postForm`. Its text is the posted one again, because step 4 of § Saving accepts only its shortest form.
   - `notSavedPage(...)` for 422 "not complete" and 409 "changed", and the page of step 10. Each has one text and one link, which is not that of
     `messagePage`, so they use `pageReply`.
   - `investment-pages.ts`: on the overview "Add a fund" right before "All scenarios". On the fund page, after the section "Entries", a section with the
     `h2` "Add an entry" and a list of links; "Opening holding" only when `fund.opening` is null. Both do not depend on `overview`, so they are
     there with amounts that are too large too.
3. Routes, the current day and the GET: new `investment-forms.ts`, and `types.ts`, `routes.ts`, `scenarios.ts`, `investments.ts`, `handler.ts`, `run.ts`. Done
   when `pnpm typecheck` passes and the GET tests named under § Check commands are green.
   - `types.ts`: `today` in `PlannerWebDeps` with the comment of the SPEC, and the four route names. The comments on `investmentEntries` and on `add`
     say that the forms use them too.
   - `routes.ts`: GET and then POST for both paths. The pattern takes its kinds from `ENTRY_KINDS`. `RouteMatch` gets `entry: EntryKind | null`.
   - `scenarios.ts`: leave the four names out of `ScenarioRoute`. `run.ts`: `today: () => dayIn(io.now(), config.sync.timezone)`.
   - `investments.ts`: move the first two rows of its table (`list`, `readInvestments`) into one exported function that gives the stored documents
     with what counts, or the reply. The two pages and the forms both use it, so status, event and text stay the same.
   - `investment-forms.ts`: a guard like `isInvestmentRoute`, and one function for the four routes. It takes only `investmentEntries`, `today` and
     `randomBytes`, so it cannot reach the baseline or the scenarios.
   - GET: read, 404 when the fund of the path does not count, then the form. The id is made only for a form that has one, with one call of
     `randomBytes(INVESTMENT_ID_BYTES)` as lower-case hex. `revision` is the number of stored documents.
   - `handler.ts`: dispatch after the CSRF check, next to `isInvestmentRoute`. The pipeline and its order do not change.
4. The POST: `investment-forms.ts`. Done when every test file of the forms is green. Commit steps 1 to 4.
   - Write the steps 1 to 11 of § Saving in their order, one after the other, each with an early return and its number in a comment.
   - Step 4 checks `revision`, and the one id that the form has; an id that the form does not have is not read.
   - Step 5 gives the message for the day before that for the amount. For an opening, an amount that is empty after `trim` is null.
   - The drafts: one per form, and for a sale in full the sale and then the value with `ZERO`. The fund comes from the path, and the type from the
     kind in the path; no other posted field is read.
   - Call `today` once, after step 5 and before the first document, also for a new fund. Check the documents in order with the same `current`.
   - The messages of step 6 depend on the error and on the kind of the document. The largest amount is `formatMoney(MAX_AMOUNT_ORE)`. `unknown-fund`
     and the fields `id` and `type` throw a fixed text without a value, which becomes 500 `internal-error`: they cannot occur.
   - Step 7 holds when `countsAlready` holds for every document. Then steps 8 and 9, and one call of `add` with all documents.
5. All checks: no new files, only fixes in the files below. Done when every part of `pnpm check` passes, except what `docs/STATUS.md` § Known limits
   names for the AI sandbox.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or file outside the list, and that `client-files.ts` is unchanged.
   - Confirm with a search that no page has a link or a text about correcting or withdrawing.
   - Report the result of each part, also of one that fails.

## Files to touch
In `src/planner-web`:
- `investment-input.ts`: new, reads a typed day and a typed amount.
- `investment-entries.ts`: new, the keys of a document, and whether it counts, changed or is in the way.
- `investment-form-pages.ts`: new, the seven forms with their texts, and the pages "Not saved" and "Error".
- `investment-forms.ts`: new, the handler of the four routes and the steps of § Saving.
- `limits.ts`: two constants.
- `types.ts`: `today`, four route names, two comments.
- `routes.ts`: the four routes, the kinds and the paths.
- `scenarios.ts`: four names left out of `ScenarioRoute`.
- `investments.ts`: the shared reading of the entries.
- `investment-pages.ts`: the links on both pages.
- `handler.ts`: the dispatch.
- `run.ts`: passes `today`.

Also `docs/tasks/T216-enter-investments-by-hand.md` (Progress) and `docs/STATUS.md`, at `/end-session`.

Not touched: `index.ts`, `format.ts`, `day.ts`, `pages.ts`, `style.ts`, `demo.ts`, `client/`, `client-files.ts`, `src/investments`, `src/store`, `data/`, `package.json`, and every
test, helper and fixture. The lines in the two SPEC files and in `CLAUDE.md` that called the forms not built were corrected in the spec phase, and
name T216 as the task that builds them. They stay true after this task.

## Acceptance criteria
The test files below are in `src/planner-web` and start with `planner-web.`.

- [ ] W151 `today` required and called once per POST that reaches step 6, four route names, no new export, the day in `sync.timezone`, a `today`
      that throws: met by steps 1, 3 and 4, checked by `forms-routes.test.ts`, `forms-startup.test.ts`, `investments-routes.test.ts` and `exports.test.ts`
- [ ] W152 Each case of K1 with status, route, event and security headers, no `add`, and a 401 without data: met by steps 3 and 4, checked by
      `forms-routes.test.ts` and `logging.test.ts`
- [ ] W153 The fields, note, title, button and link of the seven forms, `revision`, a new id per GET, no `add`: met by steps 2 and 3, checked by
      `forms-pages.test.ts`
- [ ] W154 K2 to K9: one call of `add` with exactly the stated documents, 303 and `location`: met by steps 1 and 4, checked by `forms-saving.test.ts`
- [ ] W155 Both tables of typed texts: met by steps 1 and 4, checked by `forms-saving.test.ts`
- [ ] W156 K10 to K17: the messages, the typed text, `revision` and the id as posted, no `add`: met by steps 2 and 4, checked by
      `forms-refusals.test.ts`
- [ ] W157 A sale in full with its value of 0, and with another value or 0 for the day: met by steps 1 and 4, checked by `forms-saving.test.ts`
- [ ] W158 K18 to K22: the same form twice, and entries that changed since: met by steps 1 and 4, checked by `forms-saving.test.ts`
- [ ] W159 The first step that holds gives the answer, each error of `list` and `add`, `stored-invalid`, one call of `list`: met by steps 3 and 4,
      checked by `forms-refusals.test.ts`
- [ ] W160 The links in their places, W16, no script, entities only, a log without data: met by steps 2 to 4, checked by `forms-pages.test.ts`,
      `investments-errors.test.ts` and `investments-routes.test.ts`
- [ ] W161 Every invariant marked T215: met by steps 1 and 4, checked by `forms-properties.test.ts`

## Risks
- Money: an amount that is read wrongly is stored and cannot be corrected on a page yet. Mitigation: the strict pattern comes before
  `parseMoneyInput`, which alone would read `1.000` as 1 krone or `12 34` as 1234. Only `readAmount` calls it in these files.
- Money: an entry counts twice, or a withdrawn one comes back, when an old page is sent again. Mitigation: steps 7 and 8 of § Saving as two functions
  of their own, with the new id compared with every stored document and not only with those after `revision`.
- Money: a sale in full that is saved without its value. Mitigation: one call of `add` with both documents, which the store adds as a whole.
- An empty amount that is read as 0. Mitigation: only the opening turns an empty text into null, and no code turns it into 0.
- The day check could differ from rule 6 of `src/investments`. Mitigation: the form of step 1 was compared with a full leap-year rule for each day from
  1890 to 9999, with months 00 to 13 and days 00 to 32: no difference. [V] (local run, 2027-01-02) A day that differed would still be refused by
  `createInvestmentDocument`, or give a message, and never be saved wrongly.
- Privacy: a typed text in a message or in the log. Mitigation: messages are fixed texts plus the largest amount, and the log keeps its four fields.
- Security: these are the first forms that write investment entries. Mitigation: the dispatch stands after the checks for session, body and CSRF,
  which do not change. The task has the risk money, so the security pass runs before the merge.
- Moving the reading in `investments.ts` could change the two pages. Mitigation: it is moved without a change, and the tests `investments-*` run after step 3.
- Import cycles: `pages.ts` imports `routes.ts`. Mitigation: `routes.ts` still imports types only, and no file that exists imports
  `investment-forms.ts` but `handler.ts`.
- Lists can be long: one test has 90 072 documents. Mitigation: walk through them, and never spread them into arguments.
- Two requests at the same moment can both be saved. The SPEC accepts this, and nothing stored is lost.
- Use in a current browser is not tested by a program. It stays in the task file under "Before first use", and does not stop the work. What a browser
  sends for a year of two digits is [L]; such a day is refused in every case.

## Open questions
None

## Check commands
Commands in one group do not depend on each other: start them at the same time, as separate calls. The groups run one after the other. Write a test path
without `--`, as `pnpm test <path>`.
- After step 1 and after step 2: `pnpm typecheck` and `pnpm lint`.
- After step 3:
  1. `pnpm typecheck` and `pnpm lint`;
  2. `pnpm test` with the paths of `investments-routes`, `-overview`, `-fund`, `-errors`, `-properties` and `-startup`, and of `exports`, `pages`, `requests`, `access`,
     `forms-pages` and `forms-routes`. The tests that send a form fail until step 4, and so does the one over every route in `investments-routes`.
- After step 4:
  1. `pnpm typecheck` and `pnpm lint`;
  2. `pnpm test` with the paths of the six files `forms-*`, and of `logging` and `investments-routes`;
  3. `pnpm check:fast`.
- Step 5, before `/end-session`, every part of `pnpm check`:
  1. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`;
  2. `pnpm test` by itself, because it already uses several workers and some tests have a time limit;
  3. `pnpm test:tools` and `pnpm test:golden`.
