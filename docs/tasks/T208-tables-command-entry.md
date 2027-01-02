---
id: T208
title: "Tables command: entry file, script and check by hand"
module: tables-command
type: feature
risk: security
spec: src/tables-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T158, T159]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
The user of the app can download the published withholding tables of the income year with `pnpm finance:tables`. The task adds `src/tables-command/main.ts` and that script. The entry file gives
`runTablesCommand` (T159) the parts of the real process, among them the global `fetch`, and ends with its exit code. Roadmap G11 asks for one command that downloads the tables with a pinned checksum, and
`src/tables-command/SPEC.md` § Out of scope names this as the follow-up task.

The spec phase first writes the section "Entry file" with the anchor `entry-file`, with at most 12 criteria:
- The steps, `--disable-sigusr1` (ADR 0017), and the start options and environment variables with which the command refuses to start, among them the variable that switches off the check of certificates.
  The model is `src/import-command/SPEC.md` § Entry file, the other command that uses `fetch`.
- A stop signal in the middle of a download, closed outputs, the longest time until the process ends, and how the command is started.
- How a test starts the program without contacting the publisher or any other machine.
- The check by hand, with the one real download.

Not in this task:
- A change to what the function does or prints (T158, T159), or to `src/store` and `src/facts`.
- The pinned values of another income year: a change to the facts.
- A timer or service for this command, and a download when the page starts.
- A real download by an AI session or a test.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The name of the script is `finance:tables`, because the messages of the function start with `finance tables: `. [U]
- The implementer adds this one script to `package.json` and changes no existing one, as T193 did for `finance:alert`. [U]
- No new outside host: the command asks only for the pinned address in the facts, which T158 specified, and ADR 0008 already decides that the file is fetched with a pinned checksum. No new dependency
  or listening port. [V] (read in this repository)
- The program gets no switch for tests, because such a switch could weaken the check of the address or the certificate. A test can load a module of its own before the program, as in T193. [U]
- No handler for a stop signal is needed: § Effect on the directory says that a stopped command leaves at most a temporary file, never an incomplete file under the final name [L]. The spec
  phase decides. [U]
- The risk is security: the process opens a connection and writes what it gets to disk. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. Only `ok` or the failure word is reported, never a path, address or other real value.
- Do the steps of `src/tables-command/SPEC.md` § Check by hand, once the spec phase has written them, with a test config and a tables directory outside this repository.
