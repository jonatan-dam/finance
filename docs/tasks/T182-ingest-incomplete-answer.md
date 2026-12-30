---
id: T182
title: "Ingest: an incomplete answer keeps the imported day"
module: ingest
type: feature
risk: money
spec: src/ingest/SPEC.md#incomplete-answer
allow_deps: false
depends_on: [T181]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the first part of the spec of T181, `src/ingest/SPEC.md` § Incomplete answer. Afterwards a route can say that an answer with transactions is not complete. The import then stores what did arrive, leaves
`importedTo` where it is so that the next fetch asks for the same days again, and says so in the outcome of the run. § Incomplete answers of `src/adapters/sb1/SPEC.md` asks for this. The aggregator route keeps its
behaviour, and no route gives an incomplete answer yet: the SB1 route is the next task.

In scope:
- The change to the types and to the import of a stored response that the section describes, with its criteria, examples and a test for each invariant.
- The comment on `FetchBatch.window` in `src/core/types.ts`, as the spec words it. Only this comment changes there.
- The approved tests that the section names, and no other.
- The lines of the SPEC and of `src/ingest/CLAUDE.md` that say that this part is not built yet.

Not in this task:
- The SB1 route itself, the access token, the quota and `overlap_days` (the second part of the spec of T181).
- Showing an incomplete answer in the output of the import command, unless the changed types cannot compile without a line there; then only that line.
- Any change to the due rule, the order of a run, the keys, or the matching of pending to booked items.
- Any change to the form of the stored fetch state or of a stored raw response.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It builds only what T181 approves. When that spec differs from this Goal, the spec holds. [U]
- It does not wait for T180: the tests use a stand-in for a route, so no SB1 parser is needed. [U]
- The stored fetch state needs no new field: `importedTo` only stays as it was, so stored data is not rewritten. [L] The spec of T181 confirms this.
- The risk is money: an imported day that moves too far would leave transactions out for good, and every sum after it would be wrong. [U]
- No new dependency is needed. [L]
