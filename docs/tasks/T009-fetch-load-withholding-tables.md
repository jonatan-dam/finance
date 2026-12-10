---
id: T009
title: Fetch and load the withholding tables for the running app
module: store
type: feature
risk: security
spec: src/store/SPEC.md#withholding-tables
allow_deps: false
paths: []
created: 2026-12-09
---
## Goal

The running app downloads Skatteetaten's text-format withholding tables for an income year and
verifies them against a pinned SHA-256. It stores them in the instance's private data directory,
outside this repository, and loads them at startup so they can be passed to `withholdingRules`
(T003). A missing file or a checksum mismatch gives a typed error, never a silent fallback. The
tables are never committed.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)

- Follow-up to T003 (see `src/tax/SPEC.md` § Out of scope); depends on T003's
  `parseWithholdingTables` and `withholdingRules` [decision].
- Module `store`: it is the only module that writes to disk, and `src/tax` stays free of I/O
  [decision, owner asked for a recommendation].
- `store` may not import `facts` or `tax`. The caller passes the table URL (fact
  `tax.text_tables.<year>.url`) and the pinned checksum in; where the wiring lives is a question for
  the spec phase [U].
- Where the pinned checksum for the running app lives (instance config or `data/`) is undecided
  [U]; the golden-test pin in `tests/golden/sources.json` is for tests only.
- Reuse terms of the text tables are unknown [?] (fact `tax.text_tables.reuse_terms`), so the
  tables are fetched, never committed or vendored.
- Whether the tables are stored as fetched (zip) or as extracted text, and whether they are
  encrypted at rest (store invariant), is undecided [U]. Extraction uses `node:zlib`; no new
  dependency.
- Risk `security` (network fetch, checksum pinning, private storage); the amounts come from the
  T003 lookup [decision].
