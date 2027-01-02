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
This task has no code. One follow-up task builds the section, which is about entries only. The funds are a draft without criteria (see Decisions). L1 to L24 are in `src/planner-web/SPEC.md` § Synthetic examples, and § Acceptance criteria › Correcting and
withdrawing investments there names the approved tests and helpers that the task changes.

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
- **Phase and state:** merge gate: status written as merged
- **Done:** first session: the draft is checked against the code and the tests after T216, completed, and moved to § Correcting and withdrawing investments (anchor `correcting-investments`). Second session, after the runner refused 17
  criteria: that section now has the entries only, with 10 criteria. The funds are in § Draft: renaming, withdrawing and bringing back a fund, at the end of the SPEC, without criteria. Commits: `T217: hand-off spec` (two).
- **Next step:** the spec gate. After the merge, task files for the `Follow-up task:` lines in § Out of scope of `src/planner-web/SPEC.md`, in their order: the code for entries, then the spec for funds.
- **Failing checks:** none known. No test was run: only text changed. The examples were worked out by hand and not run.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

## Before first use
- "Manual check for T217" in `src/planner-web/SPEC.md`, once the forms are built.

## Decisions and assumptions (with labels)
Decided in the spec phase, in an unattended run:
- This task keeps the entries only (W162 to W171). Entries and funds together had 17 criteria, and the runner accepts at most 12 in one task. So the parts of § Goal about a fund (name, withdrawing, bringing back, the list of withdrawn
  funds) are not finished here: they are a draft that is not approved, and two follow-up tasks (spec, then code) are listed in § Out of scope of the SPEC. The entries do not need them. [U]
- The draft for funds keeps the texts and the examples L25 to L40 as they were worked out. Its seven criteria were taken out, as T215 did with its draft; the spec that completes it writes them, with numbers after the last one. [U]
- Faults of the draft that the check against the code and the entry rules showed, and that are repaired [V] (read in `src/planner-web/investment-entries.ts`, `investment-forms.ts` and `src/investments/SPEC.md`):
  - The draft answered an old withdrawal page as saved when nothing counted for its key. A movement that was corrected to a fund that was withdrawn later also counts nowhere, but it was not withdrawn. Now the newest stored
    document for the key must have null (L21).
  - A refused correction of an entry that no longer counts had no kind for its title and note. Such a form, and one whose entry was changed meanwhile, now gets 409 at once (L19, L20; L37 of the draft for funds).
  - Step 9 of § Saving would have refused each correction of an opening, because one counts already. It is now only for a value that is moved to another fund or day.
  - Rule 7 of the entry rules also refuses null for a value with a day after today. The withdrawal then comes back with the message about the day (L16).
- A value with a day after today can only be withdrawn when that day has come. Passing another day than the current one would get around the rule, and changing the rule is not in this task. It needs a clock that was ahead. [U]
- A refused form with a fund or type that is no option never selects another one, and a `select` has `autocomplete="off"`, so that a browser does not keep an older choice unseen. [U]
- In the draft for funds: an entry that is added for a fund after its withdrawal page was opened does not stop the withdrawal. Nothing is lost: the entry comes back with the fund. [U]
- The withdrawal page shows an opening without an amount as `Amount: not entered`. The draft gave no text for it. [U]
- The examples have new numbers: L1 to L24 for the entries, L25 to L40 in the draft for funds. Those of the draft were never approved, and no test uses them. [V]
- The `spec:` line of this file has the new anchor, as the goal asks. [V]

Decided before this phase:
- This spec waits for T216, because the draft builds on its steps and names tests that it writes, and both change the same SPEC. [U]
- The rules, texts and examples of the draft are the starting point, and are kept unless the check against the code shows a fault. They were never approved. [U]
- The code gets its task file once this spec is approved, because the spec decides how many tasks it takes. The file with entries and the runbook come after that, in the order of § Out of scope. [U]
- The risk is money, because corrected amounts are read and stored. The forms also write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already says that a correction or withdrawal is a new entry, and that nothing stored is deleted. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
