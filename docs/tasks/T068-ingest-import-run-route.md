---
id: T068
title: "Ingest: import run and aggregator route"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#order-of-a-run
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build the import run of `src/ingest/SPEC.md` § Order of a run: `runImport` goes through the accounts one at a time,
fetches those that are due, stores each raw response before it is parsed, and imports transactions and balances so that
a crash, a second run or a repeated fetch never gives duplicates or exceeds the daily limit. `createEnableBankingRoute`
(§ Aggregator route) connects the run to the aggregator adapter. The task includes the checks on a stored `FetchState`
and raw response, and covers F7 to F23, the rest of F25, and the examples X1 to X6. The spec phase first settles the
size of the task and the two open points listed under Decisions.

Not in this task:
- The consent command, the import command with its composition root, and reading stored records in the push command.
- Alerts, the balance check (reconcile), and a route for the SB1 adapter.
- Changes to the store, to config, to the due rule and fetch window, or to the approved dedup and pending-to-booked
  rules.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Scope is F7 to F23 and the run's part of F25, as `src/ingest/SPEC.md` § Out of scope lists for this follow-up task [V]
  (repository source, 2026-12-22). The merged § Schedule is the starting point and is not reopened, except for errors
  found in the spec phase [U].
- Risk is security: the run requests bank data, limits how often that happens, and stores raw responses and balances.
  It passes amounts on, but calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- Size: 18 criteria (F7 to F23 and F25), above the guide of about 12, so the spec phase proposes a split to the owner
  first. One possible split: `createEnableBankingRoute` (F23) as its own small task, and the run in one or two others.
  F23 alone does not bring the run below 12 [U].
- For the spec phase: the approved boundary test (D18) refuses the text `fetch(` in ingest sources, which
  `BankRoute.fetch` needs. Rename the method or amend the check [V] (repository source, 2026-12-22).
- For the spec phase: the check of a stored `FetchState` should accept `pausedUntil` only in the exact UTC form, because
  `Date` also reads other texts, and a time without a zone as local time, which could end a pause early [V] (checked on
  the local Node.js, 2026-12-22, T067).
- For the spec phase: F28 fixes the list of names that `index.ts` exports, and approved tests check it. The SPEC must
  name the new exports and which approved checks the tests phase may change [L].
