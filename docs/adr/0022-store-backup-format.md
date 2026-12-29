# ADR 0022: Store backups: one sealed copy of the whole file, with a key of its own

- Status: accepted (2026-12-29, owner)
- Date: 2026-12-28

## Context

ADR 0011 left backups for later. The documents in the store are sealed one by one, but ids, days, revisions and row counts are plain text
in the file [V] (ADR 0011). A backup is meant to be copied to other places, where more people or services may be able to read it. Other
commands may use the store while a backup is made. The roadmap asks for a backup key that is a secret of its own, apart from the store key.

## Decision

- A backup is one file: a 16-byte header with a format version, a random 12-byte nonce, the whole SQLite database sealed with AES-256-GCM, and
  the tag. The header is the associated data. The key is an HKDF-SHA256 subkey of the backup key.
- The database is sealed as it is, at its schema version, with its documents still sealed by the store key. So a restore needs both keys, and
  two equal keys are refused.
- The copy is made in one read transaction and checked in memory before it is sealed. No unsealed copy is written to disk.
- Writing a backup never changes, creates or migrates the store, never replaces a file and never creates the directory.
- `src/store` writes the file. The caller gives the paths, the keys and the time.

## Consequences

- No new dependency. The backup key alone opens no document, and someone without it sees only the size, the name and the header.
- When either key is lost, the backups are of no use. The user of the app must keep both keys, in another place than the backups.
- Every backup is a full copy and is held in memory, so the store has a size limit for backups.
- A backup keeps what was deleted from the store after it. Removing old backups is left to the user of the app for now.
- Restoring is a task of its own and builds on this format. Another format needs a new version byte.
- ADR 0011 stays as it is. Key rotation is still a later decision.

## Sources

- `src/store/SPEC.md` § Backup, § Encryption (T115). ADR 0011, ADR 0012. `docs/ROADMAP.md`, G7.
- `docs/research/public-summary.md` §6, threat model (checked 2026-12-05) [L].
- `serialize()` of `DatabaseSync` in Node.js 26.13.1, tried with a database in memory on 2026-12-28 [V]; beside another connection that writes
  it was not tried [?].
