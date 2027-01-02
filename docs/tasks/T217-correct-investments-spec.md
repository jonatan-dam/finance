---
id: T217
title: "Planner web: correct and withdraw investments (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#correcting-investments
allow_deps: false
depends_on: [T215, T216]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
Complete § Draft: correcting and withdrawing investment entries of `src/planner-web/SPEC.md` into a section that can be approved and built: the forms with which the user of the app corrects or withdraws an entry, and withdraws a fund
or brings it back. T215 left it as a draft without criteria, and § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md` both name this spec as the next piece after entering (T216). Without it a wrong entry stays in
every figure of the overview. It builds on § Investment forms, whose rules hold here too, and on the table in `src/investments/SPEC.md` § Stored documents. No code.

In scope:
- The draft checked against the code and tests as T216 left them, and then moved to its place after § Investment forms, without the mark "not approved". The anchor of the section and every reference to the draft follow.
- The routes and their names in the log, the links on the fund page and the overview, and the list of withdrawn funds.
- The fields of each correction, with what counts now filled in, and the page that shows what will no longer count before a withdrawal is saved.
- What each form saves, also a value that belongs to another day or fund and then needs two documents in one call of `add`.
- The steps of a POST as one complete order, with the additions of the draft to § Saving, and the status, event and text of each failure.
- The same form sent twice, an old page sent again, and an entry or fund that changed or was withdrawn in between.
- Bringing back a fund, also when another fund has its name by now, and which of its entries then count.
- Acceptance criteria, at most 12 for each code task, with new numbers after the last one in the SPEC. Invariants, and synthetic examples worked out by hand, from L1 to L22 of the draft. If the building needs more than 12 criteria, the
  section divides it into tasks that can each be merged on their own.
- The approved tests and helpers that the building task must change, by name, among them those that T216 wrote.
- The matching text in `src/planner-web/CLAUDE.md`, and § Out of scope of both specs with a `Follow-up task:` line for each later piece in the order in which they must be built.

Not in this task:
- Code, and any change to the rules for entries, to what counts or to how a figure is computed.
- A change to what entering does (W151 to W161). If a rule there does not fit, the spec names the change and its reason.
- Deleting or rewriting a stored entry. A correction or a withdrawal is a new entry (ADR 0023).
- A list of corrected or withdrawn entries, bringing back a single withdrawn entry, and correcting several entries at once.
- Bringing in a file, a larger request body, and the runbook: these are later pieces.
- Any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
This task has no code. Two follow-up tasks build the section: the entries first (10 criteria), then the funds (7 criteria). L1 to L40 are in `src/planner-web/SPEC.md` § Synthetic examples, and § Acceptance criteria › Correcting and
withdrawing investments there names the approved tests and helpers that each task changes.

The first task, the entries:
- [ ] W162 Routes: each case of L1 to L3 gives the stated status, route and event, with the security headers. For none of them is `add` called,
      and a 401 has no name, amount or day in it. `RouteName` has the four names of the entries, and `index.ts` exports nothing new.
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
- [ ] W171 Property tests (fast-check) check every invariant marked "T217, entries" or "T217, entries and funds" in § Invariants for the routes
      of the entries, over lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals among the stored documents.

The second task, the funds:
- [ ] W172 Routes: each case of L25 gives the stated status, route and event, with the security headers. For none of them is `add` called,
      and a 401 has no name or group in it. `RouteName` has the four names of the funds, and `index.ts` exports nothing new.
- [ ] W173 Name and group: the forms of L26 have exactly the stated fields, filled in, with the note, title, button, line and link. L27 saves
      exactly the stated document with one call of `add`, and every entry of the fund counts as before. No GET calls `add` or `today`.
- [ ] W174 Withdrawing: the pages of L28 have exactly the stated lines and note. L29 saves the fund with null and leads to `/investments`,
      where the fund is in no figure, and its page is 404.
- [ ] W175 Bringing back: L30 to L33 give the stated part "Withdrawn funds", documents, entries and messages.
- [ ] W176 Refused, twice and changed: L34 to L39 give the stated status and message, and only the stated documents are added. The form
      comes back with the typed text and `revision` as posted.
- [ ] W177 Order, errors, links and markup: L40, each kind of `RepositoryError` from `list` and from `add`, and `stored-invalid` give the answer
      of the first step that holds. The fund page has the two links right after the line with the group, also with amounts that are too
      large. "Withdrawn funds" is there exactly when a fund is withdrawn. W16 holds for every new page, and none has a `script`. A name and a
      group with `<>&"'` appear only as entities, in "Withdrawn funds" too. No log entry holds an id, a name or a group.
- [ ] W178 Property tests (fast-check) check every invariant marked "T217, funds" or "T217, entries and funds" in § Invariants for the routes of
      the funds, over lists of 0 to 40 documents for 1 to 5 funds, with withdrawn funds and withdrawn entries among them.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, ready for the spec gate.
- **Done:** the draft is checked against the code and the tests after T216, completed, and moved to § Correcting and withdrawing investments (anchor `correcting-investments`), with criteria, invariants, examples and the approved
  tests that change. Commit: `T217: hand-off spec`.
- **Next step:** the spec gate. After the merge, a task file for each of the two `Follow-up task:` lines in § Out of scope of `src/planner-web/SPEC.md`, the entries first.
- **Failing checks:** none known. No test was run: only text changed. The examples were worked out by hand and not run.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Decided in the spec phase, in an unattended run:
- The building is two tasks: the entries (W162 to W171), then the funds (W172 to W178). Together they have 17 criteria, and each part can be merged on its own. [U]
- Faults of the draft that the check against the code and the entry rules showed, and that are repaired [V] (read in `src/planner-web/investment-entries.ts`, `investment-forms.ts` and `src/investments/SPEC.md`):
  - The draft answered an old withdrawal page as saved when nothing counted for its key. A movement that was corrected to a fund that was withdrawn later also counts nowhere, but it was not withdrawn. Now the newest stored
    document for the key must have null (L21).
  - A refused correction of an entry that no longer counts had no kind for its title and note. Such a form, and one whose entry was changed meanwhile, now gets 409 at once (L19, L20, L37).
  - Step 9 of § Saving would have refused each correction of an opening, because one counts already. It is now only for a value that is moved to another fund or day.
  - Rule 7 of the entry rules also refuses null for a value with a day after today. The withdrawal then comes back with the message about the day (L16).
- A value with a day after today can only be withdrawn when that day has come. Passing another day than the current one would get around the rule, and changing the rule is not in this task. It needs a clock that was ahead. [U]
- A refused form with a fund or type that is no option never selects another one, and a `select` has `autocomplete="off"`, so that a browser does not keep an older choice unseen. [U]
- An entry that is added for a fund after its withdrawal page was opened does not stop the withdrawal. Nothing is lost: the entry comes back with the fund. [U]
- The withdrawal page shows an opening without an amount as `Amount: not entered`. The draft gave no text for it. [U]
- The examples have new numbers, L1 to L40, grouped by task. Those of the draft were never approved, and no test uses them. [V]
- The `spec:` line of this file has the new anchor, as the goal asks. [V]

Decided before this phase:
- This spec waits for T216, because the draft builds on its steps and names tests that it writes, and both change the same SPEC. [U]
- The rules, texts and examples of the draft are the starting point, and are kept unless the check against the code shows a fault. They were never approved. [U]
- The code gets its task file once this spec is approved, because the spec decides how many tasks it takes. The file with entries and the runbook come after that, in the order of § Out of scope. [U]
- The risk is money, because corrected amounts are read and stored. The forms also write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already says that a correction or withdrawal is a new entry, and that nothing stored is deleted. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
