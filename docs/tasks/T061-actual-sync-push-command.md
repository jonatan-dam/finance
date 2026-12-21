---
id: T061
title: "Actual sync: store the pushed list, connect fetch, store and push, add a push command"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#push-command
allow_deps: false
paths: []
created: 2026-12-21
---
## Goal
Store the `pushed` list per push target (one `accountId` with one `actualAccountId`, §Push › Repeated and
interrupted pushes), saving it only after a `done` account, and connect fetch, store and push into one run that
resolves the secrets from the config fields added in T060. Add a push command that starts Node.js with
`--disable-sigusr1` (ADR 0017), calls `close` and exits when it gets SIGINT, SIGTERM or SIGHUP, and keeps
inherited open file descriptors away from the library process. The spec phase writes a new section
`§Push command` in `src/actual-sync/SPEC.md` (and the store part in `src/store/SPEC.md` if it belongs there) and
stops at the spec gate. The task ends with the check by hand against a local test Actual server with synthetic
data, before first use (§Library calls).

Not in this task:
- The schedule of runs and a preview command, unless the spec phase finds them needed for the push command.
- Sending `kept`, deletes, account issues, a stopped run or a `closeError` anywhere (alerts).
- Comparing balances and matching transfers (reconcile).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Type feature with a spec phase first, risk security, and the check by hand stays in this task: decided by the
  owner when the task was created (2026-12-21).
- The SPEC anchor `#push-command` is a placeholder; the spec phase names the section and updates `spec:` [U].
- Whether the `pushed` list lives in the store module or in actual-sync, and whether it is encrypted like other
  financial data, is for the spec phase [U].
- Open points to settle in the spec phase, from docs/STATUS.md: inherited open file descriptors (SPEC § Open
  questions); T056 points without a test (memory use of a long line sent one byte at a time; the byte order
  mark); T057 points without a test (`blob:` addresses and `"opaqueredirect"` in `library-fetch.ts`; a call
  before a successful `open`) [U].
- `pnpm task facts actual.api.budget_list` is still [?] and waits on the owner; the check by hand depends on it [?].
