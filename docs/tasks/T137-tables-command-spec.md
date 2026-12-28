---
id: T137
title: "Tables command: download the withholding tables (spec)"
module: tables-command
type: spec-only
risk: security
spec: src/tables-command/SPEC.md#tables-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-28
source: roadmap G11
---
## Goal
Create `src/tables-command/SPEC.md` and `src/tables-command/CLAUDE.md` for the command with which the user of the app downloads the published withholding tables of
the income year in the config. It reads the config and the facts, builds a `PinnedTablesSource` from the facts `tax.text_tables.<year>.*`, calls
`fetchWithholdingTables` (`src/store/SPEC.md` § Withholding tables) once with the directory `store.tables_dir`, prints one line and gives an exit code. That function
exists and checks the pinned sizes and checksums, but nothing in the app calls it. Roadmap G11 asks for the command. No code.

In scope:
- The function behind the command, with everything from the process injected, `fetch` included: the order of a start, the arguments, the output, a message for
  each kind of `TablesError`, the exit codes, and the values for the time limit and the number of redirects. At most 12 acceptance criteria, with invariants and
  synthetic examples.
- What happens when the config has no `store.tables_dir`, when the tax card is a percentage card, when a fact of the year is missing, unknown or malformed, when a
  valid file is already there, and when the directory is in this repository.
- How the pinned values are read from the facts. `src/planner-web/run.ts` has an internal function for this (`pinnedSource`), which another module may not import. The section
  decides on one place for it, and whether the page then uses that place too.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function (T138), and the entry file with its script
  and the check by hand.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built: `src/store`,
  `src/tax`, `src/facts` and `src/planner-web`.

Not in this task:
- Code, and any change to the rules of `fetchWithholdingTables` or `loadWithholdingTables`.
- The steps of the entry file. A follow-up task writes that section, as for the backup command (T120).
- The pinned values of another income year. They are facts, and a change to them needs no code.
- Downloading at startup of the page or by a timer, deleting the files of old years, and `pnpm golden:fetch`.
- The projection itself (T136).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- "One command downloads the withholding tables with a pinned checksum" is part of the goal, and the approved § Withholding tables describes the download from the
  publisher's address. So the host is no new decision. [V] (read in `docs/ROADMAP.md`, G11, and `src/store/SPEC.md`)
- A module of its own, because the command is a composition root like `src/backup-command` and needs `config`, `facts` and `store` together. `src/store` may not import
  `src/facts`. [V] (read in `src/store/CLAUDE.md`)
- The command needs no secret and does not open the encrypted store, so it does not import `src/secret-refs`. [U]
- The year is `tax.income_year` of the config. Any argument is refused without being repeated, as in the backup command. [U]
- A config without `store.tables_dir` is refused with a fixed message and never gives a silent 0. [U]
- Exit codes: 0 when the file is there and valid, whether it was downloaded or already present; 1 when the command was refused before the download or ended by an
  exception; 2 when `fetchWithholdingTables` gave an error. [U]
- Output holds only fixed texts, the year, the kind and reason of an error, sizes and an HTTP status. No path, except in the lines about the config, as in the
  backup command. [U]
- Only the entry file gives the function the real `fetch`. Tests use an invented answer and never the network. [U]
- Only the tables for 2026 are pinned today. For another year the command says that no values are pinned, and downloads nothing. [V] (ids in `data/facts.json`)
- The reuse terms of the tables are unknown [?] (fact `tax.text_tables.reuse_terms`). Each user of the app downloads the file from the publisher into a private directory,
  and it is never committed or passed on.
- The risk is security: the command makes a network call and writes a file. [U]
