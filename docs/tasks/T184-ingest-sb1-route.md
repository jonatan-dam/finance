---
id: T184
title: "Ingest: route for the SB1 adapter"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#sb1-route
allow_deps: false
depends_on: [T180, T182, T183]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the section on the SB1 route in `src/ingest/SPEC.md`, as T183 approves it. Afterwards `createSb1Route` gives a `BankRoute` with which `runImport` fetches, stores and imports the accounts of a bank with the
adapter `sb1`. It asks for an access token only when a request is about to be sent, and it says when an answer is not complete (§ Incomplete answer, T182). It uses the reader (T177) and the parsers (T180) of
`src/adapters/sb1`. No command makes this route yet: the import command is specified by T185.

In scope:
- `createSb1Route` with its types, exported from `src/ingest/index.ts`.
- The criteria and synthetic examples of the section, and a test for each of its invariants.
- The approved tests that the section names as changing, and no other.
- The lines of the SPEC that say that this part is not built yet.

Not in this task:
- Any change to the aggregator route, the due rule, the order of a run, the import of a stored response, or the form of the stored fetch state.
- Any change to the adapter or the consent command. `src/ingest` does not import the consent command: the access token comes in as a function.
- The import command, the balance check on this route, credit cards and the runbook.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It builds only what T183 approves. When that spec differs from this Goal, the spec holds. [U]
- The tests use stand-ins for the reader and for the access function, the real parsers of the adapter, and a real store in a temporary directory. No request is sent, and every token, id and answer is invented. [U]
- The unknown facts `sb1.personal_client.api.login_scope` and `sb1.personal_client.api.row_limit` do not hold up the code, because their values reach the route only through its caller. [L]
- `src/ingest/CLAUDE.md` already allows the import of `src/adapters/sb1/index.ts`. [V] (read on 2026-12-30)
- The risk is security, because the route holds the access token during a run. The rules for amounts hold too. [U]
- No new dependency is needed. [L]
