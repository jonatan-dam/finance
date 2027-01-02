---
id: T215
title: "Planner web: forms for investment entries (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#investment-forms
allow_deps: false
depends_on: [T137, T138, T141, T214]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
Add a section § Investment forms to `src/planner-web/SPEC.md`: the forms with which the user of the app enters holdings, purchases, sales, payouts and current values by hand, and corrects or withdraws them. Roadmap G12
asks for entry by hand, and § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md` both name this spec as the next piece after the overview page (T214). Each entry is checked by
`createInvestmentDocument` (`src/investments/SPEC.md` § Entry rules, T138) and saved with `add` of `investmentEntries` (`src/store/SPEC.md` § Investment entries, T137). ADR 0010, ADR 0013 and ADR 0023 hold unchanged. No code.

In scope:
- The routes of the forms, with their own paths below `/investments` that no fund id can equal, their names in the log, and the links to them from the two pages of § Investments.
- A form for each entry: a new fund with its name and group, an opening with or without an amount, a purchase, a sale, a payout and a value.
- A sale in full: one form that saves the sale and the value of 0 on the same day, in one step.
- Correcting and withdrawing each kind of entry by the table in `src/investments/SPEC.md` § Stored documents, also a wrong day or fund of a value, which needs two documents. What the user sees before a withdrawal is saved, and how
  a withdrawn fund can be brought back or why it cannot.
- The order of the checks on a POST, with those for the body and CSRF (§ Request pipeline), and the status, the event and the text of each failure: every `InvestmentInputError`, stored entries that are not valid, and a store
  that gives an error. A refused form comes back with the typed text, and a message names the field and the rule, never the value.
- How amounts and days are typed and read. An amount that is not clear is refused, never guessed.
- Who makes the random ids, and why the same form sent twice changes nothing, as `src/investments/SPEC.md` § What an entry is asks. Also what happens when the entries changed between showing a form and saving it.
- Where the current day in `sync.timezone` comes from for the rule on a day in the future, and how a test sets it.
- The approved tests that must change, by name, and the rules in `src/planner-web/CLAUDE.md` that change, among them the one that the investment pages only show.
- Acceptance criteria, invariants and synthetic examples. With more than 12 criteria the section divides the building into tasks of at most 12 each: entering first, then correcting and withdrawing.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built, and the matching lines in `src/investments/SPEC.md`.

Not in this task:
- Code, and any change to the rules for entries, to what counts or to how a figure is computed.
- Bringing in a file, a larger request body, and the runbook: these are later pieces.
- Deleting or rewriting a stored entry. A correction or a withdrawal is a new entry (ADR 0023).
- Prices or names from outside, advice, tax and units.
- Any write to Actual Budget, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- This spec waits for T214, because the forms stand on or are linked from its pages, and both change the same SPEC and the same approved tests. [U]
- The code of the forms gets its task files once this spec is approved, because the spec decides how many tasks it takes. [U]
- The forms work without scripts, as ADR 0013 asks of every page. No new script is planned. [U]
- No decision of the owner is needed: ADR 0023 already lets the page save these entries through the store, and there is no new host, port, secret or dependency. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
- The risk is money, because amounts are read and stored. The forms also write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
