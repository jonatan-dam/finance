---
id: T062
title: "Actual sync: push command entry with signal handling and the check by hand"
module: push-command
type: feature
risk: security
spec: src/push-command/SPEC.md#push-command
allow_deps: false
paths: []
created: 2026-12-21
---
## Goal
Add the entry file and the `package.json` script of the push command. They start Node.js with `--disable-sigusr1`
(ADR 0017), with a test that SIGUSR1 does not open the inspector, turn SIGINT, SIGTERM and SIGHUP into `stopped`, pass
`createActualClient` to `runPushCommand`, and exit with its result. The task writes down that the command must be
started without inherited open file descriptors, and adds tests for the two T056 points without one: memory use of a
long line sent one byte at a time, and a line that starts with a byte order mark. It ends with the check by hand of
`src/actual-sync/SPEC.md` §Library calls, against a local test server with synthetic data, before first use.

The spec phase adds the entry file to `src/push-command/SPEC.md` (today the SPEC says that the module has none) and
stops at the spec gate.

Not in this task:
- Reading records from the store, the fetch and the schedule of runs (ingest). Records still come from the synthetic
  file.
- Closing inherited file descriptors in the app or through a launcher (decided against in T061).
- Sending `kept`, deletes, issues, a stopped run, a failed save or a `closeError` anywhere (alerts).
- Comparing balances and matching transfers (reconcile).

## Acceptance criteria (copied from the approved SPEC section)

From `src/push-command/SPEC.md` § Acceptance criteria, Entry file (T062). Tests start `main.ts` as a child process with
`--disable-sigusr1` unless stated, with temporary directories, synthetic values and small servers on localhost. No test
uses Actual's server, a real key or the internet. "The refusing server" answers every request with status 401 and the
body `{"status": "error", "reason": "unauthorized"}`. "The silent server" accepts requests and never answers. Tests with
a server run the real library within its limits, as B10 of `src/actual-sync` does. PC2 to PC11 still hold.

- [ ] PE1 (amends PC1) `src/push-command/main.ts` exists, exports nothing and is imported by no file. Besides the module's
      own index file and the index file of `src/actual-sync`, it imports only `node:module` and `node:path`. Every other
      file of the module still meets PC1: no built-in, no global `process`, no `import.meta`. `index.ts` exports no new
      name. `package.json` has the script `finance:push` with exactly `node --disable-sigusr1 src/push-command/main.ts`
      and no new dependency.
- [ ] PE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS`, the command gives 1, an empty
      stdout and on stderr only `finance push: start Node.js with --disable-sigusr1`. This also holds with a wrong
      argument and without `FINANCE_CONFIG`, so the check comes first.
- [ ] PE3 Started from another working directory: a config without a mapped account gives 0 and `no account is mapped to
      Actual` on stdout; an unset `FINANCE_CONFIG` and an unknown argument each give 1 with the message of §Messages; and
      a secrets directory inside the repository is refused with 1.
- [ ] PE4 With the refusing server the command gives 2. Stderr has `finance push: run stopped at open, account -:
      unauthorized`, stdout has `<id>: not done` for the mapped account, and only `actual-lock` is left in the work
      directory. So the real client is used.
- [ ] PE5 While the command waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, gives exit code 2
      and `finance push: stopped by a signal`, well before the step timeout. Only `actual-lock` is then left in the work
      directory, and the library's process is gone. The same holds when the three signals are sent again and again until
      the budget copy is gone. When SIGINT goes to the whole process group, as Ctrl+C does, the exit code, the work
      directory and the processes are the same.
- [ ] PE6 While the command waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`,
      the process listens on no port, and it goes on running until SIGTERM ends it as in PE5. The same check on a small
      test program that runs without the flag does see an inspector, so the test can fail. Both use a free inspector
      port, so that tests at the same time do not disturb each other.
- [ ] PE7 When the reading ends of stdout and stderr are closed before the first line, the command with the refusing
      server still gives 2, and only `actual-lock` is left in the work directory.
- [ ] PE8 In a copy of the program files where a needed package cannot be found, the command gives 1 and on stderr only
      `finance push: unexpected error`, with no path.
- [ ] PE9 The Entry file examples below pass as tests; every fixture carries `"_synthetic": true` where it has a place
      for it.

From `src/actual-sync/SPEC.md` § Acceptance criteria, "The client: message channel":

- [ ] M6 (T062) A right answer of exactly `MAX_MESSAGE_LENGTH`, with only ASCII characters, reaches `libraryStarter` in
      pieces of one byte each. The process and its pipes are replaced in memory, because a real pipe joins small pieces.
      Until the line feed arrives, the memory in use (`heapUsed` plus `arrayBuffers`) never grows by more than 128 MB,
      and `onMessage` then gets the answer once, unchanged. With one more character in the line, `onMessage` gets
      `undefined` once.
- [ ] M7 (T062) A right answer after a byte order mark (the bytes EF BB BF), whole or cut inside the mark, gives
      `invalid-response` during a call and ends the process. The character U+FEFF inside a text of a right answer arrives
      unchanged, also as the first character of that text and at the start of a piece.

Not a test, but needed before merge: every step of `src/push-command/SPEC.md` §Check by hand is done by the user of the
app, and its result is in the table below.

## Check by hand (filled in by the user of the app before merge)
Generic results only: `ok`, or what went wrong. Never a host, address, id, key, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 preview | | |
| H2 first push | | |
| H3 second push changes nothing | | |
| H4 update | | |
| H5 delete | | |
| H6 encryption passwords | | |
| H7 private certificate authority | | |
| H8 open file descriptors | | |
| H9 Ctrl+C | | |
| H10 work directory | | |

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, done again after review round 1 (its one finding was the wording of PE5 and E7). The code is
  implemented and did not change. The check by hand (H1 to H10) is still open.
- **Done in this session:** only wording in `src/push-command/SPEC.md`: PE5 and E7 say "until the budget copy is gone",
  and §Entry file step 3, the exit code invariant and H9 have the exception for a signal in the last moments. PE5 is
  copied to this file. Commit "T062: hand-off spec". No change to code, tests or other criteria.
- **Done before:** all 5 steps of the plan, without deviations: commits "T062: add the entry file of the push command" and
  "T062: add the finance:push script". The diff of `package.json` against `main` is that one line; the lockfile is
  unchanged. All tests of PE1 to PE9, M6 and M7 pass; M6 and M7 needed no code. Test files (frozen):
  - `src/push-command/push-command.exports.test.ts` (changed): PE1 (`main.ts` exists, exports nothing, its imports,
    imported by no file); PC1 now leaves out `main.ts` only.
  - `src/push-command/push-command.entry-start.test.ts`: PE2, PE3, PE8, E1 to E4.
  - `src/push-command/push-command.entry-server.test.ts`: PE4, PE7, E5, with the real library.
  - `src/push-command/push-command.entry-signals.test.ts`: PE5, PE6, E6, E7, with the real library.
  - `src/actual-sync/library.channel-pieces.test.ts`: M6 and M7.
  - `src/actual-sync/library.channel.test.ts` (changed): the property test about any bytes now also makes byte order
    marks (M7); its filter for them is gone.
  - `tests/helpers/push-entry.ts`: helper. PE9 has no test of its own: the names of the tests above hold E1 to E7, and
    the only fixture is the marked `records-f.json`.
- **Proof:** `Proof: 77 tests in 6 files pass with the throwaway implementation. Shown to fail: 28 on the stubs, 14 on 21
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 35.`
- **Not covered by a test:** the `package.json` half of PE1 (the exact script `finance:push`, no new dependency). The
  proof cannot change `package.json`, so such a test cannot be proven, as for PC1 in T061. **The review checks the script
  by reading it.** B15 pins the dependencies.
- **Answered (2026-12-22):** the spec question of the tests phase about a stop signal in the last 2 ms. The window is
  accepted and step 6 stays; see "Decisions and assumptions", Spec phase, second round.
- **Next step:** the spec gate for the new wording. Then review round 2 and the security pass. Then the user of the app
  does the check by hand on this branch, before merge, and fills in the table above.
- **Failing checks:** none known from this session, which ran no tests because only text changed. From the implement
  phase: 9 tests in B11 and B14 of `src/actual-sync` fail in the AI sandbox only.
- **Files changed:** src/push-command/SPEC.md, docs/tasks/T062-push-command-entry.md, docs/STATUS.md

## Decisions and assumptions (with labels)
- The scope is the follow-up described in `src/push-command/SPEC.md` §Out of scope and `src/actual-sync/SPEC.md` §Out of
  scope, as split off in the T061 spec phase [U: decision, owner].
- Module `push-command`, because the entry file belongs there. The tests for the two T056 points belong to
  `src/actual-sync`, so the task also adds test files in that module [U].
- Type feature with a spec phase first, and risk security (signals, the inspector, and first use of the API key with a
  server) [U].
- No new dependency. Actual's server package does not become one [V: `src/actual-sync/SPEC.md` §Library calls].
- For the spec phase: PC1 of T061 says that the module has no entry file, no `node:` built-in and no new script. The
  spec phase decides how PC1 is amended, and the tests phase updates its test [U].
- For the spec phase: whether `pnpm` passes stop signals on to the command and waits for it is not verified
  (`src/planner-web/SPEC.md` §Open questions) [U].
- The check by hand is done by the user of the app, not by an AI session or an automated test, with an invented budget
  and an API key for that budget only. It also lists the open file descriptors of the library's process and runs fact
  `actual.api.budget_list` [L] with a server for the first time. Only generic results are written down here: no hosts,
  ids or keys [U].

Spec phase (2026-12-21):
- Later stop signals are ignored until the clean-up is done, unlike on the planner page, because an interrupted
  clean-up leaves an unencrypted budget copy [U: decision, owner].
- The entry file refuses to start (exit 1) without `--disable-sigusr1` in `process.execArgv`; the flag in `NODE_OPTIONS`
  alone does not count [U: decision, owner].
- The check by hand is done on the finished branch, before merge, with generic results in this file [U: decision,
  owner].
- The planner page also runs without `--disable-sigusr1` and holds the store key. Follow-up task: "Planner page: start
  Node.js with --disable-sigusr1", before first use of the push command [U: decision, owner].
- An error of stdout or stderr is ignored, because without a listener it ends the process before `close` [L, tried].
- The script is `finance:push`. A service starts `node` directly, because `pnpm` loses the exit code after SIGTERM and
  SIGHUP [L, tried with pnpm 12.24.0]. This answers the question about `pnpm` above.
- PC1 is amended: `main.ts` is the one file of the module with built-ins, `process` and `import.meta` [U: decision].
- A line that starts with a byte order mark is broken, as decided in the plan of T056 [L].
- M6's limit of 128 MB is a test limit: 26 MB was measured, and collecting text instead would take about 550 MB
  [L, calculated from the T056 plan].
- 11 criteria (PE1 to PE9, M6, M7), so no split.
- No new public fact and no new config option.

Tests phase (2026-12-21):
- Tests with the real library run the repository's own `main.ts`. Where `node_modules` is a link to a directory outside
  the repository, as in the copy of `pnpm test:prove`, they run a copy of the program with a copy of the packages it
  needs, because the library may read only `node_modules` next to `src`. `readable` is not widened [U: decision].
- M6 measures the memory again after a garbage collection before it fails, because garbage is not in use [U: decision].
- PE6 waits at least 1 s after SIGUSR1, and at least five times as long as the program without the flag needed to open its
  inspector in the same test [U: decision].
- Tried 12 times with every core busy: all tests of the entry file, M6 and M7 passed [L].

Plan phase (2026-12-21):
- `main.ts` ends through `process.exitCode`, without `process.exit`, as the SPEC says [U: decision, confirmed in the
  second round of the spec phase below].
- `main.ts` repeats the resolve hook, the line prefix and the text `unexpected error`: no other file can be loaded
  before the hook, and PE1 allows no other import [U: decision].
- The plan was not tried out as code: this role may write only plan files.

Spec phase, second round (2026-12-22), after review round 1:
- A stop signal in about the last 2 ms, after Node.js has taken the handlers away, may end the process by the signal, so
  exit code 2 is lost. This is accepted, and step 6 stays: no `process.exit` [U: decision, owner]. The clean-up and the
  output are done by then. Seen in 26 of 90 runs of a small program, and in 0 of 90 with `process.exit` [L, tried on
  26.13.1 in the tests phase].
- PE5 and E7 therefore ask for exit code 2 only for signals until the budget copy is gone, as the approved tests already
  do.
