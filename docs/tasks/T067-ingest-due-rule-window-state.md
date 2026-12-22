---
id: T067
title: "Ingest: due rule, fetch window and stored state"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#schedule
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build the first part of `src/ingest/SPEC.md` § Schedule: the pure functions `decideFetch` (may an account be fetched
now, and if not, why) and `fetchWindow` (which days to ask for), the types they need, and the checks on stored data.
`storedRecords` returns the checked records of one account from the store, or an error when a document is invalid
(F1 to F6 and F24). The spec phase also updates the SPEC text on two facts that now have values.

Not in this task:
- The import run and the aggregator route: `runImport`, `createEnableBankingRoute` and F7 to F23 and F25.
- The consent command, the import command, and reading stored records in the push command.
- Changes to the store, to config, or to the approved dedup and pending-to-booked rules.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Scope is F1 to F6 and F24, as `src/ingest/SPEC.md` § Out of scope lists for this follow-up task [V] (repository
  source, 2026-12-22). The merged § Schedule is the starting point and is not reopened, except for errors found in the
  spec phase [U].
- Risk is security: the due rule limits how often bank data is requested, and `storedRecords` reads decrypted bank data
  from the store. Records hold amounts, but this task calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- The store tables (T065) and the config fields (T066) that this part builds on are merged [V] (repository source,
  2026-12-22).
- Text to correct in `src/ingest/SPEC.md`: § Config options and § Open questions still treat
  `enable_banking.rate_limit_pause` and `enable_banking.background_history_depth` as unknown. Both have had a value in
  `data/facts.json` since 2026-12-22 [V]. The code of this task reads neither fact [L].
- For the spec phase to decide [U]:
  - Whether the check of a stored `FetchState` (§ Schedule, "Checks on read") is built here or with the import run. The
    title names stored state, but F24 covers records only and F20 tests an invalid state through the run.
  - Which part of the F25 examples belongs here. R1 to R11 and W1 to W4 test only `decideFetch` and `fetchWindow`; X1
    to X6 need the run.
  - Which names `src/ingest/index.ts` exports now, since § Acceptance criteria amends the export rules of D23 and D28
    for all of § Schedule.
