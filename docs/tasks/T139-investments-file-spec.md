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
From `src/investments/SPEC.md` § Acceptance criteria › File (T140). This task has no code: T140 meets them. The names FF, FU, FM and FV are the synthetic examples there.

- [ ] IF1 Exports: `src/investments/index.ts` also exports the function `readInvestmentFile`, the constants `MAX_FILE_BYTES` (262 144) and `MAX_FILE_ROWS` (2 000), and the types `InvestmentRowRule`,
      `InvestmentFileError` and `InvestmentFileResult`, with exactly the signatures of § File, and nothing else. The import rules of IV1 hold.
- [ ] IF2 The example: FF1 gives the stated 7 documents in the stated order, each with exactly the keys of its type, the two new funds and no skipped row. `newId` was called 4 times.
- [ ] IF3 Form: each variant of FF2 gives the result of FF1.
- [ ] IF4 Files that are refused as a whole: FF3 to FF9 give the stated error, in the order of the table. A file of exactly `MAX_FILE_BYTES` bytes and one with exactly `MAX_FILE_ROWS` rows are accepted.
- [ ] IF5 Wrong rows: each row of the table "One wrong row" gives `rows` with only that line number and the stated rule. FF10 gives each wrong row once, by line number, and `newId` is not called.
- [ ] IF6 Amounts: each text of the table "Amounts" gives the stated amount in øre or the rule `amount`.
- [ ] IF7 Which fund: FU1 to FU9 give the stated fund, new fund or rule.
- [ ] IF8 The same file twice: FF11 gives no documents and no new funds, and every row as `stored`. FF12 gives only the entry of the added row.
- [ ] IF9 Movements that are stored already: FM1 to FM8 give the stated new and skipped rows.
- [ ] IF10 Openings and values that are stored already: FV1 to FV9 give the stated result.
- [ ] IF11 No leak and wrong arguments: for every refused file of the examples the error has no key but `kind`, `rows`, `row` and `rule`. Each case of "Thrown errors" of § File throws a `TypeError` with
      a message that holds none of the values. No argument is changed, and frozen `documents` are accepted.
- [ ] IF12 Property tests (fast-check) check every invariant of § Invariants › File, over files of 1 to 40 rows for 1 to 5 funds and stored lists of 0 to 40 documents, with corrections, withdrawals and
      renamed funds.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** `src/investments/SPEC.md` has § File: signature, form, limits, rules for the file and for a row, matching of funds, entries that are stored already, result and thrown errors; IF1 to IF12,
  invariants and examples; § Purpose, § Config options, § Out of scope and § Open questions in line. Three lines in `src/investments/CLAUDE.md`. Commit: `T139: hand-off spec`.
- **Next step:** the spec gate. Then T140 builds § File.
- **Failing checks:** `pnpm format:check` reports one unreadable placeholder file of the AI sandbox (`.mcp.json`), and nothing in the repository's own files. `pnpm public:check` and `pnpm secrets:scan` pass.
  Types, lint and tests were not run: no code changed.
- **Files changed:** `src/investments/SPEC.md`, `src/investments/CLAUDE.md`, `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- The form of the draft stays: UTF-8, `;` between the fields, a fixed header, days as `YYYY-MM-DD`, a comma or a point for decimals, no separator for thousands, no quotes. [U]
- The limits of the draft stay: 262 144 bytes and 2 000 rows. [U]
- New against the draft: the rule `former-fund`. In the draft a file that was given again after its fund was renamed or withdrawn made a new fund, and every entry was counted twice. Now such a row is
  refused, and the user writes the new name or makes the fund by hand. [U]
- Changed against the draft: `quote` is checked before `columns`, because a `;` between quotes gives too many fields, and the quote is then the cause that helps the user. [U]
- A name that no fund ever had makes a new fund, so that a first file works without preparation. The caller shows the names first, because a misspelt name does the same. [U]
- Two funds that count with the same name refuse the row. The app does not choose one. [U]
- A file never replaces an entry that counts and never brings back one that was corrected or withdrawn. An opening or a value that differs refuses the file; equal movements are counted. [U]
- A movement that differs from a stored one is new, because a movement has no key in the file. The caller shows the new entries. [U]
- An empty amount is allowed for an opening only, and means "not known". It is never 0. [U]
- An opening or a value that stands twice in a file refuses it, also when both are equal. [U]
- The caller reads the file again when it saves, because entries can be stored in between. What the user sees then is for the task that brings a file into the page. [U]
- IV1 to IV12 keep their text. The new block says which exports are added to IV1 and which approved test gets them. T140 changes that test in its tests phase. [V] (read in
  `src/investments/investments.exports.test.ts`)
- 12 criteria, so the task is not split. [U]
- The examples were worked out by hand from the rules. No program checked them: the guard refused a throwaway calculation in this role, and it was not tried in another way. The tests of T140 are the first
  run. [U]
