# ADR 0011: Store encryption: per-document AES-GCM on node:sqlite

- Status: accepted (2026-12-12, owner)
- Date: 2026-12-12

## Context

Store data must be encrypted at rest, with the key kept outside the repository (store invariants,
research summary §6) [L]. The first encrypted data are the planner's scenario documents (T007, T015).
Whole-database encryption (SQLCipher style) needs a native dependency, and T015 allows none. Node.js
ships a built-in SQLite module, `node:sqlite`; its stability in the pinned Node version is not yet
checked [?] (fact `node.sqlite.stability`). `node:crypto` offers AES-256-GCM and HKDF [L].

## Decision

- Store uses `node:sqlite` (`DatabaseSync`), one database file, schema version in `PRAGMA
  user_version`, forward-only migrations.
- Field encryption: each sensitive value is sealed on its own with AES-256-GCM, a random 12-byte
  nonce and associated data that binds it to its row (for scenarios: id and revision).
- The caller passes a 32-byte data key. Subkeys per purpose come from HKDF-SHA256. A sealed
  key-check record detects a wrong key when the store opens.
- Columns that must be queried (ids, revisions) stay plain text. They carry no financial detail.

## Consequences

- No new dependency; the crypto is standard and easy to test.
- Table names, row counts, ids, revisions and blob sizes are visible to anyone who can read the file.
- Each later table must choose which columns are sealed; queries cannot filter on sealed fields.
- If `node:sqlite` turns out unusable in the pinned Node version, this ADR is revisited.
- Key rotation and backups are later decisions.

## Sources

- `src/store/SPEC.md` § Schema, § Encryption, § Scenarios (T015, draft).
- `docs/research/public-summary.md` §6, threat model (checked 2026-12-05) [L].
- Node.js API documentation for `node:sqlite` and `node:crypto`: to be checked through fact
  `node.sqlite.stability` [?].
