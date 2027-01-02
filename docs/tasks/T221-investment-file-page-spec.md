---
id: T221
title: "Planner web: bring in a file with investment entries (spec)"
module: planner-web
type: spec-only
risk: money
spec: src/planner-web/SPEC.md#investment-file
allow_deps: false
depends_on: [T137, T140, T216, T218, T219, T220]
paths: []
created: 2027-01-02
source: roadmap G12
---
## Goal
Add a section § Investment file, with the anchor `investment-file`, to `src/planner-web/SPEC.md`: how the user of the app brings in a file with investment entries on the local server, sees what it would add, and saves it. Roadmap G12 asks for
entry by hand or from a file, and § Out of scope of `src/planner-web/SPEC.md` and of `src/investments/SPEC.md` both name this piece as the next one after the forms for funds (T220). The reading of the file is built: `readInvestmentFile`
(`src/investments/SPEC.md` § File, T140) checks the whole file and stores nothing. What is missing is the way from the browser to that function and on to `add` of `investmentEntries` (`src/store/SPEC.md` § Investment entries, T137). No code.

In scope:
- How the file reaches the server. A request body may have 65 536 bytes today and must be form-encoded, while a file may have `MAX_FILE_BYTES` (262 144), and encoding makes it longer. The section chooses a way, says what it does without
  scripts, and gives the limit for the body on exactly the routes that need it. Every other route keeps its limit.
- What the chosen way does to the bytes of the file: its encoding, a byte order mark and the ends of lines, so that the rules of § Form of the file still hold.
- The routes with their names in the log, their place in § Request pipeline, and the link to them from the overview.
- The page that shows the result before anything is saved: the names of the new funds, the new entries, and the rows that are skipped with their reason. Also a file that adds nothing.
- The text for each `InvestmentFileError` and each `InvestmentRowRule`, with line numbers and never anything else from the file, and what the page shows when very many rows are wrong.
- Saving after the user agrees, with one call of `add`. The file is read again with the documents of that moment, and only what was shown is saved: how the server knows what was shown, where the file is in between, and what the user sees
  when the result has changed.
- The steps of each POST as one complete order, with the status, event and text of each failure: stored entries that are not valid, and a store that gives an error. Also the same file sent twice, and an old page sent again.
- Who makes the random ids and where the current day comes from, as in § Investment forms.
- Acceptance criteria with new numbers after the last one in the SPEC, at most 12 for each code task, invariants, and synthetic examples worked out by hand. If the building needs more than 12 criteria, the section divides it into tasks that
  can each be merged on their own.
- The approved tests and helpers that the building task must change, by name, compared with the code and the tests as T220 left them.
- The matching text in `src/planner-web/CLAUDE.md`, and § Out of scope of both specs with a `Follow-up task:` line for each later piece in the order in which they must be built, the runbook last.

Not in this task:
- Code, and any change to the format of the file, to its rules or to what `readInvestmentFile` gives. If a rule there does not fit, the spec names the change and its reason.
- A change to what the forms of T216, T218 and T220 do.
- Correcting or withdrawing an entry, renaming a fund or naming a group through a file, and writing a file with entries.
- Statements of a bank or broker, spreadsheet files such as `.xlsx`, and prices or names from outside (ADR 0023).
- The runbook: a later piece, which also says how a spreadsheet writes such a file.
- A new dependency, and any change to the access token, the sessions, the security headers or the address on which the page listens.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- This spec waits for T220, because both change the same SPEC, the overview page and the same helpers, and the list of approved tests must fit the tests that T220 leaves. [U]
- The code gets its task files once this spec is approved, because the spec decides how many tasks it takes. The runbook comes after the code, because it describes the finished page. [U]
- The file works without scripts, as ADR 0013 asks of every page. [U]
- The content of the file is private, like every entry: it is not written to disk in plain text and not to a log. [U]
- The risk is money, because amounts are read and stored. The routes take larger bodies and write, so the tasks that build them need the security pass that ADR 0023 asks for. [U]
- No decision of the owner is needed to write this spec: ADR 0023 already lets the user enter data from a file of the app's own format and lets the page save it through the store. If the chosen way would change what ADR 0010 or ADR 0013
  decides, or need a dependency, the spec phase takes another way or asks the owner. [V] (`docs/adr/0023-investment-overview-entered-data.md`)
