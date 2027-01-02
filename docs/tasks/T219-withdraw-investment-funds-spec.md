---
id: T219
title: "Planner web: rename, withdraw and bring back funds (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#withdrawing-funds
allow_deps: false
depends_on: [T217, T218]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
Complete § Draft: renaming, withdrawing and bringing back a fund of `src/planner-web/SPEC.md` into a section that can be approved and built: the forms with which the user of the app changes the name or the group of a fund, withdraws
a fund, and brings a withdrawn fund back. T217 left it as a draft without criteria, and § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md` both name this spec as the next piece after correcting entries (T218).
Without it a fund that was entered by mistake, or with a wrong name or group, stays so in the overview and in how the value is divided. It builds on § Correcting and withdrawing investments, whose rules hold here too. No code.

In scope:
- The draft checked against the code and tests as T218 left them, and then moved to its place after § Correcting and withdrawing investments, without the mark "not approved". The anchor of the section and every reference to the draft
  follow.
- The routes and their names in the log, the two links on the fund page, and the part "Withdrawn funds" of the overview.
- The fields of each form with what counts now filled in, and the page that shows how many entries will no longer count before a fund is withdrawn.
- The steps of a POST as one complete order, and the status, event and text of each failure.
- The same form sent twice, an old page sent again, and a fund that was changed, withdrawn or brought back in between.
- Bringing back a fund, also when another fund has its name by now, and which of its entries then count.
- Acceptance criteria, at most 12 for the code task, with new numbers after the last one in the SPEC. They also cover what the last paragraph of the draft lists. Invariants, and synthetic examples worked out by hand, from L25 to L40 of
  the draft.
- The approved tests and helpers that the building task must change, by name, among them those that T218 wrote.
- The matching text in `src/planner-web/CLAUDE.md`, and § Out of scope of both specs with a `Follow-up task:` line for each later piece in the order in which they must be built.

Not in this task:
- Code, and any change to the rules for entries, to what counts or to how a figure is computed.
- A change to what entering (W151 to W161) or correcting an entry (W162 to W171) does. If a rule there does not fit, the spec names the change and its reason.
- Deleting or rewriting a stored fund or entry. A new name, a withdrawal and bringing back are new entries (ADR 0023).
- Joining two funds, or moving all entries of a fund to another one at once.
- Bringing in a file, a larger request body, and the runbook: these are later pieces.
- Any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
This task has no code. One follow-up task builds the section. L25 to L40 are in `src/planner-web/SPEC.md` § Synthetic examples, and § Acceptance criteria › Renaming, withdrawing and bringing back a fund there names the approved tests and
helpers that the task changes.

- [ ] W172 Routes: each case of L25 gives the stated status, route and event, with the security headers. For none of them is `add` called, and a
      401 has no name, group, amount or day in it. `RouteName` has the four new names, and `index.ts` exports nothing new.
- [ ] W173 The forms: each GET of L26 and L28 has exactly the stated fields in their order, filled in as stated, with the title, lines, note,
      button and last link, and `revision` is the number of stored documents. No GET calls `add` or `today`.
- [ ] W174 Renaming: L27 gives one call of `add` with exactly the stated document, 303 and the stated `location`, and both pages then have the
      new name and group and the same figures of the fund as before.
- [ ] W175 Withdrawing: the pages of L28 have the stated number of entries. L29 saves the fund with null, and the overview and the page of the fund are
      then as stated.
- [ ] W176 Withdrawn funds: the part is on the overview exactly when a fund is withdrawn, in the stated place, with the note and the stated
      links in their order (L29 to L31), also when no fund counts and when amounts are too large. A fund that was renamed before it was
      withdrawn has its newest name there.
- [ ] W177 Bringing back: L31, L33 and L39 give the stated documents, entries and figures, and the fund has its old place among the funds.
- [ ] W178 Refusals: L32 and L34 give 422 with exactly the stated message. The form comes back with the typed text, with `revision` as posted
      and with the button and last link that it had. `add` is not called, and no message holds what was typed.
- [ ] W179 Twice and changed: L35 to L39 give the stated status and link, and only the stated documents are added.
- [ ] W180 Order and errors: a POST for which several steps hold gets the answer of the first one (L40). Each kind of `RepositoryError` from
      `list` and from `add`, and `stored-invalid`, gives the stated status, event and text. A POST calls `list` at most once, and `today` once
      exactly when it reaches step 6. With a `today` that throws, the answer is 500 `internal-error` and `add` is not called.
- [ ] W181 Links and markup: the fund page has the two links in the stated place, also with amounts that are too large. W16 holds for every new
      page, and none has a `script`. A name and a group with `<>&"'` appear only as entities, under "Withdrawn funds" too. No log entry
      holds an id, a name or a group.
- [ ] W182 Property tests (fast-check) check every invariant marked T219 in § Invariants, over lists of 0 to 40 documents for 1 to 5 funds,
      with funds that were renamed, withdrawn and brought back among the stored documents.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** the draft is checked against the code and the tests after T218, completed, and moved to § Renaming, withdrawing and bringing back a fund (anchor `withdrawing-funds`), with W172 to W182, seven invariants and L25 to L40. Commit:
  `T219: hand-off spec`.
- **Next step:** the spec gate. After the merge, a task file for the code: "Planner web: rename, withdraw and bring back funds (code)", the first `Follow-up task:` line for investments in § Out of scope of `src/planner-web/SPEC.md`.
- **Failing checks:** none known. No test was run: only text changed. The examples were worked out by hand and not run.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/investments/SPEC.md`, `docs/STATUS.md`, this file.

## Before first use
- "Manual check for T219" in `src/planner-web/SPEC.md`, once the forms are built.

## Decisions and assumptions (with labels)
Decided in the spec phase, in an unattended run:
- One code task builds the section: 11 criteria are within the limit of 12. [V]
- Changes to the draft that the check against the code and the tests showed [V] (read in `src/planner-web/investment-corrections.ts`, `investment-entries.ts`, `src/investments/entries.ts` and the test files):
  - The draft said that the tests of W170 change. They do not: they read only the cells of the tables and the links "Correct" and "Withdraw". Three tests of `planner-web.forms-pages.test.ts` do change.
  - The steps of a POST are a table of their own with ten steps. The draft listed differences from the table for entries, whose steps about a day and about a moved value never hold for a fund.
  - Two invariants of the draft were too wide. A form sent as it was opened is refused when two funds have one name, and a stored name can have another Unicode form. They now name these conditions.
  - The page that withdraws a fund never comes back with a message, because no rule refuses null for a fund that counts.
- While two funds that count have one name, a change of the group alone is refused too, until one fund gets another name. That follows from the entry rules, which this task does not change. [U]
- An entry that is saved after the page of a withdrawal was opened does not stop the withdrawal. Nothing is lost: the entry comes back with the fund. [U]
- The page "Not saved" and the page for an error of the store keep their texts, which say "entry" for a fund too, as the form for a new fund does. [U]
- "No funds are entered yet." stays the text when there are only withdrawn funds, because an approved test asks for it; the withdrawn funds stand right below. [U]
- The `spec:` line of this file has the new anchor, as the goal asks. [V]

Decided before this phase:
- This spec waits for T218, because the draft uses its steps of a POST and its helpers and names tests that it writes, and both change the same SPEC. [V] (`src/planner-web/SPEC.md` § Out of scope)
- The rules, texts and examples of the draft are the starting point, and are kept unless the check against the code shows a fault. They were never approved. [U]
- The code gets its task file once this spec is approved. The file with entries and the runbook come after that, in the order of § Out of scope. [U]
- The risk is money, because what is withdrawn or brought back changes every total. The forms also write, so the code task needs the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already says that a correction or withdrawal is a new entry, and that nothing stored is deleted. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
