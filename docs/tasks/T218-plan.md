# Plan: T218 Planner web: correct and withdraw investment entries

Source: `src/planner-web/SPEC.md` § Correcting and withdrawing investments (T217), W162 to W171, L1 to L24 and the invariants marked T217. Three new
files in `src/planner-web` hold the messages that both kinds of form share, the new pages, and the steps of a request. The rest is small changes in
files that exist. No dependency, config option, host, secret, stored form or field of `PlannerWebDeps` is added. Nothing of § Draft is built.

Approved tests, frozen: every `*.test.ts` in `src/planner-web` and everything in `tests/helpers`.

State at plan time [V] (local run, 2027-01-02): `pnpm typecheck` passes. In `src/planner-web` 221 tests in 10 files fail, as many as the proof in the
task file says, and 2148 pass.

What the code builds on [V] (read there):
- `createInvestmentDocument` checks the ids, the type, the amount and the day, then the day after today, then whether the fund counts. So it gives the
  order of the messages by itself. It checks the type of a movement at run time, and refuses a null for a value with a day after today.
- `countsAlready` is false for every document with null, and `changedSince` also finds a movement that was stored before the form was opened. Both are
  right for entering and wrong for a correction, so the corrections get functions of their own and these two stay as they are.
- `anotherCounts` is step 10 as it is, for the second document of a value that is moved.
- `matchRoute` joins the methods of a path for `Allow` and names its first route, so each GET route stands before its POST route.
- The W1 test forbids numbers that are values in `data/`, `new Date`, and values from `core` other than its eight.

## Steps (at most 7)
1. Share what both kinds of form need, with no change to what the forms of T216 do: new `investment-messages.ts`, and `investment-input.ts`,
   `investment-entries.ts`, `investment-form-pages.ts`, `investment-forms.ts`. Done when the six files `forms-*` have the same result as before (two
   tests of `forms-pages` fail until step 3).
   - `investment-messages.ts`: move `DAY_UNREAD`, `AMOUNT_UNREAD`, `OPENING_TAKEN`, `DAY_TAKEN` and `refusedEntry` there. `refusedEntry` gets the two new
     messages: `Fund: choose a fund from the list` for `unknown-fund` and the field `id`, and `Type: choose a type from the list` for `type`. That
     replaces its `throw`, for cases that the forms of T216 cannot reach.
   - `investment-input.ts`: two functions that read both fields and give the day and the amount, or a message for each field that cannot be read, that
     of the day first. `readTyped` always gives an amount. `readTypedOpening` gives null for an amount that is empty after `trim`. Two functions, so that
     the type check never lets a null reach a value or a movement, where it would mean a withdrawal. `readDrafts` uses them.
   - `investment-entries.ts`: move the loop of step 6 of § Saving into `documentsFrom(drafts, investments, today)`, which gives the documents or the first
     message.
   - `investment-form-pages.ts`: export the line of one typed `input`, the note of a kind, and the link back. `notSavedPage` takes the fund or null in
     place of the form.
2. Names, comparisons and pages, not yet reachable: `routes.ts`, `investment-entries.ts` and new `investment-correction-pages.ts`. Done when
   `pnpm typecheck` and `pnpm lint` pass; the tests reach this code in steps 3 and 4.
   - `routes.ts`: `EntryName`, which is an opening, a movement with its id, or a value with its day; `storedEntryPath(fundId, name)` and
     `withdrawPath(fundId, name)`.
   - `investment-entries.ts`, `withdrawalOf(fundId, name)`: the draft with null. Its key is the key of the path, so `keyOf` takes a draft.
   - `investment-entries.ts`, `countingEntry(fund, name)`: what counts there, as its kind (`opening`, the type of the movement, or `value`), its day and its
     amount (null only for an opening), or null.
   - `investment-entries.ts`, `isStored(draft, stored)` for step 3, and `isWithdrawn(draft, stored)`: the newest stored document with the key has null.
   - `investment-entries.ts`, `isSaved(document, entries)` for step 8: `isWithdrawn` for a document with null, else `countsAlready`.
   - `investment-entries.ts`, `storedSince(drafts, stored, revision)` for a and b of step 9: `revision` is above the number of stored documents, or a
     document at or after `revision` has one of the keys.
   - `investment-correction-pages.ts`, the correction: message box, `Fund: <name>` only for an opening, the note of the kind that counts now, the note
     about a value of 0, the form, the link back. The fields come from what counts now with `formatAmount`, or from the typed text after a refusal.
   - `investment-correction-pages.ts`, the withdrawal: message box, the three lines, the note, the note about a value of 0, and the form with its button
     only.
   - One function for a `select`, with `autocomplete="off"`, a label around it, and the option "Choose a fund" or "Choose a type" first and selected when the
     posted text is no option. It never writes the posted text. The title, the texts of the types and the notes come from `investment-form-pages.ts`.
   - The note about a value of 0 depends only on what counts now: a sale, and a value of `ZERO` in the same fund on the same day.
3. Routes, the links and the GET: `types.ts`, `routes.ts`, `scenarios.ts`, `handler.ts`, `investment-pages.ts` and new `investment-corrections.ts`. Done when
   `pnpm typecheck` passes and the tests named under § Check commands have the stated result.
   - `types.ts`: four route names, and the comments on `investmentEntries` and on `add` also name T217. `scenarios.ts`: leave the four names out of
     `ScenarioRoute`.
   - `routes.ts`: the four routes, GET and then POST for both paths, with the id form of `FUND` also for the movement and `[0-9]{4}-[0-9]{2}-[0-9]{2}` for
     the day. `RouteMatch` gets `stored: EntryName | null`; `entry` stays for the forms of T216.
   - `investment-corrections.ts`: a guard like `isInvestmentFormRoute`, and one function for the four routes. It takes only `investmentEntries` and
     `today`. GET: `readEntries`, 404 when the fund or the entry does not count there, then the page with the number of stored documents.
   - `handler.ts`: dispatch after the CSRF check, next to `isInvestmentFormRoute`. The pipeline and its order do not change.
   - `investment-pages.ts`: the column "Change" as the last one of the three tables, with the two links and a space between them, also when the column
     "How it counts" is left out.
4. The POST: `investment-corrections.ts`. Done when every test file named in the task's Progress is green. Commit steps 1 to 4.
   - Write the steps 3 to 12 of § Saving a correction in their order, one after the other, each with an early return and its number in a comment.
   - Step 3 uses `isStored`, not `countingEntry`, so that a form that is sent twice gets 303 and not 404.
   - Step 5 is only for a withdrawal, which reads no field but `revision`.
   - Steps 6 and 7 share one function for a refusal. It gives the page of step 9 when the entry does not count there or `storedSince` holds for the
     key of the path alone, else the form again with the posted `revision`.
   - The drafts: an opening takes its fund from the path. A movement keeps the id of the path and takes the posted fund and type as they are, since
     `createInvestmentDocument` checks both. A value with the same fund and day gives one draft, else `withdrawalOf` first and then the value.
   - Call `today` once, after step 6 and before the first document.
   - Step 8 needs `isSaved` for every document. Step 9 uses `storedSince` for every document, and whether the entry counts there.
   - Step 10 is `anotherCounts` for the second document only. Then one call of `add` with all documents.
   - `location` has the posted fund only after step 7 accepted it, and the fund of the path for an opening and a withdrawal.
5. All checks: no new files, only fixes in the files below. Done when every part of `pnpm check` passes, except what `docs/STATUS.md` § Known limits
   names for the AI sandbox.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or file outside the list, and that `client-files.ts` is unchanged.
   - Confirm with a search that no page has a link or a text about renaming, withdrawing or bringing back a fund.
   - Report the result of each part, also of one that fails.

## Files to touch
In `src/planner-web`:
- `investment-messages.ts`: new, the messages of a refused form.
- `investment-correction-pages.ts`: new, the pages that correct and withdraw an entry.
- `investment-corrections.ts`: new, the handler of the four routes and the steps of § Saving a correction.
- `investment-input.ts`: reads the day and the amount of a form together.
- `investment-entries.ts`: the entry that a path names, and whether it is stored, withdrawn, saved or changed; the loop that makes documents.
- `investment-form-pages.ts`: exports the parts that both kinds of page use.
- `investment-forms.ts`: uses the shared parts.
- `investment-pages.ts`: the column "Change".
- `routes.ts`: the four routes, the name of an entry and its two paths.
- `types.ts`: four route names, two comments.
- `scenarios.ts`: four names left out of `ScenarioRoute`.
- `handler.ts`: the dispatch.

Also `docs/tasks/T218-correct-withdraw-investment-entries.md` (Progress) and `docs/STATUS.md`, at `/end-session`.

Not touched: `index.ts`, `investments.ts`, `format.ts`, `limits.ts`, `pages.ts`, `style.ts`, `run.ts`, `demo.ts`, `client/`, `client-files.ts`, `src/investments`, `src/store`,
`data/`, `package.json`, and every test, helper and fixture. The lines in the two SPEC files and in `CLAUDE.md` that called these forms not built were
corrected in the spec phase.

## Acceptance criteria
The test files below are in `src/planner-web` and start with `planner-web.`.

- [ ] W162 Each case of L1 to L3 with status, route, event and security headers, no `add`, a 401 without data, four route names, no new export: met by
      steps 3 and 4, checked by `corrections-routes.test.ts`, `investments-routes.test.ts`, `logging.test.ts` and `exports.test.ts`
- [ ] W163 The fields, options, note, title, button and link of each correction, filled in as L4 says, `revision`, no `add` and no `today`: met by steps 2
      and 3, checked by `corrections-pages.test.ts`
- [ ] W164 L5 to L9: one call of `add` with exactly the stated documents, 303, `location`, and the figures after it: met by steps 2 and 4, checked by
      `corrections-saving.test.ts`
- [ ] W165 L10 and L11: both documents with one call of `add`, or nothing with the message: met by step 4, checked by `corrections-saving.test.ts`
- [ ] W166 The pages of L12 and L13, and L14 with the figures after it: met by steps 2 to 4, checked by `corrections-pages.test.ts` and
      `corrections-saving.test.ts`
- [ ] W167 L15 and L16: the messages, the typed text and choices, `revision` as posted, no `add`, no posted fund or type that is no option: met by
      steps 1, 2 and 4, checked by `corrections-refusals.test.ts`
- [ ] W168 L17 to L23: the same form twice, and entries that changed since: met by steps 2 and 4, checked by `corrections-saving.test.ts`
- [ ] W169 The first step that holds gives the answer (L24), each error of `list` and `add`, `stored-invalid`, one call of `list`, `today` at step 7 only: met
      by steps 3 and 4, checked by `corrections-refusals.test.ts` and `corrections-pages.test.ts`
- [ ] W170 The two links in each row, also with amounts that are too large, W16, no script, entities only, a log without data: met by steps 2 to 4,
      checked by `corrections-pages.test.ts`, `forms-pages.test.ts`, `investments-fund.test.ts` and `investments-errors.test.ts`
- [ ] W171 Every invariant marked T217: met by steps 2 and 4, checked by `corrections-properties.test.ts`

## Risks
- Money: an old page brings back an entry that was withdrawn, or overwrites a newer one. Mitigation: steps 8 and 9 use functions of their own, and
  "withdrawn" always means the newest stored document for the key, never that nothing counts.
- Money: a value that is moved counts twice or is lost. Mitigation: one call of `add` with both documents, which the store adds as a whole.
- Money: an amount that is left out becomes a withdrawal, because null means both in the stored documents. Mitigation: only `readTypedOpening` can
  give null, and only an opening calls it.
- Step 1 changes code that works. Mitigation: it only moves code, and the six files `forms-*` run right after it, before anything new is added.
- A posted fund or type is used before it is checked, in `location` or on the page. Mitigation: `location` is made after step 7, the `select` never writes a
  posted text, and the messages are fixed texts.
- Security: these forms write entries. Mitigation: the dispatch stands after the checks for session, body and CSRF, which do not change. The task
  has the risk money, so the security pass runs before the merge.
- Lists can be long: two tests have 90 072 documents. Mitigation: walk through them, never spread them into arguments, and compare keys only in a POST.
- Import cycles: `routes.ts` still imports types only, and no file that exists imports `investment-corrections.ts` but `handler.ts`.
- Two requests at the same moment can both be saved. The SPEC accepts this, and nothing stored is lost.
- Use in a current browser is not tested by a program. It stays in the task file under "Before first use", and does not stop the work. Whether a
  browser keeps an older choice of a `select` with `autocomplete="off"` is [L].

## Open questions
None

## Check commands
Commands in one group do not depend on each other: start them at the same time, as separate calls. The groups run one after the other. Write a test path
without `--`, as `pnpm test <path>`.
- After step 1: `pnpm typecheck`, `pnpm lint`, and `pnpm test src/planner-web/planner-web.forms-`.
- After step 2: `pnpm typecheck` and `pnpm lint`.
- After step 3:
  1. `pnpm typecheck` and `pnpm lint`;
  2. `pnpm test` with the paths of `investments-fund`, `investments-errors`, `investments-properties`, `forms-pages`, `forms-saving` and `exports`, which are all
     green, and of `corrections-routes` and `corrections-pages`, where only the tests that send a form still fail.
- After step 4:
  1. `pnpm typecheck` and `pnpm lint`;
  2. `pnpm test src/planner-web`, which took about 20 seconds at plan time.
- Step 5, before `/end-session`, every part of `pnpm check`:
  1. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check`;
  2. `pnpm test` by itself, because it already uses several workers and some tests have a time limit;
  3. `pnpm test:tools` and `pnpm test:golden`.
