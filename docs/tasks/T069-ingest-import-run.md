---
id: T069
title: "Ingest: import run"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#order-of-a-run
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build `runImport` (`src/ingest/SPEC.md` § Order of a run): one import run over all banks and accounts, one at a time and
in the order given. For each account it deletes old raw responses, imports what an earlier run left, decides whether a
fetch is due, saves the attempt before the first request, stores the raw response before anything is parsed, and imports
it with `importStored`. The daily limit, pauses after a rate limit and expired consents always hold, and a crash or an
overlapping run never gives an extra attempt, a lost response or a duplicate.

In scope: F7 to F10, F12 to F16, F18 to F22, and the part of F25 with the examples X1 to X6. F11 and F17 must also hold
in a run.

Not in this task:
- The consent command, the import command with its composition root, and reading stored records in the push command.
- Alerts, the balance check (reconcile), and a route for the SB1 adapter.
- Repairing a stored state that is not valid.
- Changes to the store, to config, or to the merged due rule, fetch window, aggregator route, import of a stored
  response, and dedup and pending-to-booked rules.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Risk is security: the task controls when requests are sent and handles raw bank responses, stored bank data and
  consent ids. It passes amounts on, but calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- The scope is the follow-up task that T068 split off (`src/ingest/SPEC.md` § Out of scope). The merged text of
  § Order of a run is the starting point and is not reopened, except for errors found in the spec phase [U].
- For the spec phase: the SPEC has no criterion yet for what `index.ts` exports after this task. `runImport` adds a name
  to the exported functions that approved tests list (D23, D28), so the spec should say which checks may change, as F28
  and F36 did [L].
