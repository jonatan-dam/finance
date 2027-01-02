---
id: T217
title: "Planner web: correct and withdraw investments (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#draft-correcting-investments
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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- This spec waits for T216, because the draft builds on its steps and names tests that it writes, and both change the same SPEC. [U]
- The rules, texts and examples of the draft are the starting point, and are kept unless the check against the code shows a fault. They were never approved. [U]
- The code gets its task file once this spec is approved, because the spec decides how many tasks it takes. The file with entries and the runbook come after that, in the order of § Out of scope. [U]
- The risk is money, because corrected amounts are read and stored. The forms also write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already says that a correction or withdrawal is a new entry, and that nothing stored is deleted. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
