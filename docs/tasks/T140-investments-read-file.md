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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase has no new rules to write: it copies the criteria of the block that T139 adds, and changes the SPEC only where that block is unclear or contradicts itself. [U]
- Every document that the file gives meets the same rules as one that was entered by hand, so the check of T138 is used again and not written twice. [U]
- Amounts are read with exact text or `src/core` helpers, never through floating point. [V] (`CLAUDE.md`, ADR 0002)
- No package, fact or config field is needed. [U]
- Test files are made in the tests from invented funds and amounts. A fixture file, if there is one, carries the synthetic mark in the way the repository's fixture check asks for. [U]
