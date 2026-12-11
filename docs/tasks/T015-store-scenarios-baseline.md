---
id: T015
title: Store scenario documents and baseline reader
module: store
type: feature
risk: security
spec: src/store/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-11
---
## Goal

Implement in `src/store` the two ports that `src/planner-web/SPEC.md` (§ Local server, T007) defines:

- a `ScenarioRepository`: list, get, create, update and remove opaque scenario documents with a
  revision (1 on create, +1 per update), refusing a stale revision with `revision-conflict`. Each
  call is atomic, and the documents are encrypted at rest like other store data;
- a `BaselineSource`: read and parse a plain JSON file at a resolved path, giving `missing`,
  `unreadable` or `invalid-json`. It never writes or creates the file.

Store may not import `planner` or `planner-web`, so it returns objects of the same shape
(structural types). Starts after store's Encryption section is specified.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Depends on the store Encryption spec, still TBD [?].
- Error messages and logs hold ids and counts only, never document contents.
- Tests use temporary directories or databases with synthetic data only.
