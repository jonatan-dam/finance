---
id: T116
title: "Store: restore an encrypted backup"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#restore
allow_deps: false
depends_on: [T115]
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The store module can turn a backup file of T115 into a store file again, at a path where no store exists. It checks the whole backup before
anything appears at that path, so a wrong key, a changed file or a cut-off file leaves nothing behind. The spec phase first writes a new section,
§ Restore, in `src/store/SPEC.md`; it builds on the file format of § Backup (T115) and on the rules of § Scenarios for opening a store. A test
fills a synthetic store, backs it up, restores it to another path and reads the same data from every repository, as roadmap G7 asks.

Not in this task:
- Replacing, moving or deleting a store that exists: the call is refused, and the user of the app moves the old file away by hand.
- The command that calls this function, its messages and its script; choosing a backup file, for example the newest.
- Restoring single accounts, banks or scenarios, and merging a backup with a store.
- A change to the file format or to the writing of a backup.
- A change to the schema or the migrations.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- "Another command restores it, with a test that restores a synthetic store" is part of the goal. The test of the function belongs here; the command
  gets a task of its own in a module of its own. [V] (read in `docs/ROADMAP.md`, G7)
- Rewriting stored data is reserved for the owner, so a restore never writes over a store. [V] (read in ADR 0021)

Proposed for the spec phase:
- The path is refused when a file of any kind is there, and also when a journal file that SQLite would use for that path is there: SQLite could
  apply an old journal to the restored file [L]. Nothing is removed in either case. [U]
- The restored file is written with mode `0o600` under a temporary name in the same directory, flushed, and put in place without replacing a file that
  appeared meanwhile. Any error removes the temporary file. [U]
- Before the file gets its final name, the call checks that the content is a SQLite database whose own integrity check passes, that the key
  check opens with the given store key, and that the schema version is not above the supported one. [U]
- An older schema version is restored as it is. The next `openStore` migrates it, as it does with any older store. [L]
- The backup file is read with the rules that § Scenarios has for the baseline file: no symbolic link as the last part of the path, a regular file
  only, a size limit, and no wait for a named pipe. The file is never changed. [U]
- Errors tell apart what the user of the app can act on: no such file, not a backup or a newer format, a backup that does not open (wrong backup key or
  changed content, which AES-GCM cannot tell apart [L]), a wrong store key, and a path that is taken. No error holds a path or a key. [U]
- A restored store is older than what the bank and Actual Budget have. The spec phase names in § Open questions what that means for the import
  state, the pushed lists, the consents and the sent alerts, so that the command and the guide can warn about it. This task changes none of it. [U]
- The risk is security: private data and two keys. [U]
