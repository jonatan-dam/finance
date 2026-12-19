---
id: T052
title: "Actual sync: implement the work folder"
module: actual-sync
type: feature
risk: security
spec: src/actual-sync/SPEC.md#work-folder
allow_deps: false
paths: []
created: 2026-12-19
---
## Goal
Implement `openWorkFolder` from "Work folder" in `src/actual-sync/SPEC.md` (specified in T051). It checks and
locks the work directory, deletes what crashed runs left, and creates an empty private folder for the unencrypted
budget copy. `remove` deletes the folder and releases the lock. Tests use real temporary directories with invented
files only.

Not in this task:
- The library client in its own process, which adds `@actual-app/api`: needs its own spec task first.
- The config fields for the work directory, the account mapping and the run settings: a follow-up config task.
  `openWorkFolder` takes its own input type, so it does not wait for it.
- The handler for stop signals, storing the `pushed` list, and wiring fetch, store and push together.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
Assumptions made when the task was created:
- Risk is `security`: the task covers access to, and deletion of, an unencrypted budget copy on disk. No amount
  is touched. [L]
- `allow_deps: false`: only Node.js built-ins are needed (`node:fs`, `node:path`, `node:crypto`,
  `node:sqlite`). [L]
- The behaviour from T051 (K1 to K14, the work folder invariants, Z1 to Z7) and ADR 0016 are the starting point
  and are not reopened, unless a checked fact contradicts them. [U]
- The tests phase has to amend `push.boundaries.test.ts`: its export list and its ban on `node:` built-ins do not
  yet allow the work folder (K1). The implement phase must not touch that test. [L]

Fact checked since T051, by reading documentation and source, not by running it: `sqlite.lock_release` [V].
- The lock is released when the process ends, also when it is killed, and a second connection in the same
  process is kept out. This supports the lock rules of the SPEC; K6 and K7 test them in practice.
- The notes say that it also holds for an empty file, which is what the lock file is, only as [L].
- Locks within a process are only seen by one copy of SQLite. The copy in `better-sqlite3` must therefore never
  open the lock file. ADR 0016 already keeps the library in a process of its own.

For the spec phase:
- § Work folder, § Open questions and ADR 0016 still show this fact as [L] or [?]: update them.
- ADR 0016 still says `proposed`, although `docs/STATUS.md` lists it as accepted: update its status.
