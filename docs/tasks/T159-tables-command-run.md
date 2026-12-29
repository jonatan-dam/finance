---
id: T159
title: "Tables command: read the config and the facts and download the tables"
module: tables-command
type: feature
risk: security
spec: src/tables-command/SPEC.md#tables-command
allow_deps: false
depends_on: [T158]
paths: []
created: 2026-12-28
source: roadmap G11
---
## Goal
Build the function behind the tables command, as `src/tables-command/SPEC.md` § Tables command (T158) describes it. It reads the config and the facts, takes the pinned
address, sizes and checksums of the income year from the facts, calls `fetchWithholdingTables` (`src/store/SPEC.md` § Withholding tables) once with the directory from the
config, prints one line and gives an exit code. Everything from the process is injected, `fetch` included, so the tests use a temporary directory, a synthetic zip and
an invented answer. One test reads the downloaded file with `loadWithholdingTables` and parses its text with `parseWithholdingTables`.

Not in this task:
- The entry file, the script in `package.json` and how the command is started: a follow-up task. Until then nothing starts the function.
- Any change to the behaviour of `src/store`, `src/config` or `src/tax`, and to the messages of the page about missing tables.
- A new or changed fact, and the pinned values of another income year.
- A real download, also in a test.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- T158 writes and gets approval for the section and its criteria, so the spec phase here only copies them and corrects lines that say that nothing is built yet. [U]
- If T158 decides on one shared place for reading the pinned values, this task builds it. The page uses it only if T158 says so, and its behaviour stays the same. [U]
- The function and the entry file are separate tasks, as for the backup command (T119, T120), so that each stays within 12 criteria. [U]
- The tests use facts and a zip that are made up for a synthetic year, never the publisher's file or address. [U]
- `src/tax` is imported only by the test that parses the downloaded text, not by the function, unless T158 decides otherwise. [U]
- No new dependency is needed: `fetchWithholdingTables` takes `fetch` as an argument, and Node.js has one. [V] (read in `src/store/SPEC.md` § Withholding tables)
- The risk is security: the function decides from which address a file is downloaded and where it is written. [U]
