---
id: T081
title: "Import command: entry file and start by an outside scheduler"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T080]
paths: []
created: 2026-12-26
source: roadmap G2
---
## Goal
The user of the app, or an outside scheduler, can start the import with one command. The task adds `src/import-command/main.ts`
and the script `finance:import`, as `src/import-command/SPEC.md` § Entry file (T079) describes them. The entry file refuses to
start without `--disable-sigusr1` (ADR 0017), turns SIGINT, SIGTERM and SIGHUP into the stop signal of the command, passes the
real clock and HTTP client to the function of T080, and ends with its exit code. It follows `src/push-command/main.ts` and
`src/push-command/SPEC.md` § Entry file. This is the last task that roadmap goal G2 needs.

Not in this task:
- A change to what the command does or prints (T080).
- Service or timer files for one machine, and a schedule inside the app.
- One shared file for the start check, resolve hook and signals of the entry files.
- The push command, the balance check and alerts.

## Acceptance criteria (copied from the approved SPEC section)
From `src/import-command/SPEC.md` § Acceptance criteria, "Entry file (T081)". Section names and example numbers are those of
that SPEC. IC2 to IC12 still hold.

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with
temporary directories, keys made by the test and synthetic values. No test may reach the aggregator, and the repository's own
facts name it. So a test starts the repository's own `main.ts` only where the command ends before the store is opened (IE2 and
IE3). Every other test starts a **copy**: the program files in a temporary directory, with a link to the installed packages and
a synthetic `data/facts.json` whose base URL is `https://127.0.0.1:<port>`. On that port, a small TCP server of the test never
completes a TLS handshake. "The closing server" ends each connection after the first bytes, and gets one connection per
request. "The silent server" keeps it open and never answers; requests are counted by their `call` lines there.

- [ ] IE1 (amends IC1) `src/import-command/main.ts` exists, exports nothing and is imported by no file. It imports only what
      §Imports and disk names for it. Every other file of the module still meets IC1, and `index.ts` exports no new name.
      `package.json` has the script `finance:import` with exactly `node --disable-sigusr1 src/import-command/main.ts`, no other
      changed script and no new dependency.
- [ ] IE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the
      command gives 1, an empty stdout and on stderr only `finance import: start Node.js with --disable-sigusr1`. This also
      holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
- [ ] IE3 The repository's own `main.ts`: a config without any account gives 0 and `no account is configured`; one with
      accounts only at a bank on another route gives 2 and `skipped, no-route` for each; an argument and an unset
      `FINANCE_CONFIG` each give 1 with the message of §Messages. With accounts at a bank on the route and a secrets directory
      inside the repository, the command gives 1 and only the message of `formatSecretError` for that directory, so it has found
      the repository's own facts file and all eight facts have the right form. No case has a `call` line.
- [ ] IE4 A copy with the closing server gives E4: exit code 2, and the server got one connection for each `call` line. A second
      start at once gives E5: exit code 0 and no connection. A copy without `data/facts.json` gives 1 and `facts: cannot be
      read`, also when the working directory has a valid `data/facts.json`.
- [ ] IE5 With the closing server, `max_retries` 1 and `retry_backoff_ms` 500, each of the four parts has a `call` line for
      attempt 1 and one for attempt 2, and the command takes at least 4 × 500 ms.
- [ ] IE6 While the first request waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, gives E6: exit
      code 2, not ended by a signal, the first account finished with both its requests, and no request for the second one. The
      same holds when all three signals are sent every few milliseconds until the first `call` line is on stderr (E7). In each
      case the process is gone within 5 s after its last line, although the silent server still holds a connection open.
- [ ] IE7 A stop signal that comes while the files are loaded gives 1, an empty stdout, `finance import: stopped by a signal
      before the run` and no connection. The test uses a copy in which the module's index file first sends SIGTERM to its own
      process and lets it arrive, and then gives the real `runImportCommand`.
- [ ] IE8 While the first request waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`,
      the process listens on no port, and it goes on running. After a SIGTERM it then ends by itself with exit code 2. The same
      check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use a free
      inspector port, and `request_timeout_ms` outlasts the check.
- [ ] IE9 When the reading ends of stdout and stderr are closed before the first line, the command with the closing server still
      gives 2 and has sent both requests of both accounts. The next start gives E5, so the attempts were stored.
- [ ] IE10 In a copy without the link to the packages, and in one without `src/ingest`, the command gives 1, an empty stdout and
      on stderr only `finance import: unexpected error`, with no path.
- [ ] IE11 In a copy whose module index file is a stand-in for `runImportCommand`, the stand-in gets exactly the fields of
      `ImportCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the directory of the
      copy, and `factsPath` its `data/facts.json`; `now()` lies between the start and the end of the child process; `sleep(300)`
      takes at least 300 ms (less a few for the timer's rounding); `stopped()` is false before a SIGTERM and true after it; and
      `http` gives the status and body of a plain HTTP server of the test on localhost. The results 0, 1 and 2 each become the
      exit code. When the stand-in writes 1 MiB of lines to `out` and `err` just before its result and leaves a timer of 60 s
      open, every line arrives and the process is gone within 5 s after the last one.
- [ ] IE12 The examples E1 to E7 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done in the implement phase:** all five steps of the plan. Commits: `T081: entry file of the import command` (steps 1 to 3)
  and `T081: script finance:import` (step 4). `git diff main -- package.json pnpm-lock.yaml` shows exactly one added line. All
  tests of `src/import-command` pass.
- **Still open, not for a session:** the check by hand (H1 to H6, § Before first use) belongs to the user of the app. It needs
  the entry file of the consent command first.
- **Done in the tests phase:** the tests of IE1 to IE12 and E1 to E7. Commit: `T081: hand-off tests`. No stub was needed: `index.ts` and `types.ts`
  do not change, and `main.ts` exports nothing. Without `main.ts` the new tests fail with `not implemented`.
  - `src/import-command/import-command.exports.test.ts` (changed): IE1 (`main.ts` exists, exports nothing, what it imports,
    imported by no file). The import tests of IC1 now leave out `main.ts` only, and also refuse `import.meta`, the real clock
    and timers in every other file.
  - `src/import-command/entry.start.test.ts`: IE2, IE3, IE7, IE10; E1 to E3.
  - `src/import-command/entry.server.test.ts`: IE4, IE5, IE9; E4 and E5, with the closing server.
  - `src/import-command/entry.signals.test.ts`: IE6, IE8; E6 and E7, with the silent server.
  - `src/import-command/entry.stand-in.test.ts`: IE11.
  - `tests/helpers/import-entry.ts`: new helper (copies of the program, the two TCP servers, the expected output). In
    `tests/helpers/push-entry.ts`, `startNode` takes an optional working directory; in `tests/helpers/import-command.ts`,
    `configureFacts` needs only the path of the facts file. Neither changes an existing test.
  - IE12 has no test of its own: the names of the tests hold E1 to E7. No new fixture file; the facts files that the tests
    write carry `"_synthetic": true`.
- **Proof:** `Proof: 47 tests in 5 files pass with the throwaway implementation. Shown to fail: 40 on the stubs, 1 on 20
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 6.` Seven tests take over 1 s (at most
  12.2 s, IE8), because they wait for real time limits; each has a limit of 120 s.
- **Not covered by a test:** the `package.json` half of IE1 (the exact script `finance:import`, no other changed script, no new
  dependency). The proof cannot change `package.json`, so such a test cannot be proven, as for PE1 in T062. **The review checks
  the script by reading it.** B15 pins the dependencies.
- **Next step:** the review and the security review of the branch, then the merge gate.
- **Failing checks:** inside the AI sandbox only. Every part of `pnpm check` was run on its own, because the whole command stops
  at the first failure. `pnpm test`: 10185 tests pass and 9 fail, all of B11 and B14 (known to fail in the sandbox).
  `pnpm format:check`: one error, on a placeholder file that the sandbox puts in the directory and Biome cannot read. The other
  seven parts pass. `pnpm check` as a whole must still be seen to pass outside the sandbox or in CI.
- **Files changed in the implement phase:** `src/import-command/main.ts`, `package.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase only takes over the criteria that the SPEC of T079 gives to this task. It changes the SPEC only where a gap
  shows. [U]
- The risk is security: the entry file is the first thing that connects the import to the real network. [U]
- No new dependency, outside host or listening port. [V] (read from the specs)
- The implementer adds the one script `finance:import` to `package.json` and changes no existing one, as T062 did for
  `finance:push`. [U]
- The tests start `main.ts` as a child process with synthetic data and never reach the aggregator. The base URL comes from the
  facts file of the repository, so a test of the real HTTP client needs a case that sends no request, for example a bank
  without a consent. The spec phase settles how far the tests go. [L]
- The boundary tests of this module need an exception for `main.ts` only, as PE1 made for the push command. [L]

Decided in the spec phase, without an interview:
- T079 left § Entry file open, so its criteria are written here, from "Input for T081" in the task file of T079 and the entry
  file of the push command. There are 12, so the task is not split. [U]
- The command ends with `process.exit` once its output is written, unlike the push command. Without it the process stayed alive
  about 10 s for a request that had timed out before the connection was made. With it, 20000 lines arrived and the process was
  gone in 13 ms, with the right exit code. [L] (tried on Node.js 26.13.1 on 2026-12-26)
- Later stop signals are ignored, as in the push command. Ending at the second one would be safe, but loses an answer. [U]
- The variables and options that weaken or show the connection are a requirement for whoever starts the command, not a check in
  the app, like `--inspect` in the other commands. `NODE_DEBUG` was seen to print the paths of requests. [L] (tried, as above)
- Tests reach the network code only in a copy of the program with a synthetic facts file, against a TCP server on localhost. No
  test certificate or key is committed. A complete import through `main.ts` is therefore step H1 of the check by hand; the
  parts are covered by IE4, IE11 and IC6. [U]
- The repository's own `main.ts` is started only where the command ends before the store is opened. The refusal of a secrets
  directory inside the repository comes after the facts are read, so it also checks the eight real facts. [V] (read from the
  code)
- The amendment of § One bank is included, because it only describes merged code and changes no line, request or exit code. [V]
  (read from `src/import-command/banks.ts`)
- No ADR: ADR 0017 and ADR 0019 already decide the flag and the outside scheduler. No new fact, config option, dependency,
  outside host or listening port of the app. [V]

Decided in the tests phase:
- The tests compare the whole of stdout and stderr, so a warning of Node.js or any other extra line fails them. None was seen on
  Node.js 26.13.1. [L] (from the proof run)
- IE6 does not check directly that the silent server still holds a connection when the command ends. It checks that the process
  is gone within 5 s after its last line. [U]
- IE8 watches for at least 1 s, and at least five times as long as the program without the flag needed to open its inspector.
  `request_timeout_ms` is set 5 s longer than that. [U]
- In the 1 MiB test of IE11 the reader waits 1.5 s before it reads, so that output is still waiting when the result is there. [U]
- The tests were not tried on a machine with every core busy, only together with all other tests. [U]

Decided in the plan phase:
- Before `process.exit`, `main.ts` waits for the callback of an empty write on each output. It comes after all earlier lines, and
  also when the output has failed. [L] (not tried in this phase; IE9 and IE11 check it)
- A reader that keeps an output open but never reads can hold the command. This is accepted, as the SPEC describes it. [U]

Decided in the implement phase:
- Steps 1 to 3 of the plan are one commit, not three, and were tested together: they are one file of about 100 lines. The code
  itself follows the plan. [V] (read from the branch)
- The wait for the empty write works with closed outputs and with a slow reader: IE9 and IE11 pass. [L] (test run on 2026-12-26)

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/import-command/SPEC.md`
§ Check by hand has the steps in full, with what to expect. It uses the aggregator's test bank, a test store and a test config, and needs a consent given with the consent
command. Generic results only: `ok`, or what went wrong. Never a host, address, id, key, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 first import when an account is due | 2026-12-31 | ok |
| H2 the same command again at once: nothing is due, and no request is sent | 2026-12-31 | ok |
| H3 a run without a consent | 2026-12-31 | ok |
| H4 a stop signal during a run | 2026-12-31 | ok |
| H5 a start by the scheduler, with the exit code it reports | | |
| H6 the output of every step holds no amount, token or personal detail | 2026-12-31 | ok for H1 to H4; the scheduler's log (H5) not seen yet |
