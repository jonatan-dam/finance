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
From `src/tables-command/SPEC.md` § Acceptance criteria, whose first paragraph says what "refused", "unchanged" and "wrapper" mean. E1 to E12 are examples there, "every
invariant below" means its § Invariants, and § names without a file are sections there.

- [ ] WT1 `src/tables-command/index.ts` exports exactly `runTablesCommand` and the type `TablesCommandIo`. A test that reads the module's source files (not
      its tests) finds only the imports and names that § Imports and disk allows, and no use of the global `process`, `fetch`, a timer or the
      clock. `package.json` has no new dependency.
- [ ] WT2 `pinnedTables` is exported from `src/facts/index.ts` with its two types and gives every result in the table of `src/facts/SPEC.md` § Synthetic
      examples, Pinned tables. For the repository's own `data/facts.json` and the year 2026 it gives a value. `src/planner-web/run.ts` uses it and has
      no reader of its own: outside `src/facts`, no source file (tests and comments not counted) holds the text `tax.text_tables`. The approved tests of W43 pass unchanged.
- [ ] WT3 Each of these `args` is refused with the message for arguments: `[""]`, `["--help"]`, `["--"]`, `["x", "y"]` and one argument with a marker, which
      is in no line. The result is the same with `FINANCE_CONFIG` unset.
- [ ] WT4 Refused with the message of their cause: an unset `FINANCE_CONFIG`, a config that is not valid, and a valid config without
      `store.tables_dir`. The last one with a table card and with a percentage card, also with a `factsPath` that does not exist.
- [ ] WT5 With `repoDir` `/srv/example-app/repo`, each of these as `store.tables_dir` is refused with the message for the repository, also with a `factsPath` that
      does not exist: `/srv/example-app/repo`, `/srv/example-app/repo/`, `/srv/example-app/repo/tables`, `/srv/example-app/repo/a/b` and
      `/srv//example-app/./repo/tables`. With `repoDir` `/srv/example-app/repo/` the results are the same. `/srv/example-app/repo-tables`,
      `/srv/example-app/repo\tables`, `/srv/example-app/Repo/tables`, `/srv/example-app` and `/` pass this step: with a `factsPath` that does not
      exist, the message is that for the facts.
- [ ] WT6 Refused with `facts: cannot be read`: a missing facts file and one that is not valid. Refused with the message for pinned values: a year without any of
      the six facts, which names the `url` fact; and for each of the six, a facts file in which only that one is left out, and one in which only that
      one has the value "unknown", which names its id. The same for each of the two sizes with the value `1 000`. With two causes of WT3 to WT6, the
      first one in § Order of a command is reported.
- [ ] WT7 With an answer 200 that holds the zip, the command gives 0, exactly the line `downloaded` of § Output on `out` and nothing on `err`. The tables
      directory, also when it did not exist, holds exactly one new file, `withholding-tables-<year>.zip`, with the bytes of the zip. `loadWithholdingTables`
      with the value of `pinnedTables` reads it, and `parseWithholdingTables` parses its text. The result is the same with a percentage card, and a
      file of another year in the directory is unchanged.
- [ ] WT8 A second command after WT7 gives 0 and exactly the line `already present and valid`, `io.fetch` is not called, and the directory is unchanged. When
      one byte of the stored file is changed first, the command downloads it again, gives the line `downloaded`, and the file holds the bytes of the zip.
- [ ] WT9 `tablesErrorLine` gives exactly the text of § Messages for every `kind`, every `field`, both parts and every `reason`, and `more` for an `<actual>` of 2^53
      and of `Infinity`.
- [ ] WT10 A command gives 2, the line of its error on `err` and nothing on `out`, with the tables directory unchanged, both when it is empty and when it holds a file
      of the year that is not valid, for: an answer that is one byte short (`size-mismatch`); one changed byte (`checksum-mismatch`); a zip with two
      entries that has the pinned size and checksum (`bad-zip`); status 404 (`http-status`); a redirect to another host, and a fourth redirect on the
      same host (`redirect-refused`); an `io.fetch` that rejects (`network`); and one that never answers, with fake timers at 120000 ms and not at
      119999 ms (`timeout`). Also, without a call of `io.fetch`: a pinned address with `http:` (`invalid-source`), and the directory `/srv/x\..\y`
      (`invalid-dir`). Also a file that stands where the directory should be, which is unchanged (`write-failed`).
- [ ] WT11 With a wrapper around `fetchWithholdingTables`, a command calls it once, with exactly the arguments of § Order of a command, and not at all when it is
      refused. The command never rejects: when `out` and `err` throw on every call, the code is the same as when they do not, for a download, a refusal
      and an error. When reading `io.args` or `io.env` throws, and when the wrapper throws or rejects, the result is 1 with only `unexpected
      error`. With distinctive markers in the arguments, the exceptions, the pinned address, the headers and body of the answer, the account and bank ids
      and every path but that of the config file, no line of WT3 to WT10 holds a marker or a checksum.
- [ ] WT12 The examples E1 to E12 and a property test for each invariant below pass, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done; all 7 steps of the plan, without deviations.
- **Done:** `T159: one shared reader of the pinned tables values, used by the planner page` (steps 1 and 2) and `T159: tables command, the refusals, the download, its lines
  and exit code` (steps 3 to 6). No test, helper, fixture, SPEC, fact or `package.json` was changed. The approved tests, from the tests phase:
  - `src/facts/facts.pinned-tables.test.ts`: WT2 (the table of examples, the repository's own facts, no reader outside `src/facts`) and the invariants of `pinnedTables`.
  - `src/planner-web/planner-web.startup-pinned.test.ts`: WT2 (the page uses `pinnedTables` and what it gives).
  - `src/tables-command/tables-command.exports.test.ts`: WT1.
  - `src/tables-command/run.refusals.test.ts`: WT3 to WT6, with every pair of causes from two different steps that can occur together.
  - `src/tables-command/run.download.test.ts`: WT7 and WT8, and three redirects that are followed.
  - `src/tables-command/output.test.ts`: WT9.
  - `src/tables-command/run.errors.test.ts`: WT10.
  - `src/tables-command/run.wiring.test.ts`: WT11. That no line holds a marker is checked after every command in all files, by `tests/helpers/tables-command.ts`.
  - `src/tables-command/run.examples.test.ts` (E1 to E12) and `src/tables-command/run.properties.test.ts` (the invariants): WT12.
- Proof: 222 tests in 10 files pass with the throwaway implementation. Shown to fail: 217 on the stubs, 3 on 18 deliberate faults, 2 by the type check only. Not
  checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review and the security pass. For the latter, `src/tables-command/output.ts` builds every line but those of `formatConfigIssues`.
- **Failing checks:** none of this task. `pnpm check` cannot pass as one command in the AI sandbox, so its nine parts were run separately. Pass: `typecheck`, `lint`,
  `test:tools` (474), `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`. Two parts fail there:
  - `test` (in three shards): 9 of 16515 tests fail, all of B11 and B14 in `src/actual-sync`, which `docs/STATUS.md` lists as failing in the sandbox only.
  - `format:check`: one error, on a placeholder file of the sandbox (`.mcp.json`). `pnpm exec biome ci src docs data package.json` passes.
- **Files changed (implement phase):** `src/facts/pinned-tables.ts`, `src/facts/index.ts`, `src/planner-web/run.ts`, `src/tables-command/limits.ts`,
  `src/tables-command/output.ts`, `src/tables-command/repository.ts`, `src/tables-command/start.ts`, `src/tables-command/command.ts`, `src/tables-command/index.ts`,
  `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- T158 writes and gets approval for the section and its criteria, so the spec phase here only copies them and corrects lines that say that nothing is built yet. [U]
- If T158 decides on one shared place for reading the pinned values, this task builds it. The page uses it only if T158 says so, and its behaviour stays the same. [U]
- The function and the entry file are separate tasks, as for the backup command (T119, T120), so that each stays within 12 criteria. [U]
- The tests use facts and a zip that are made up for a synthetic year, never the publisher's file or address. [U]
- `src/tax` is imported only by the test that parses the downloaded text, not by the function, unless T158 decides otherwise. [U]
- No new dependency is needed: `fetchWithholdingTables` takes `fetch` as an argument, and Node.js has one. [V] (read in `src/store/SPEC.md` § Withholding tables)
- The risk is security: the function decides from which address a file is downloaded and where it is written. [U]

Decided in the spec phase, without an interview:
- T158 decided on `pinnedTables` in `src/facts` as the one reader of the pinned values, and that the page uses it. So this task also changes `src/facts` (a new file, its types and
  the index) and `src/planner-web/run.ts`, where `pinnedSource` goes. [V] (read in `src/facts/SPEC.md` § Pinned tables)
- The names, types, error kinds, order of the checks and import rules that the section uses exist in `src/store`, `src/config`, `src/facts` and `src/planner-web/run.ts` as it
  says. Each error of WT10 and E8 to E12 was followed through that code by reading; nothing was run. [L]
- The approved test of the exports of `src/facts` checks that names are there, not that there are no others, so the new export does not change it. [V] (read in
  `src/facts/facts.exports.test.ts`)
- Existing rules and lists that the change makes wrong, searched by the names `pinnedSource`, `pinnedTables`, `allFacts`, `tax.text_tables`, `no-pinned-values` and
  `fetchWithholdingTables` in the specs, the module rules, the ADRs, the runbooks and the tests [V] (read in the repository):
  - `src/planner-web/SPEC.md` § Used from other modules listed `allFacts`, which `run.ts` uses only in `pinnedSource`. The list now has `pinnedTables` in its place.
    `run.ts` then imports neither `allFacts` nor the type `PinnedTablesSource` unless something else there needs it.
  - `src/planner-web/SPEC.md` § Startup, `src/store/SPEC.md` § Out of scope and § Open questions, and `src/tax/SPEC.md` § Out of scope: amended by T158 already.
  - No approved test and no shared helper has to change: the import test of the page allows the whole index of `src/facts` in `run.ts`, and `tests/helpers/startup.ts` uses
    `allFacts` itself to build its facts.
- 12 criteria about one function and its reader of facts, so the task is not split. [U]
- The open questions of the SPEC do not block the function; the recommended answer of each is the behaviour that the SPEC describes. [U]
- No fact, config option, dependency or ADR is added. The host is that of the approved download, and the function gets no real `fetch` in this task, so no decision reserved for the owner
  came up. [U]

Decided in the tests phase:
- "`package.json` has no new dependency" (WT1) has no test of its own, because no change in `src/` could make it fail. The approved test B15
  (`src/actual-sync/create-client.dependency.test.ts`) pins the dependencies, as for the backup and loan commands. [L] (read in the comments of their tests, B15 was not read)
- `tablesErrorLine` has no stub, because `output.ts` is not a file that the tests phase may write. The tests load it by path, as for the backup command. [V] (read in
  `src/backup-command/output.test.ts`)
- When `err` throws, the remaining lines of a message of several lines are still tried. The SPEC says that such an exception is ignored. [U]
- "White space" after the address is what `\s` matches, as in the function that `pinnedTables` replaces. [V] (read in `src/planner-web/run.ts`)

Decided in the plan phase:
- The writer that ignores exceptions and the comparison of directories are written again in this module, as in the backup command, because the SPEC allows imports from only
  four modules. [U]
- The page's warning about missing pinned values stays as it is: the fact id that `pinnedTables` gives is used only by the command. [V] (`src/tables-command/SPEC.md` § The
  pinned values)
