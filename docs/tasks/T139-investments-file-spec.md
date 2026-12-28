---
id: T139
title: "Investments: format of a file with entries (spec)"
module: investments
type: spec-only
risk: money
spec: src/investments/SPEC.md#file
allow_deps: false
depends_on: [T138]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Add a section § File to `src/investments/SPEC.md`: one simple text format of the app's own, in which the user of the app can enter holdings, purchases, sales, payouts and current values,
and the pure function that checks such a file and makes the documents to store. Roadmap G12 asks for entry by hand or from a file, and ADR 0023 allows a file of the app's own format only. The
section uses the documents and the rules of § Entries (built by T138) as they are. No code.

In scope:
- The form of the file, with an invented example: encoding, header, the separator between fields, line ends, empty lines, and how a fund, a kind of entry, a day and an amount are written. An
  amount that can be read in two ways is refused and never guessed.
- Limits on the size of the file and on the number of rows, as named technical constants.
- A wrong row: which rules a row must meet and in which order they are checked. A file is accepted as a whole or not at all. An error names the row and the rule, and never repeats a value.
- How a fund in the file is matched to a stored one, what a name that no fund has means, and what happens when two funds have the same name.
- A file that is given twice, a file with entries that are already stored, two equal purchases on one day, and a row that differs from the entry that counts. Also a row with an entry that the user
  corrected or withdrew since.
- The result: the documents in the order in which they are added, and what a caller needs to show the user before anything is saved (new funds, new entries, rows that add nothing).
- The function's signature. The bytes, the stored documents, today's date and a source of new ids are arguments. Which wrong arguments throw.
- At most 12 acceptance criteria in a block of their own, with invariants and synthetic examples. IV1 to IV12 stay; what the block changes in IV1 (the list of exports) is said in the new block.
- § Purpose, § Out of scope and `src/investments/CLAUDE.md` brought in line: the T138 line is done, and the lines for the file name T139 and T140.

Not in this task:
- Code, and any change to the rules, types or figures of § Entries and § Overview.
- How a file reaches the server, the size of a request body, and the texts and forms of the page (follow-up tasks of `src/planner-web`).
- The format of a named bank, broker or other app, and spreadsheet files such as `.xlsx`.
- Writing a file with entries, and correcting or withdrawing an entry through a file.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The proposals for this section are in `docs/tasks/T136-investments-spec.md`, under "Proposals for the follow-up spec of the file". They are a starting point, and this task settles each of them. [U]
- A full earlier draft of § File, with 12 criteria and examples, is in commit 596a747 (`git show 596a747:src/investments/SPEC.md`). It was never approved. When the commit is not there, the proposals are
  enough. [V] (read on 2026-12-28)
- The draft is from before T138. § Entries got clearer rules since, for example on the order of ids and on thrown errors, so the draft is checked against the SPEC of today. [V] (`docs/tasks/T138-investments-entries-overview.md`)
- The module stays pure and imports the index file of `core` only. To read text from bytes needs no package. [U]
- A file only adds entries, as every other way to enter them does. Nothing stored is deleted or rewritten. [V] (ADR 0023)
- Names, days and amounts are private, so an error holds the line number and the rule only. [V] (`src/investments/CLAUDE.md`)
- No new fact and no config field: the limits are technical. [U]
- The risk is money: a row that is read wrongly gives a wrong amount. [V]
