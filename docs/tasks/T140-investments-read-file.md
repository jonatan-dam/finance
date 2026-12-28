---
id: T140
title: "Investments: read a file with entries"
module: investments
type: feature
risk: money
spec: src/investments/SPEC.md#file
allow_deps: false
depends_on: [T138, T139]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Build § File of `src/investments/SPEC.md` (T139). Afterwards the module checks a whole file of the app's own format against the stored documents, and gives either the documents to add or an error that
names the rows and the rules. It builds on `createInvestmentDocument` and `readInvestments` (T138). The function is pure: the bytes, the stored documents, today's date and the source of new ids are
arguments. The page of roadmap G12 will call it in a later task; nothing calls it yet.

In scope:
- The function, the constants and the types that § File names, added to `src/investments/index.ts`.
- Tests with the synthetic examples of the section, and a property test for each invariant of its block.
- The test of IV1 that lists the exports of the module: it gets the new names in the tests phase, because § File adds to that list.

Not in this task:
- Any change to what § Entries and § Overview give.
- The page, how a file reaches the server, and the store.
- Reading the format of a bank, a broker or a spreadsheet program, and writing a file.

## Acceptance criteria (copied from the approved SPEC section)
From `src/investments/SPEC.md` § Acceptance criteria › File (T140). The names FF, FU, FM and FV are the synthetic examples there.

IV1 to IV12 hold unchanged, with one addition: the exports of IF1 are added to the list in IV1. The approved test that must get them is "exports exactly the three functions, MAX_AMOUNT_ORE and the 14
types" in `src/investments/investments.exports.test.ts`. "Every invariant below" in IV12 means those of § Invariants › Entries and overview.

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
- **Phase and state:** implement phase done: all 6 steps of the plan, without a deviation.
- **Done:** `readInvestmentFile` and its exports. Commits: `T140: form of the file and rules for the whole file`, `T140: rules 1 to 7 for one row`, `T140: what is stored already for a row`,
  `T140: readInvestmentFile, its documents and its exports`. All 618 tests of the module pass. No test, helper, SPEC or `package.json` changed.
- **Next step:** the review of the branch. The counting of movements in `src/investments/file-stored.ts` and `src/investments/file.ts` is the part to read most closely.
- **Failing checks:** `pnpm test`: 9 of 14 948 tests fail, all B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`); that module does not use this one. The other
  parts of `pnpm check` pass. They were run one by one, because `pnpm check` stops at the first part that fails.
- **Files changed:** `src/investments/file-form.ts`, `src/investments/file-row.ts`, `src/investments/file-stored.ts`, `src/investments/file.ts`, `src/investments/index.ts`,
  `src/investments/rules.ts`, this file, `docs/STATUS.md`.

The approved tests, from the tests phase (commit `T140: hand-off tests`):
  - `src/investments/investments.exports.test.ts`: IF1. The approved list of exports got the new names and a new title, as the SPEC asks; the constants and the signatures of § File are two new tests.
    Its other tests are unchanged.
  - `src/investments/file.whole.test.ts`: IF2 (FF1), IF3 (FF2), IF4 (FF3 to FF9, both limits, the order of the table) and IF8 (FF11, FF12).
  - `src/investments/file.rows.test.ts`: IF5 ("One wrong row", FF10, the order of the rules, `repeated`) and IF6 ("Amounts", limits for each kind).
  - `src/investments/file.stored.test.ts`: IF7 (FU1 to FU9), IF9 (FM1 to FM8) and IF10 (FV1 to FV9), each with some more cases that follow from the rules.
  - `src/investments/file.arguments.test.ts`: IF11 (keys of the errors, thrown errors, ids from `newId`, arguments that are not changed).
  - `src/investments/file.properties.test.ts`: IF12, one property for each invariant of § Invariants › File, and one that compares the result with the rule of each generated row.
  - `tests/helpers/investment-files.ts` has the examples of the SPEC, and `tests/helpers/investment-file-lists.ts` the generated files and what the SPEC says of each row.
- Proof: 260 tests in 6 files pass with the throwaway implementation. Shown to fail: 250 on the stubs, 2 on 57 deliberate faults, 8 by the type check only. Not checked (names that existed before): 0.
  Slow (over 1 s): none.

## Decisions and assumptions (with labels)
- The spec phase has no new rules to write: it copies the criteria of the block that T139 adds, and changes the SPEC only where that block is unclear or contradicts itself. [U]
- Every document that the file gives meets the same rules as one that was entered by hand, so the check of T138 is used again and not written twice. [U]
- Amounts are read with exact text or `src/core` helpers, never through floating point. [V] (`CLAUDE.md`, ADR 0002)
- No package, fact or config field is needed. [U]
- Test files are made in the tests from invented funds and amounts. A fixture file, if there is one, carries the synthetic mark in the way the repository's fixture check asks for. [U]

Decided in the spec phase, without an interview:
- The rules of § File stay as T139 wrote them, and so do IF1 to IF12. The section was compared by hand with `entries.ts`, `rules.ts` and `dates.ts` of the module and with `parseMoney`; the examples
  were not run by a program. When a test shows that an example contradicts a rule, that is a question for the SPEC, and the test is not bent to fit. [U]
- A second reading, after the runner refused a spec phase without a change in the SPEC, found three points that a reader could take in two ways. They are now written out:
  - A CR without an LF ends no line, so a file with only CR gives `header` (new variant in FF5). [U]
  - A second byte order mark is white space and is removed with it (new variant in FF2). [V] (follows from `trim` and `TextDecoder`; tried on Node.js 26.13.1 on 2026-12-28)
  - The list need not be read again after each row, although § Entry rules says so for several entries: the rules use only the funds of `current`. For 2 000 rows it would be slow.
    [V] (read in `src/investments/entries.ts` on 2026-12-28)
- 12 criteria, so the task is not split. [U]
- Every text that the form of an amount allows is one that `parseMoney` reads after the comma is made a point, leading zeros included, and its largest one is inside the safe range. So the limit of
  § Limits is checked on an exact amount. [V] (read in `src/core/money.ts` and `src/core/SPEC.md` on 2026-12-28)
- The import rules of IV1 leave room for `TextDecoder`, which is a global and no import. [V] (read in `src/investments/investments.exports.test.ts`)
- The approved exports test keeps its other checks. Only its list of names, its title and, if needed, its signature checks grow with IF1. [U]

Decided in the tests phase:
- The examples stand in a TypeScript helper, like those of T138, and not in a fixture file. All of them are invented. [U]
- The generated files are checked against a small model of rules 6 and 8 to 11 and of § Entries that are stored already, written from the SPEC in the test helper. Rules 1 to 5 and 7 are covered by the
  tables and by one wrong row put into a right file. [U]
- Every example of the SPEC agreed with its rules when it was run; no question for the SPEC came up. [V] (`pnpm test:prove` on 2026-12-28)

Decided in the plan phase:
- The helpers for a text, an id and an amount in `src/investments/rules.ts` get the keyword `export`, for use inside the module only. The other way is a second copy of those rules. [U]
- What counts comes only from the result of `readInvestments`. The stored documents are read only for names, contents and ids that were there before. [U]
- Row rules are checked on their own, because their order differs from that of the entry rules. The documents are then made by `createInvestmentDocument`. [V] (both tables of the SPEC, read on 2026-12-28)
