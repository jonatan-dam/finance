---
id: T115
title: "Store: write an encrypted backup"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#backup
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The store module can write one encrypted copy of the whole store file to a directory that the caller names. The copy is consistent, also when
another command uses the store at that moment, and it is sealed with a backup key of its own, apart from the store key. The spec phase first
writes a new section, § Backup, in `src/store/SPEC.md`, with the format of the file and the rules for writing it. The section answers the open
question "Backup format and key handling" there, and ADR 0011 left backups for later. It builds on § Encryption and § Schema, and on the way § Access
link file writes a file.

Not in this task:
- Reading or restoring a backup (T116).
- The config fields for the directory and the key (T117), the command that calls this function, and its script.
- Deleting or replacing old backups, copying them to another place, and a schedule.
- Backing up the config, the secrets, the baseline file or the withholding tables.
- A change to the schema, to the other repositories or to what the store holds; key rotation.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The backup key is a secret file of its own, apart from the store key. [V] (read in `docs/ROADMAP.md`, G7)
- The function belongs to `src/store`, the only module that writes to disk. It gets the paths, the keys and the time as arguments and reads no
  config, secret or clock itself. [V] (read in `src/store/CLAUDE.md`)
- The whole copy is sealed, although the documents in it are sealed already: ids, days, revisions and row counts are plain text in the store file. [V]
  (read in ADR 0011)
- So a restored store still needs the store key, and the backup key alone opens no document. The file holds neither key, and the SPEC says that the
  user of the app must keep both. [U]

Proposed for the spec phase:
- Encryption: AES-256-GCM of `node:crypto` with a subkey of the backup key, as in § Encryption. A format version at the start is part of the
  associated data. No new dependency. [U]
- The consistent copy: `DatabaseSync` in the pinned Node.js version has `serialize()`, and `node:sqlite` has `backup()` [V] (names seen in
  Node 26.13.1, 2026-12-27). `serialize()` is preferred, because no unsealed copy then reaches the disk [U]. Whether it gives a consistent copy beside
  another connection that writes is not tried [?].
- `openStore` makes an empty store when there is none, and migrates an older one. A backup must do neither: a missing store file is an error and
  leaves nothing behind, and an older store is copied as it is. The key check runs first, so a wrong store key gives an error and no backup. [U]
- The file gets a name from the given time (UTC), mode `0o600`, and appears under its final name only when it is complete and flushed. A file that
  exists is never replaced. [U]
- The backup directory is not created: when a disk is not mounted, the backup would otherwise land in the wrong place without an error. [U]
- A size limit for the copy, as an argument or a technical constant, because it is held in memory. [U]
- When the backup key and the store key are the same bytes, the call is refused, since the two are meant to be apart. [U]
- Errors have a fixed kind and hold no path, key or library message. [V] (the rule of `src/store/CLAUDE.md`)
- A new ADR for the format, if the spec phase finds that this is a lasting decision that ADR 0011 does not cover. ADR 0011 keeps its status and
  decision. [U]
- The risk is security: private data, a new key and a new file. [U]
