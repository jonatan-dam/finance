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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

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
