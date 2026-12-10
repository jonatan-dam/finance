---
id: T004
title: Dedup and pending-to-booked (spec)
module: ingest
type: spec-only
risk: normal
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Write the `src/ingest/SPEC.md` sections for deduplication and the pending-to-booked transition:
dedup keys per route and per bank profile, idempotent re-imports, pending items that change or vanish,
and synthetic examples for each case. No code.

## Acceptance criteria (copied from the approved SPEC section)

From `src/ingest/SPEC.md` §Acceptance criteria, "Dedup and pending to booked (T004)":

- [ ] D1 `ingestRules` takes `matchWindowDays` and `amountToleranceOre` from `profile.pending_match` when set, else from `ingest`; `staleAfterDays` always from `ingest`; `stableIdField` from `profile.stable_id_field`.
- [ ] D2 Importing the same batch twice (plan, apply, plan again) gives an empty second plan: no inserts, updates or events. This also holds when the second batch has different `rawRef` values but the same data.
- [ ] D3 Two booked items in one batch with identical key fields (same account, booking date, dedup-field values) are both inserted, with ordinals 0 and 1.
- [ ] D4 Two batches with overlapping whole-day windows that deliver the same booked items insert each item once.
- [ ] D5 The plan does not depend on the order of `batch.transactions` (any permutation gives a deep-equal plan).
- [ ] D6 A booked item whose key is stored but whose fingerprint differs from `lastSeen` emits one `booked-changed` with both snapshots. The stored amount, dates and description stay unchanged, and repeating the batch emits nothing.
- [ ] D7 With a stable id, a booked item transitions the open record with the same `stableId` regardless of amount difference or dates; the record keeps its id and `booked.amountDiff` is booked minus pending.
- [ ] D8 Without a stable id, a booked item transitions an open record only when it has the same sign, the amount difference is ≤ `amountToleranceOre`, and the booking date is within `[transactionDate, transactionDate + matchWindowDays]`. A difference of exactly the tolerance, or a booking exactly `matchWindowDays` after, still matches. One øre or one day more does not.
- [ ] D9 With several candidates, the record with the smallest amount difference is chosen, then the earliest `transactionDate`, then the smallest id.
- [ ] D10 With `pendingHasStableId` true, no tolerance-based matching happens: a booked item without a matching `stableId` is inserted as new.
- [ ] D11 Each record is transitioned to `booked` at most once; a pending item whose `pendingKey` belongs to a booked record is ignored.
- [ ] D12 On a batch with `pendingComplete: true`, a stored `pending` record that was not matched and has `transactionDate ≥ window.from` becomes `vanished` with one `pending-vanished` event. With `pendingComplete: false`, or `transactionDate < window.from`, it stays `pending`.
- [ ] D13 A `vanished` record that is delivered again as pending returns to `pending` with `pending-revived`. A `vanished` record matched by a booked item becomes `booked` with `from: "vanished"`.
- [ ] D14 Without a stable id, a stored `pending` record that is absent from the batch is updated with `pending-changed` (before and after amounts) when a new pending item has the same `transactionDate` and same sign and is within tolerance. No new record is inserted.
- [ ] D15 A `pending` record older than `staleAfterDays` on `asOf` emits `pending-stale` once and keeps status `pending`; exactly `staleAfterDays` old does not emit.
- [ ] D16 A booked record missing from a later batch whose window covers it is unchanged and emits nothing.
- [ ] D17 Each `IngestError` kind is returned for its case (transaction or stored record of another account, booked item without booking date, rule field absent from `fields`, `window.from > window.to`, and in `applyPlan` an update of an unknown id or an insert of an existing id); an error yields no plan.
- [ ] D18 `planImport` and `applyPlan` perform no I/O. The module's boundary test sees no imports outside the allowed list in `CLAUDE.md`.
- [ ] D19 Every synthetic example in the SPEC passes as a test; every fixture carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec revised after the spec gate rejection; awaiting the spec gate again
  (owner: `pnpm task approve T004 spec`).
- **Done:** earlier session wrote the Dedup and Pending to booked sections (D1–D19, E1–E15),
  ADR 0009 (proposed), three [?] fact placeholders and T010 (commit "T004: hand-off spec"). This
  session applied the rejection: `enable_banking.pending_id_stable_on_booking` is now [V], so the
  SPEC open question is resolved, E12 and the `stable_id_field` example use `entry_reference`, a note
  warns against `transaction_id` in profiles, a new [L] open question covers a null id under
  `pending_has_stable_id: true`, and ADR 0009 context and sources cite the fact as [V].
  Commit "T004: hand-off spec".
- **Next step:** spec gate. After approval: tests phase for T004's criteria (needs T010 for the
  config types), and accept or revise ADR 0009.
- **Failing checks:** none (`pnpm public:check` passes).
- **Files changed:** `src/ingest/SPEC.md`, `docs/adr/0009-deterministic-dedup-keys.md`,
  `docs/tasks/T004-dedup-pending-booked.md`.
- SCOPE: the SPEC needs new config fields (`ingest` section, `profiles.<id>.pending_match`,
  `profiles.<id>.stable_id_field`); they are deferred to T010, not added to `src/config` here.

## Decisions and assumptions (with labels)

- Transaction fields vary by bank behind the same aggregator [V]; dedup rules must be profile-driven
  (ADR 0003).
- Stable ids for pending transactions depend on the bank [V] (fact
  `enable_banking.pending_id_stable_on_booking`, checked 2026-12-10): on the aggregator route
  `entry_reference` stays the same from pending to booked only when the bank keeps it, and
  `transaction_id` is not stable. Profile `pending_has_stable_id` and new `stable_id_field` cover both
  cases; the SPEC example and E12 use `entry_reference`. Facts `enable_banking.pending_date_range`
  and `sb1.personal_client.pending_transactions` stay [?].
- Spec gate rejection 2026-12-10 (stable-id fact now [V]) addressed: SPEC open question, E12,
  `stable_id_field` example, a note against `transaction_id` in profiles, ADR 0009 sources.
- Deterministic keys double as record ids; dedup is a pure plan applied by store (ADR 0009, proposed).
- Owner decisions at the spec interview (behaviour, 2026-12-10):
  - Keep look-alike purchases by occurrence ordinals; don't collapse them.
  - Match pending to booked without a stable id by an absolute øre tolerance and a date window. Both
    are required values in a new `ingest` config section and can be overridden per profile.
  - Flag a pending item `vanished` after one complete fetch without it; partial fetches never count.
  - Revive vanished items (back to pending, or on to booked).
  - Keep a changed booked item as stored and record `booked-changed`.
  - Never treat booked items as removed.
  - Flag a long-unbooked pending item `pending-stale` once, after a configured number of days.
- With a stable id, only the id is used for matching (no tolerance fallback) [L]: this avoids wrong
  matches when the bank's ids are authoritative.
- New config fields need a `src/config` schema change: follow-up task T010.
