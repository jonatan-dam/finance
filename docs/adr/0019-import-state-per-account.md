# ADR 0019: Import data: one revision per account, sealed documents, keyed record ids

- Status: accepted (2026-12-22, owner)
- Date: 2026-12-22

## Context

An import run must never exceed the bank's daily fetch limit, lose a raw response or store a transaction twice, also
after a crash or when two runs overlap (T064). Store may not import ingest, and data at rest are sealed per document
(ADR 0011). Record ids are deterministic keys that contain amounts and text (ADR 0009), so they are financial data and
cannot be plain-text columns.

## Decision

- The app has no long-running process for imports. An outside scheduler starts a short command often, and stored state
  decides whether an account is due.
- Everything the import keeps for one account shares one revision. One `commit` call writes the state, raw response,
  records, events and balance in one transaction, and only if the revision is the one the caller read.
- An attempt is committed before its first request, so it counts even if the process ends right after.
- Store holds opaque documents. The rules (limit, due, retention) are pure functions in ingest.
- A record's row key is an HMAC-SHA256 of account and record id under its own subkey. The id itself is sealed.
- Events are kept, because importing the same data again does not produce them again.

## Consequences

- Two overlapping runs are safe without a lock file: one of them gets a conflict and gives up or reads again.
- The daily limit, the retry after a crash and the dates can be tested without a network or a clock.
- Account ids, revisions, response and event numbers, balance days and row counts are visible in the file.
- Every import reads all records of an account, because sealed fields cannot be queried.
- Records, events and balances are never deleted. A later task must decide on removal of old accounts.

## Sources

- `src/ingest/SPEC.md` § Schedule and `src/store/SPEC.md` § Import data (T064).
- ADR 0009 (dedup keys) and ADR 0011 (field encryption).
- Fact `enable_banking.background_fetches_per_day` [V]; fact `enable_banking.access_limit_unit` [?].
