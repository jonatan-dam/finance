---
id: T138
title: "Investments: check the entries and compute the overview"
module: investments
type: feature
risk: money
spec: src/investments/SPEC.md#overview
allow_deps: false
depends_on: [T136]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Build the first block of criteria of `src/investments/SPEC.md` (T136): § Entries and § Overview. Afterwards the module makes a checked document from what the user of the app enters, reads the stored
documents back, picks the entries that count, and computes for each fund and in total what was paid in, the value, its day, the gain or loss, and how the value is divided. All functions are
pure: the documents and today's date are arguments. The page of roadmap G12 will call them; nothing calls them yet.

In scope:
- The exports, types and error kinds that the first block names, in `src/investments/index.ts`.
- Tests with the synthetic examples of the SPEC, and a property test for each invariant of the block.

Not in this task:
- Reading a file with entries (the second block of criteria, a later task).
- The store part (T137), the page and any config field.
- Prices from outside, advice, tax on a gain, and any change to `src/core`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase has no new rules to write: it copies the criteria of the first block, and changes the SPEC only where the block is unclear or contradicts itself. [U]
- It does not need T137: the stored documents come in as a list of unknown JSON values, in the order in which they were added. [U]
- Amounts use `Money` of `src/core`, and shares use its exact helpers with the rounding that the SPEC names. No floating point. [V] (`CLAUDE.md`, ADR 0002)
- What cannot be computed is a result with a reason, never 0 and never an exception. [U]
- No package, fact or config field is needed. [U]
