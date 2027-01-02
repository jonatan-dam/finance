---
id: T216
title: "Planner web: enter investments by hand"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#investment-forms
allow_deps: false
depends_on: [T137, T138, T214, T215]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
The user of the app enters funds, holdings, purchases, sales, payouts and current values by hand on the local server. Each form has a page of its own, linked from the two investment pages, and one form saves a sale in full together
with its value of 0. `src/planner-web/SPEC.md` § Investment forms (T215) says all of this, with W151 to W161. It builds on the two pages of T214, on `createInvestmentDocument` and `readInvestments` of
`src/investments` (T138) and on `add` of `investmentEntries` (T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged.

In scope:
- The GET and POST routes of § Form routes, with their names in the log and the links from the overview and the fund page.
- The seven forms with their fields, notes and hidden fields, and the ids that the server makes.
- Reading the typed days and amounts, the steps of § Saving in their order, and the answer and text of each failure.
- The function `today` in `PlannerWebDeps`, which `run.ts` passes.
- The criteria W151 to W161, the examples K1 to K23 and the invariants marked T215.
- The approved tests and helpers that § Acceptance criteria › Investment forms names, and no other.
- The lines that say these forms are not built yet or call them a follow-up: in `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md` and § Out of scope of `src/investments/SPEC.md`.

Not in this task:
- Correcting, withdrawing and bringing back entries (T217 completes the spec). Nothing of § Draft: correcting and withdrawing investment entries is built, and no page has a link or a text about it.
- Bringing in a file, a larger request body, and the runbook.
- A change to the rules for entries or to how a figure is computed: that is `src/investments`.
- A change to `parseMoneyInput` or to the forms of the scenarios.
- A new script, config option or dependency, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
K1 to K23 and the tables "Amounts in a form" and "Days in a form" are examples in `src/planner-web/SPEC.md`. § Acceptance criteria › Investment forms there names the approved tests and helpers that must change.

- [ ] W151 `PlannerWebDeps` requires `today`, `RouteName` has the four names, and `index.ts` exports nothing new. The handler calls `today`
      once for each POST that reaches step 6, and never otherwise. With `runPlannerWeb` and `io.now` at 2030-06-30T21:59:59.999Z and
      `sync.timezone` `Europe/Oslo`, an entry for 2030-07-01 is refused, and 1 ms later it is saved and is there after a new start. With
      a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W152 Routes: each case of K1 gives the stated status, route and event, with the security headers. For none of them is `add` called, and a
      401 has no name, amount or day in it.
- [ ] W153 Forms: the GET of each of the seven forms has exactly the stated fields, empty, with the note, title, button and link, and
      `revision` is the number of stored documents. Two GETs give two different ids of 32 hex characters, from `randomBytes(16)`. No GET
      calls `add`.
- [ ] W154 Saving: K2 to K9 give one call of `add` with exactly the stated documents, 303 and the stated `location`.
- [ ] W155 Reading: each text of the tables "Amounts in a form" and "Days in a form" is saved as stated or gives 422 with the stated message.
- [ ] W156 Refusals: K10 to K17 give 422 with exactly the stated messages. The form comes back with the typed text, and `revision` and the id
      as posted. `add` is not called, and no message holds what was typed.
- [ ] W157 A sale in full: K9 saves both documents with one call of `add`, and the fund page then has the value `0,00 kr` of that day. With
      another value than 0 for the day nothing is saved (K16), and with 0 for the day both documents are saved.
- [ ] W158 Twice and changed: K18 to K22 give the stated status, and the stated documents are added.
- [ ] W159 Order and errors: a POST for which several steps hold gets the answer of the first one (K23). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once.
- [ ] W160 Links and markup: the overview and the fund page have exactly the stated links in the stated places, also without a fund and with
      amounts that are too large, and "Opening holding" only when no opening counts. W16 holds for every new page, and none has a `script`.
      A name, a group, a day and an amount with `<>&"'` appear only as entities. No log entry holds an id, a kind, a name, an amount or a day.
- [ ] W161 Property tests (fast-check) check every invariant marked T215 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with corrections and withdrawals among the stored documents.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done. All 5 steps of the plan are built, and W151 to W161 are met by the approved tests.
- **Done (implement), commit `T216: build the forms for entering investments`:** the seven forms, their four routes, the steps of § Saving, the links on the two pages, and `today` from `run.ts`.
- **Next step:** the review, the security pass and the merge gate.
- **Failing checks:** every part of `pnpm check` was run by itself. Typecheck, lint, tools, golden, fixtures, secrets and public check pass, and so do all tests in `src/planner-web`. Two parts fail in the AI sandbox only:
  `pnpm test` has 9 failures, all in B11 and B14 of `src/actual-sync` (§ Known limits of `docs/STATUS.md`), and `pnpm format:check` cannot read a placeholder that the sandbox puts at `.mcp.json`. `biome ci src tests docs` passes.
- **Files changed in the implement phase:** in `src/planner-web`: `investment-input.ts`, `investment-entries.ts`, `investment-form-pages.ts` and `investment-forms.ts` (new), `handler.ts`, `investment-pages.ts`, `investments.ts`, `limits.ts`, `routes.ts`, `run.ts`,
  `scenarios.ts`, `types.ts`; `docs/STATUS.md`, this file.

Plan phase:
- **Done (plan), commit `T216: hand-off plan`:** `docs/tasks/T216-plan.md`, 5 steps, without open questions.
- **Files changed in the plan phase:** `docs/tasks/T216-plan.md`, `docs/STATUS.md`, this file.

Tests phase:
- **Done (tests), commit `T216: hand-off tests`:**
  - `planner-web.forms-routes.test.ts`: W151 (the constants, and when `today` is called) and W152 (K1).
  - `planner-web.forms-pages.test.ts`: W153 and W160.
  - `planner-web.forms-saving.test.ts`: W154 (K2 to K9), W155 (both tables), W157 and W158 (K18 to K22).
  - `planner-web.forms-refusals.test.ts`: W156 (K10 to K17) and W159 (K23, the order of the steps, the errors of the store).
  - `planner-web.forms-startup.test.ts`: W151 with `runPlannerWeb`.
  - `planner-web.forms-properties.test.ts`: W161, every invariant marked T215.
  - `tests/helpers/planner-web-forms.ts` (new): paths, texts and checks of the forms. `tests/helpers/planner-web.ts`: `today`, the four routes in `tour`, and `addFailure` and `added` of `MemoryInvestments`.
  - Approved tests changed as the SPEC names them: `planner-web.logging.test.ts`, `planner-web.investments-routes.test.ts` (the types of W151 are there) and `planner-web.investments-errors.test.ts`.
- **Proof:** 329 tests in 9 files pass with the throwaway implementation. Shown to fail: 257 on the stubs, 9 on 1 deliberate fault. Not checked (names that existed before): 63.
- **Files changed in the tests phase:** the test files and helpers above, `docs/STATUS.md`, this file.

Spec phase:
- **Done:** § Investment forms compared with the code and the tests after T214; it fits, with the few additions named under Decisions. W151 to W161 are copied here unchanged. The lines that called the forms not built or a
  follow-up now name T216. Commit: `T216: hand-off spec`.
- **Files changed in the spec phase:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Decided in the implement phase, in an unattended run:
- The form turns a group that is empty after `trim` into null before `createInvestmentDocument`, which refuses an empty group (`src/investments/SPEC.md` § Entry rules, rule 3). Any other group goes on as typed. [V] (read there)
- Steps 1 to 4 of the plan are one commit, as the plan says. They were written together, so the checks after the separate steps were run once, after step 4. [V]

Decided in the plan phase, in an unattended run:
- The day check is a strict pattern, a text comparison with `EARLIEST_ENTRY_DAY`, and `Date.UTC` of the day below that of the first day of the next month. It equals a full leap-year rule for each day from 1890 to 9999,
  also for days and months that do not exist. [V] (local run, 2027-01-02)
- The forms get four files of their own, and share with the two pages only the reading of the entries in `investments.ts`. [U]
- The links on the fund page stand in a list under a heading of the same level as "Entries". The SPEC gives no level. [U]

Decided in the tests phase, in an unattended run:
- `types.ts` has no stub for `today` and the four route names: with them `run.ts` and `scenarios.ts` no longer compile, and this phase may not change those. A type check inside a test requires both, so the implementation adds them. [U]
- The W118 test over every route has a new name, because `tour` now saves two entries and "add is never called" was no longer true. It requires `add` for exactly those two requests. [U]
- "The button and link" of W153 is read as: one button "Save", and no link on the page but the stated one. [U]

Decided in the spec phase, in an unattended run:
- No criterion, example, invariant, route, status or text of a page changed. All names and numbers in the list of approved tests fit the tests of 2027-01-02. [V] (read in `src/planner-web/*.test.ts` and `tests/helpers/`)
- The SPEC now says that this module needs its own check for a valid calendar date. `src/investments` exports none, and an approved test lets only `run.ts` import `day.ts` (`planner-web.stored-properties.test.ts`). The W1
  tests rule out `new Date` and the number 4. A comparison with `Date.UTC` gave the same answer as `isDay` for the years 1900 to 9999, in a trial with days at the ends of months. The plan chooses the form. [U]
- The labels of the fields are `Name`, `Group`, `Day` and `Amount`, as in the messages. The SPEC asked for a label but did not give its text. [U]
- `MemoryInvestments` in `tests/helpers/planner-web.ts` may get an error for `add` alone and keep the documents of each call, because W154 and W159 need both and today one error stops `list` too. [U]
- W118 says that `list` is called for no other request than those of the two pages. § Existing rules that change now says that the form routes call it too; that followed from § Saving already. [U]

Decided before this phase:
- The spec phase copies W151 to W161 from § Investment forms, which was approved with T215. It changes the SPEC only where a name or number no longer fits the code. [U]
- One task for all seven forms: they share the routes, the steps of a POST and the messages, and 11 criteria are within the limit of 12. [U]
- The risk is money, because amounts are read and stored. The forms also write, so the task needs the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already lets the page save these entries through the store, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)

## Before first use
- "Manual check for T215" in `src/planner-web/SPEC.md`, in a current browser with `pnpm finance:demo`.
- Enter own figures only when correcting and withdrawing is built too.
