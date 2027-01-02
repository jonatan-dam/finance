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
From `src/tables-command/SPEC.md` § Acceptance criteria, Entry file, which also says how the tests are set up and how they stay on the machine (the start file, the recording fetch, a copy, the test server, the test authority, the half
server, a stand-in). E13 to E20 are in its § Synthetic examples. WT2 to WT12 still hold; the test of WT1 leaves out `main.ts`.

- [ ] TE1 (amends WT1) `src/tables-command/main.ts` exists, exports nothing and is imported by no file. It imports and uses only what § Imports and disk names
      for it. Every other file of the module still meets WT1, and `index.ts` exports no new name. `package.json` has the script `finance:tables` with exactly
      `node --disable-sigusr1 src/tables-command/main.ts`, no other changed script and no new dependency.
- [ ] TE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an empty stdout and
      on stderr only `finance tables: start Node.js with --disable-sigusr1`. This also holds with an argument, without `FINANCE_CONFIG`, with each of the two
      variables of TE3, and in a directory that holds no file of the app but `main.ts`.
- [ ] TE3 With the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty
      text, or with both set, the command gives 1, an empty stdout and on stderr only `finance tables: unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. For
      each of the two variables this also holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
- [ ] TE4 The repository's own `main.ts`, with the recording fetch: an argument, an unset `FINANCE_CONFIG`, a config without `store.tables_dir`, a tables directory
      inside the repository that does not exist, and the year 2100 (E19) each give 1 with the message of § Messages and nothing on stdout. No address is
      recorded, and no directory is made. The year 2026 gives E20: the one recorded address is that of `pinnedTables` for the repository's own facts. A copy
      without `data/facts.json` gives 1 and only `facts: cannot be read`, also when the working directory has a valid `data/facts.json`.
- [ ] TE5 A copy gives E15 and then E16, with one request in all. The file has the bytes of the zip and the mode 0600, and is the only one in the tables
      directory. The request is a `GET` of `/2030/tables.zip` without a body, with the `user-agent` of `src/store`, and nothing in its headers holds the host name
      of the machine, the name of its user, a path of the test or a marker that the test puts in the environment and in the ids of the config.
- [ ] TE6 Each of these gives E17, although the server would send the right zip: the test authority is not known to the copy; the certificate is for another
      name; the certificate has expired. The server has received no request, and the tables directory is unchanged.
- [ ] TE7 With the real `fetch`, a copy follows a redirect to another path of the test server and gives the line of E15. Each of these gives 2 and only the line of
      its error, with the tables directory unchanged: status 404; one changed byte; one byte more than the pinned size, without a `content-length`; a connection
      that the server closes in the middle of the body (`network`); a port on which nothing listens (`network`); and a redirect to a second server of the
      test on another port (`redirect-refused`, `host`), which gets no connection. In the cases with an answer the process is gone within 5 s after its last
      line, although the server keeps the connection open where it did not have to close it.
- [ ] TE8 While a copy waits for the rest of the body from the half server, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by that signal within
      5 s (E18). Stdout and stderr are empty, and the tables directory is unchanged, both when it is empty and when it holds a file of the year that is not
      valid. The next command, with the whole zip, gives the line of E15.
- [ ] TE9 A copy with a zip of more than 1 MiB is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes, each time with a new, empty
      tables directory. Each time the file of the year is missing or valid, and besides it there is at most one file, with the name of a temporary file of
      § Effect on the directory. The next command gives 0, and the file is then valid.
- [ ] TE10 While a copy waits for the half server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on
      running. The same check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use a free inspector port.
- [ ] TE11 When the reading ends of stdout and stderr are closed before the first line, a copy still gives 0 with the file stored, 2 for status 404, and 1 for an
      argument. In a copy without the link to the packages, and in one without `src/store`, the command gives 1, an empty stdout and on stderr only
      `finance tables: unexpected error`, with no path.
- [ ] TE12 A stand-in gets exactly the fields of `TablesCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the directory
      of the copy, and `factsPath` its `data/facts.json`; and `fetch` is the same function as the global `fetch` of the process. Its results 0, 1 and 2
      each become the exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result and leaves a timer of 60 s open, every line
      arrives, also with a slow reader, and the process is gone within 5 s after the last one. The examples E13 to E20 pass as tests, and every fixture carries
      `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; ready for the reviews.
- **Done, implement phase:** "T208: entry file of the tables command" and "T208: script finance:tables". All 273 tests of the module pass. No test, helper, fixture, SPEC or other script was changed, and the program was started only by the
  approved tests. The check by hand (H1 to H6) is still open and belongs to the user of the app.
- **Done, plan phase:** "T208: hand-off plan": the plan, with 5 steps and no open question. At plan time 88 of the 273 tests of the module fail, all because `main.ts` does not exist.
- **Done, tests phase:** "T208: hand-off tests": 88 new tests in 6 files for TE1 to TE12 and E13 to E20, their helper and their fixture, and one change to an approved test.
  - `src/tables-command/entry.imports.test.ts`: TE1 (exports nothing, exactly the allowed imports, no call of `fetch`, no timer or clock, imported by no file).
  - `src/tables-command/entry.start.test.ts`: TE2, TE3, TE4, and TE11 for a missing file or package.
  - `src/tables-command/entry.server.test.ts`: TE5, TE6, TE7, and TE11 for closed outputs.
  - `src/tables-command/entry.signals.test.ts`: TE8, TE9 (12 moments), TE10.
  - `src/tables-command/entry.stand-in.test.ts`: TE12, what the function gets and how the process ends.
  - `src/tables-command/entry.examples.test.ts`: TE12, the examples E13 to E20 from `fixtures/tables-command/entry-examples.json`.
  - `src/tables-command/tables-command.exports.test.ts`: WT1, which now leaves out `main.ts` and only that file, as § Acceptance criteria says. Its 7 tests are otherwise unchanged; they also check the part of TE1 about the
    other files and `index.ts`.
  - `tests/helpers/tables-entry.ts`: the test server and its answers, the start file, the recording fetch, the copy and the stand-in.
- Proof: 95 tests in 7 files pass with the throwaway implementation. Shown to fail: 88 on the stubs, 1 on 19 deliberate faults, 0 by the type check only. Not checked (names that existed before): 6. Slow (over 1 s): TE9 (3.5 s), TE10 (1.3 s)
  and the slow reader of TE12 (1.5 s); all have a time limit of their own.
- How to read the proof: `main.ts` cannot be a stub, so before it exists every new test fails with "not implemented". Each of the 19 faults is also noticed by at least one test. For two of them the failing tests were read: without the
  check of certificates all three cases of TE6 fail because the file is downloaded, and with a final name that comes too early only TE9 fails, because the file of the year is not valid.
- **Next step:** the code review and the security review, then the merge gate. Read the `fetch` line of `main.ts` and the one new line in `package.json`.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync` fail, as known in the AI sandbox only; the other 20481 pass. These stop `pnpm check` in the sandbox, so its parts were run one by one: `typecheck`, `lint`,
  `format:check`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` all pass. `pnpm check` as a whole still has to run outside the sandbox.
- **Files changed, implement phase:** `src/tables-command/main.ts`, `package.json`, `docs/STATUS.md`, this file.
- **Files changed, plan phase:** `docs/tasks/T208-plan.md`, `docs/STATUS.md`, this file.
- **Files changed, tests phase:** the seven test files above, `tests/helpers/tables-entry.ts`, `fixtures/tables-command/entry-examples.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The name of the script is `finance:tables`, because the messages of the function start with `finance tables: `. [U]
- The implementer adds this one script to `package.json` and changes no existing one, as T193 did for `finance:alert`. [U]
- No new outside host: the command asks only for the pinned address in the facts, which T158 specified, and ADR 0008 already decides that the file is fetched with a pinned checksum. No new dependency
  or listening port. [V] (read in this repository)
- The program gets no switch for tests, because such a switch could weaken the check of the address or the certificate. A test can load a module of its own before the program, as in T193. [U]
- No handler for a stop signal is needed: § Effect on the directory says that a stopped command leaves at most a temporary file, never an incomplete file under the final name [L]. The spec
  phase decides. [U]
- The risk is security: the process opens a connection and writes what it gets to disk. [U]

Decided in the spec phase, without an interview (unattended run):
- The command refuses to start without `--disable-sigusr1`, and with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, with the same checks as the import and alert commands. It holds no secret, and a wrong file is refused by its
  checksum in any case, so both are second locks. Other options and variables, such as `--inspect` and `NODE_EXTRA_CA_CERTS`, are requirements for whoever starts it and are not checked. [U]
- No handler for a stop signal. The bytes are in memory until they are checked, and the file gets its final name by a rename [V] (read in `src/store/fetch.ts`). TE8 and TE9 test what is left after a stop. [U]
- The command ends with `process.exit` after both outputs are written, as the import command does. [U]
- The global `fetch` is passed without a wrapper, so that a test can compare the function itself. [U]
- The repository's own facts name the publisher. So every start in a test gets a start file that answers the name lookup, and the repository's own `main.ts` also gets a `fetch` that only records the address. All other tests use a copy
  with synthetic facts and a TLS server on localhost, with the real `fetch`. [U]
- Nothing was run in this phase: the guard of this role refused a trial of the real `fetch` against a server on localhost. What was not tried is in § Open questions of the SPEC [L], and the tests phase tries it first.
- The approved test of WT1, `src/tables-command/tables-command.exports.test.ts`, reads every source file of the module, so it fails once `main.ts` exists [V] (read in the test and in `tests/helpers/boundaries.ts`). The tests phase
  changes it to leave out `main.ts`; the implement phase changes no test. [U]
- H1 of the check by hand is the only real download. The step for a missing network uses an empty directory and no connection, and the stop signal is left to the tests. [U]
- The file gets the mode 0600, so the command must run as the same user of the system as the planner page. This is a requirement in § Starting the command, not a check. [V] (read in `src/store/fetch.ts`)
- A runbook for the yearly download is a follow-up task, named in § Out of scope of the SPEC. [U]
- Exactly 12 criteria, so the task is not split. No new fact, config option, dependency, outside host or ADR. [V] (read in this repository)
- For the reviews: the `package.json` part of TE1 has no proven test, as in T081 and T193, so the review checks the script by reading it. [L]

Decided in the tests phase:
- Two open questions of the SPEC are answered by the tests, on Node.js 26.13.1 on 2027-01-02: the real `fetch` uses the replaced `lookup` (TE5 compares the names that were looked up), and it trusts an authority from `NODE_EXTRA_CA_CERTS`,
  so `setDefaultCACertificates` is not needed. The global `fetch` also fits `FetchLike` without a wrapper or a type assertion. The SPEC still calls the three "not tried"; a later spec change can say so. [L]
- Whether `process.exit` ends the process while a name lookup still runs was not tried. [?]
- Every start of a file with the repository's own facts goes through one helper function that always replaces `fetch`, so no test can leave that out by mistake. [U]
- The `user-agent` of `src/store` is read from a call of its public function with an invented answer, because its SPEC gives no fixed text. [U]
- TE7 starts with a file of the year that is not valid in the tables directory, so that "unchanged" also covers a stored file. The empty directory is covered by TE6, TE8 and TE11. [U]

Decided in the plan phase:
- The entry file follows `src/alert-command/main.ts`, the newest one without a signal handler, and not the import command. [U]
- The script is added after `finance:loans`, and it is never started in the implement phase, because it would contact the publisher. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. Only `ok` or the failure word is reported, never a path, address or other real value.
- Do the steps of `src/tables-command/SPEC.md` § Check by hand, with a test config and a tables directory outside this repository.

| Step | Date | Result |
|---|---|---|
| H1 the one real download | | |
| H2 exactly one file in the directory | | |
| H3 the same command again: already present | | |
| H4 without a network, with another empty directory | | |
| H5 the planner page gives no warning about the tables, where it can be started | | |
| H6 the output of every step holds no address, checksum or path | | |
