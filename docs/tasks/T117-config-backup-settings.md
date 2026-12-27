---
id: T117
title: "Config: backup directory and backup key"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#backup-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G7
---
## Goal
The instance config can say where backups of the store go and which secret holds the backup key. This adds an optional section `backup` with two
required fields, `dir` (an absolute path) and `key_ref` (a `secret:<name>` reference), to the SPEC, schema and types of `src/config` and to
`config/example.json` with synthetic values. A config without the section stays valid and means that no backup is set up. The spec phase first writes
a new section, § Backup options, in `src/config/SPEC.md`, because that SPEC rejects unknown keys.

Not in this task:
- Reading the settings: the backup command does that, in a task of its own.
- Writing or restoring a backup (T115, T116), and resolving the reference (`src/secret-refs`).
- Checks on the file system: whether the directory exists, its mode, and whether it is outside this repository.
- A schedule, a number of backups to keep, a second directory or a remote address.
- A change to the fields of `store`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The directory comes from the config, and the backup key is a secret file of its own, apart from the store key. [V] (read in `docs/ROADMAP.md`, G7)
- The secret is one more file in the secrets directory, as ADR 0012 has it, so nothing changes in how secrets are stored. [V] (read in ADR 0012)

Proposed for the spec phase:
- `dir` follows the rule of `store.tables_dir`: a string that starts with `/` and has no `..` segment. [U]
- `key_ref` has the form of every other `*_ref` field. When it names the same secret as `store.key_ref`, the config is rejected at `backup.key_ref`,
  because the goal wants two keys. Two names with the same content cannot be seen here; T115 deals with the bytes. [U]
- With the section present, a missing `dir` or `key_ref` is rejected; there is no default for either. [U]
- Synthetic values in the example: `/var/lib/example-app/backups` and `secret:backup-key`. [U]
- No issue message repeats a value from the config, as for the other fields. [V] (read in `src/config/SPEC.md`)
- The spec phase checks whether an approved test lists the top-level keys of the config or compares the whole example. If so, the new section
  names the file, so that the tests phase may change it. [U]
- The risk is security, although `config` allows normal: the section names a key, and a rule here keeps the two keys apart. [U]
