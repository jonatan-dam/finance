---
id: T158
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
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function (T159), and the entry file with its script
  and the check by hand.
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be built: `src/store`,
  `src/tax`, `src/facts` and `src/planner-web`.

Not in this task:
- Code, and any change to the rules of `fetchWithholdingTables` or `loadWithholdingTables`.
- The steps of the entry file. A follow-up task writes that section, as for the backup command (T120).
- The pinned values of another income year. They are facts, and a change to them needs no code.
- Downloading at startup of the page or by a timer, deleting the files of old years, and `pnpm golden:fetch`.
- The projection itself (T157).

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/tables-command/SPEC.md` § Acceptance criteria. This task has no code; T159, which builds the function, meets the criteria.

- [ ] WT1 Exports, imports, no global `process`, `fetch`, timer or clock, and no new dependency.
- [ ] WT2 `pinnedTables` in `src/facts` with its examples; the planner page uses it, and the approved tests of W43 pass unchanged.
- [ ] WT3 Every argument is refused with 1 and never repeated, before the config is read.
- [ ] WT4 No config, a config that is not valid, and a config without `store.tables_dir` are refused with 1, with either kind of tax card.
- [ ] WT5 A tables directory that is the repository or lies inside it is refused before the facts; one beside or above it is not.
- [ ] WT6 A facts file that cannot be read, and a pinned value that is missing, unknown or malformed, are refused with 1; the first cause is reported.
- [ ] WT7 A download gives 0, one line and one new file, which `loadWithholdingTables` reads and `parseWithholdingTables` parses.
- [ ] WT8 A valid file gives 0 without a request; a stored file that is not valid is downloaded again.
- [ ] WT9 The fixed line for every kind of `TablesError`, with `more` for a size that is not a safe integer.
- [ ] WT10 Each error that can be brought about gives 2 with its line, and the tables directory is unchanged.
- [ ] WT11 `fetchWithholdingTables` is called once with exactly the stated arguments; the command never rejects; no line holds a marker or a checksum.
- [ ] WT12 The examples E1 to E12 and a property test for each invariant.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the SPEC and `CLAUDE.md` of `src/tables-command` (WT1 to WT12, invariants, examples E1 to E12); § Pinned tables in `src/facts/SPEC.md`; matching
  references in the specs of `src/planner-web`, `src/store` and `src/tax`. Commit: `T158: hand-off spec`.
- **Next step:** the spec gate. After the merge T159 builds the function and `pinnedTables`, and moves the planner page to it. The entry file with its script has no
  task yet: the last `Follow-up task:` line in `src/tables-command/SPEC.md` § Out of scope.
- **Failing checks:** none. Run: `pnpm check:fast` (types pass, no test is affected), `lint`, `format:check`, `fixtures:check`, `secrets:scan` and
  `public:check`. The full test suite and the golden tests were not run: only text changed.
- **Files changed:** `src/tables-command/SPEC.md`, `src/tables-command/CLAUDE.md`, `src/facts/SPEC.md`, `src/facts/CLAUDE.md`, `src/planner-web/SPEC.md`,
  `src/store/SPEC.md`, `src/tax/SPEC.md`, `docs/STATUS.md`, this file.

## Before first use
- Once the entry file of the tables command exists, its check by hand. The follow-up task for the entry file writes the steps.

Follow-up task: Tables command: entry file, script and check by hand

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

Decided in the spec phase, without an interview:
- The proposed answers above are used, with the refinements that follow. [U]
- The one place that reads the pinned values is `pinnedTables` in `src/facts`. The command and the page both import that module already, and approved tests fix
  the exact list of exports of `src/tax`, so a place there would change them. [V] (read in `src/tax/withholding.exports.test.ts`)
- The page uses `pinnedTables` too, with the same rules and messages, so the two can never disagree about the same facts. T159 makes the change. [U]
- The error of `pinnedTables` names the first fact that is missing, unknown or malformed, and the command shows that id. Fact ids are public. [U]
- A value that can be read but is wrong, such as an address with `http:`, is left to `src/store`: `invalid-source`, exit code 2, without a request. [U]
- The order of the refusals is arguments, config, no directory, directory in the repository, facts, pinned values. [U]
- The kind of tax card has no effect: an income in the planner's baseline can have a table card of its own. A user of the app who needs no tables leaves
  `store.tables_dir` out. [U]
- A tables directory inside the repository is refused, because the reuse terms are unknown and `.gitignore` names no such file. The comparison is that of the
  backup command, as text; a symbolic link is not seen. [U]
- The time limit is 120 seconds for the whole download, and at most 3 redirects are followed, on the same host only. Both are constants of the module. [U]
- Facts that cannot be read give the fixed line of the loan command, without the path of the file. [U]
- A checksum is never printed, and `<actual>` of a size is `more` when a header gives a number that is not a safe integer. [U]
- 12 criteria, so no split: the function and the entry file are already separate tasks. [U]
- No ADR, no new fact and no new config option. [U]
