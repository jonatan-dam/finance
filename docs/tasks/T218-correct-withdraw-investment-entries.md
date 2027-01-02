---
id: T218
title: "Planner web: correct and withdraw investment entries"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#correcting-investments
allow_deps: false
depends_on: [T137, T138, T214, T216, T217]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The user of the app corrects or withdraws an opening, a movement or a value on the local server, from links in the tables of the fund page. A withdrawal is saved only from a page that shows what will no longer count.
Without this a wrong entry stays in every figure of the overview. `src/planner-web/SPEC.md` § Correcting and withdrawing investments (T217) says all of this, with W162 to W171. It builds on the forms and the steps of a POST of T216,
on `createInvestmentDocument` and `readInvestments` of `src/investments` (T138) and on `add` of `investmentEntries` (T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged.

In scope:
- The GET and POST routes of § Correction routes, with their names in the log, and the column "Change" with its two links in the three tables of the fund page.
- The corrections of § Correction fields, filled in with what counts now, and the withdrawal pages of § Withdrawing an entry, with the note about a value of 0 on the day of a sale.
- The documents of § What each correction saves, also a value that moves to another fund or day and needs two documents in one call of `add`.
- The steps of § Saving a correction in their order, and the status, event and text of each failure.
- The criteria W162 to W171, the examples L1 to L24 and the invariants marked T217.
- The approved tests and helpers that § Acceptance criteria › Correcting and withdrawing investments names, and no other.
- The lines that say these forms are not built yet or call them a follow-up: in `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md` and § Out of scope of `src/investments/SPEC.md`.

Not in this task:
- Renaming, withdrawing and bringing back a fund (T219 completes the spec). Nothing of § Draft: renaming, withdrawing and bringing back a fund is built, and no page has a link or a text about it.
- Bringing in a file, a larger request body, and the runbook.
- A list of corrected or withdrawn entries, bringing back a single withdrawn entry, and correcting several entries at once.
- Deleting or rewriting a stored entry. A correction or a withdrawal is a new entry (ADR 0023).
- A change to the rules for entries, to what counts or to how a figure is computed: that is `src/investments`.
- A change to what the forms of T216 do.
- A new script, config option, dependency or field of `PlannerWebDeps`, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
L1 to L24 are in `src/planner-web/SPEC.md` § Synthetic examples. § Acceptance criteria › Correcting and withdrawing investments there names the approved tests and helpers that must change.

- [ ] W162 Routes: each case of L1 to L3 gives the stated status, route and event, with the security headers. For none of them is `add` called,
      and a 401 has no name, amount or day in it. `RouteName` has the four new names, and `index.ts` exports nothing new.
- [ ] W163 Forms: the GET of each correction has exactly the stated fields in their order, filled in as L4 says, with the options, note,
      title, button and link, and `revision` is the number of stored documents. No GET calls `add` or `today`.
- [ ] W164 Saving: L5 to L9 give one call of `add` with exactly the stated documents, 303 and the stated `location`, and the pages of the funds
      then have the stated figures.
- [ ] W165 A value that is moved: L10 and L11 save both documents with one call of `add`, or nothing with the stated message.
- [ ] W166 Withdrawing: the pages of L12 and L13 have exactly the stated lines and notes, and no field but the hidden ones. L14 saves the key
      of the path with null, and the page of the fund then has the stated figures and does not show the entry.
- [ ] W167 Refusals: L15 and L16 give 422 with exactly the stated messages. The form comes back with the typed text and choices, or with
      "Choose a fund" or "Choose a type", and with `revision` as posted. `add` is not called, and the page holds no posted fund or type
      that is no option.
- [ ] W168 Twice and changed: L17 to L23 give the stated status, and only the stated documents are added.
- [ ] W169 Order and errors: a POST for which several steps hold gets the answer of the first one (L24). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once, and `today` once
      exactly when it reaches step 7. With a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W170 Links and markup: each row of the three tables has the two links in its last column, to the paths of its own entry, also with amounts
      that are too large. W16 holds for every new page, and none has a `script`. A name, a day and an amount with `<>&"'` appear only as
      entities, in an option too. No log entry holds an id, a kind, a name, an amount or a day.
- [ ] W171 Property tests (fast-check) check every invariant marked T217 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with corrections and withdrawals, also of funds, among the stored documents.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 5 steps of `docs/tasks/T218-plan.md` are finished.
- **Done:** steps 1 to 4 in `T218: share the messages, the reading of fields and the making of documents between forms` and
  `T218: correct and withdraw investment entries`. Step 5 (all checks and both searches) needed no fix in the code.
- **Next step:** the review and the security pass. Outside the AI sandbox, run `pnpm check` once in full.
- **Failing checks:** `pnpm check` as one command does not pass inside the AI sandbox, so each part was run by itself:
  - `pnpm test`: 21247 tests pass, 9 fail. All 9 are B11 and B14 in `src/actual-sync`, which `docs/STATUS.md` § Known limits names for the sandbox.
  - `pnpm format:check`: one error, permission denied on `.mcp.json`. That file is a placeholder of the sandbox and is not tracked. No formatting
    error was reported, and the same check on `src`, `tests`, `config`, `data` and `package.json` passes.
  - Pass: `pnpm typecheck`, `pnpm lint`, `pnpm test:tools` (474 tests), `pnpm test:golden` (11 tests), `pnpm fixtures:check`, `pnpm secrets:scan`, `pnpm public:check`.
- **Searches of step 5:** this phase changed no test, helper, fixture, SPEC, `CLAUDE.md`, `package.json` or `client-files.ts`. No page has a link or a text about
  renaming, withdrawing or bringing back a fund.
- **Files changed:** in `src/planner-web/`: `investment-messages.ts`, `investment-correction-pages.ts`, `investment-corrections.ts` (new), `investment-input.ts`,
  `investment-entries.ts`, `investment-form-pages.ts`, `investment-forms.ts`, `investment-pages.ts`, `routes.ts`, `types.ts`, `scenarios.ts`, `handler.ts`;
  also `docs/STATUS.md` and this file.
- **Done before, in the tests phase:** tests for W162 to W171. Commit: `T218: hand-off tests`. New files in `src/planner-web/`:
  - `planner-web.corrections-routes.test.ts`: W162 (L1 to L3).
  - `planner-web.corrections-pages.test.ts`: W163 (L4), the pages of W166 (L12, L13), W170.
  - `planner-web.corrections-saving.test.ts`: W164 (L5 to L9), W165 (L10, L11), the saving of W166 (L14), W168 (L17 to L23).
  - `planner-web.corrections-refusals.test.ts`: W167 (L15, L16), W169 (L24, errors of the store, `today`).
  - `planner-web.corrections-properties.test.ts`: W171, every invariant marked T217.
  - Amended as the SPEC names them, and no other approved test: `planner-web.logging.test.ts`, `planner-web.investments-routes.test.ts` (also the four names of `RouteName` for W162), `planner-web.forms-pages.test.ts`,
    `planner-web.investments-fund.test.ts`, `planner-web.investments-errors.test.ts`, `planner-web.investments-properties.test.ts`, `planner-web.forms-saving.test.ts`, and `LoggedRoute` and `tour` in `tests/helpers/planner-web.ts`.
  - "`index.ts` exports nothing new" is checked by the unchanged `planner-web.exports.test.ts`.
- Proof: 435 tests in 12 files pass with the throwaway implementation. Shown to fail: 221 on the stubs, 9 on 7 deliberate faults, 0 by the type check only. Not checked (names that existed before): 205.
- **No stub was committed:** the section adds no function to the public API. The four names of `RouteName` are left to the implementation, because `src/planner-web/scenarios.ts` has a table over the route names, so adding them alone breaks the type check.
- Hint for the shell: the guard refuses a command with `>` or `=>` in its text, and compound commands with background jobs need an approval that nobody can give. Start independent checks as separate calls.

## Before first use
- "Manual check for T217" in `src/planner-web/SPEC.md`: correct and withdraw an entry of each kind in a current browser with `pnpm finance:demo`, which has invented entries only.

## Decisions and assumptions (with labels)
Decided in the plan phase, in an unattended run:
- The messages, the reading of a day with an amount, and the making of documents move to functions that both kinds of form use, so that the rules for
  amounts exist once. What the forms of T216 do does not change. [U]
- The comparisons for a correction are functions of their own, because those of T216 are wrong for a document with null and for a movement that
  is stored already. [V] (`src/planner-web/investment-entries.ts`)

Decided in the spec phase, in an unattended run:
- No criterion, example, invariant, route, status or text of a page changed. All names and numbers in the list of approved tests fit the tests of 2027-01-02, and no other approved test reads the last column or all links of a fund page. [V]
  (read in `src/planner-web/*.test.ts` and `tests/helpers/`)
- The SPEC now says that `m1` and `m2` in L1 to L24 only stand for the ids of the two purchases. The documents that the test helpers already have use other ids. [U]
- The lines now say "built by T218" before the code is there, as T216 did, because a later phase does not change the SPEC. They are right once this task is merged. [U]
- The task stays whole: 10 criteria are within the limit of 12. [V]

Decided before this phase:
- T217 settled the section with ten criteria for one code task, so the spec phase here only checks that it still fits the code and copies W162 to W171. [V] (`src/planner-web/SPEC.md` § Acceptance criteria › Correcting and withdrawing
  investments)
- The risk is money, because corrected amounts are read and stored. The forms also write, so the security pass that ADR 0023 asks for is needed too. [V] (`src/planner-web/SPEC.md` § Out of scope)
- The entries do not need the forms for funds, so this task can be merged on its own. [V] (`src/planner-web/SPEC.md` § Correcting and withdrawing investments)
- No decision of the owner is needed: no new port, host, secret, dependency or config option, and nothing stored is deleted or changed. [V] (same section)
