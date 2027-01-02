---
id: T219
title: "Planner web: rename, withdraw and bring back funds (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#draft-withdrawing-funds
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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- This spec waits for T218, because the draft uses its steps of a POST and its helpers and names tests that it writes, and both change the same SPEC. [V] (`src/planner-web/SPEC.md` § Out of scope)
- The rules, texts and examples of the draft are the starting point, and are kept unless the check against the code shows a fault. They were never approved. [U]
- The code gets its task file once this spec is approved. The file with entries and the runbook come after that, in the order of § Out of scope. [U]
- The risk is money, because what is withdrawn or brought back changes every total. The forms also write, so the code task needs the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed: ADR 0023 already says that a correction or withdrawal is a new entry, and that nothing stored is deleted. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
