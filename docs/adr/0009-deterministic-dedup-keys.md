# ADR 0009: Deterministic dedup keys as ingest record ids, pure import plan

- Status: accepted (2026-12-13, owner); T024 amendment below approved at the T024 spec gate and merged (PR #60)
- Date: 2026-12-10

## Context

Fetches overlap in time and are repeated, so the same transaction arrives many times. Banks behind
the same route fill different fields [V] (`enable_banking.transaction_fields`). Some give no
stable id for pending items [V] (`enable_banking.pending_id_stable_on_booking`), and a booked amount can differ from the pending one [L]. Identical
real purchases on one day can look the same in every field [L]. Ingest must be idempotent, keep
both look-alikes, and move a pending item to booked exactly once. The repository is public, so bank
behaviour is config (ADR 0003).

## Decision

- A transaction's key is a canonical JSON array built only from delivered data and the effective
  rules (account, dates, profile `dedup_fields`, or the bank's stable id), plus an occurrence
  ordinal within a whole-day fetch window. No random ids and no clock.
- A record's id is the first key it got. It stays the same through pending → booked, so downstream
  modules can follow one item.
- Dedup and pending-to-booked are one pure function, `planImport(stored, batch, rules, asOf)`,
  that returns inserts, updates and review events. `store` applies the plan; ingest does no I/O there.
- Matching without a stable id uses a configured amount tolerance and date window, with a fixed
  tie-break. With a stable id, only the id is used.
- Nothing is deleted: a missing pending item becomes `vanished`, and booked items are never
  inferred removed.

## Amendment (T024, 2026-12-14)

- Matching without a stable id can move a pending record to a new pending key while it keeps its
  first key as id. If a later batch delivers that first key again, the new record cannot take it as
  id. It gets the key with a deterministic reuse suffix instead: `[...key, "r", n]`, smallest free
  `n ≥ 1` (`src/ingest/SPEC.md` §Keys, Record id). Ids are still built only from delivered data and
  stored state, with no random part and no clock. Existing ids do not change, so no migration.
- Amounts are bounded so that every amount difference is a safe integer (§Amounts, `MAX_INGEST_AMOUNT`).

## Consequences

- Idempotence and order independence are checkable as property tests over synthetic data.
- Changing a profile's `dedup_fields` on a live instance changes keys, so it needs a migration;
  without one, re-imports create duplicates.
- A booked item whose dedup-field values change at the bank is inserted again (known limitation).
- Fetch windows must cover whole days, or the ordinals drift.

## Sources

- `src/ingest/SPEC.md` §Dedup, §Pending to booked (T004), 2026-12-10.
- `data/facts.json` `enable_banking.transaction_fields` [V, checked 2026-12-05];
  `enable_banking.pending_id_stable_on_booking` [V, checked 2026-12-10]: `entry_reference` stays the
  same from pending to booked only when the bank keeps it; `transaction_id` is not stable and can
  change between fetches. The stable-id path therefore uses `entry_reference`, enabled per profile.
