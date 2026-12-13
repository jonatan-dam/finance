---
id: T019
title: Ingest dedup and pending-to-booked tests and implementation
module: ingest
type: feature
risk: normal
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Implement the dedup and pending-to-booked behaviour specified in `src/ingest/SPEC.md` (§Dedup,
§Pending to booked), approved at the T004 spec gate (`docs/tasks/T004-dedup-pending-booked.md`).
Tests first from the SPEC's acceptance criteria D1–D23 and synthetic examples, then the
implementation, through the normal tests, plan and implement gates. In the plan phase, either accept
ADR 0009 (deterministic dedup keys, still proposed) as written or propose a revision, and say which
with reasons; never change it silently.

## Acceptance criteria (copied from the approved SPEC section)

From `src/ingest/SPEC.md` §Acceptance criteria. D1–D19 were approved under T004 (unchanged here);
D20–D23 are the T019 amendment (draft, awaiting spec gate).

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
- [ ] D19 Every synthetic example below passes as a test; every fixture carries `"_synthetic": true`.
- [ ] D20 A booked item with `bookingDate` before `window.from` or after `window.to` gives no insert, update or event, and does not change the ordinals or keys of the other items in the batch (the plan equals the plan of the batch without it). A booked item on exactly `window.from` or `window.to` is planned as usual.
- [ ] D21 `planImport` returns `invalid-date` with the right `source` and `index` (null for `window` and `asOf`) when any validated date (§Dates) is not a valid calendar date, such as `"2026-02-30"`, `"2026-3-01"`, `"2027-02-29"` or `""`. `"2028-02-29"` is valid. An error yields no plan.
- [ ] D22 Match windows and stale age count calendar days across a month end, a year end and 29 February in a leap year (examples E18, E19, E20).
- [ ] D23 The date helper is internal: `src/ingest/index.ts` exports exactly the names in §Public API, and the module adds no dependency.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests: done, awaiting the tests gate (`pnpm task approve T019 tests`).
  (spec: done, earlier session.)
- **Done:** interface stubs in `src/ingest/types.ts` (all SPEC types; `FetchedTransaction` defined in
  ingest because `src/core` does not export it yet) and `src/ingest/index.ts` (three functions that
  throw "not implemented"; file-level eslint-disable for unused stub parameters, to drop when
  implemented). Synthetic fixture `fixtures/ingest/shared-setup.json` (SPEC shared setup). Test
  oracle `tests/helpers/ingest.ts`: builders, reference keys and fingerprint from SPEC § Keys, the
  expected record after a transition, a UTC calendar oracle for test-side day arithmetic.
  268 tests in 7 files; 251 fail with "not implemented", 17 static checks pass (exports, imports,
  no I/O or clock in source, fixture flag), as in T017. No other failure reason.
  - `src/ingest/dedup.examples.test.ts`: D19, E1–E20 with full expected plans (also D2, D3, D4, D6,
    D7, D12–D15, D17, D20–D22 through the examples); fixture `_synthetic` check (passes). Fails: not implemented.
  - `src/ingest/dedup.booked.test.ts`: D3 (fingerprint-ordered ordinals, 3 look-alikes, per day),
    D4, D6 (amount and dates change under an entry_reference-only key), D7, D8 (tolerance ±, window
    0/5/6 days and one day before, sign incl. zero), D9 (three tie-break levels), D10, D11, D16, D20
    (window edges, outside items before and after, no transition, no booked-changed, pending never
    left out). Fails: not implemented.
  - `src/ingest/dedup.pending.test.ts`: D12 (complete/partial, window.from boundary), D13, D14
    (tolerance boundary, other date or sign, seen record, stable-id amount change and description-only
    change), D15 (10 vs 11 days, flagged once, vanished not stale, age property), D22 (E18–E20 and
    two calendar properties over 2026–2029). Fails: not implemented.
  - `src/ingest/dedup.validation.test.ts`: D17 (every error kind, single fault each, `toStrictEqual`
    so no plan; validation covers outside-window items; applyPlan happy path), D21 (17 invalid
    strings × 8 date positions, 2028-02-29 and 2000-02-29 valid, calendar property 1900–2199).
    Fails: not implemented.
  - `src/ingest/dedup.rules.test.ts`: D1 (no override, full, partial each way, stable id, property).
    Fails: not implemented.
  - `src/ingest/dedup.properties.test.ts`: invariants: idempotence (D2, also with new rawRefs and over
    two batches, shared and stable-id rules), order independence (D5, batch and stored), outside items
    never change the plan (D20), no record removed, event ids exist, booked records change only
    lastSeen, booked exactly once, vanished flagged, plan sorting, integer money. Fails: not implemented.
  - `src/ingest/dedup.boundaries.test.ts`: D23 exports exactly three functions and ten types; D18
    imports only the CLAUDE.md list, no node: built-ins, process, fetch, timers, `Date.now`,
    `new Date()`, randomness, localeCompare; run-time node:fs spy. Static parts pass; the run-time
    part fails: not implemented.
- SPEC-QUESTION: two items in one batch with equal fingerprints but different `rawRef` get ordinals
  by fingerprint only; which rawRef goes with which ordinal is unspecified, so D5 can't hold for them.
  The property generators give every item of a batch the same rawRef.
- SPEC-QUESTION: steps 3.1 and 3.2: if pending item Y (smaller key) takes stored record P through
  3.2 and a later item X in the same batch carries P's original pendingKey, should X match P (3.1)
  or be inserted with id = P's id (an id collision in applyPlan)? Generators give pending items of a
  batch distinct transaction dates to avoid this.
- SPEC-QUESTION: two pending items in one batch with the same stable id get the same "s" key (no
  ordinal). Not tested; the stable-id generator gives each pending item its own entry_reference.
- SPEC-QUESTION: on a stable-id amount change (step 3.1), which fields besides amount are updated
  (description, fields, rawRef, lastSeen)? The test checks only id, status, amount and the event.
- SPEC-QUESTION: does step 5 (stale) apply to records inserted in the same batch? Tests avoid the case.
- **Next step:** owner reviews the tests at the tests gate; then the plan phase (accept or revise ADR 0009).
- **Failing checks:** the new behavioural tests (expected: not implemented). typecheck, lint and
  fixtures:check pass.
- **Files changed:** `src/ingest/index.ts`, `src/ingest/types.ts`, `src/ingest/dedup.*.test.ts` (7),
  `tests/helpers/ingest.ts`, `fixtures/ingest/shared-setup.json`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-13): feature, module ingest, risk normal, no new dependencies.
- Criteria D1–D19 come from the SPEC section approved under T004 (2026-12-10) [V].
- Fact `enable_banking.pending_id_stable_on_booking` is [V]; the dedup rules may rely on it as the
  SPEC allows.
- The two pending-related facts listed under T004 in `docs/STATUS.md` (pending date range, and
  pending transactions on the bank-client route): use their current labels. While either is [?],
  the behaviour that depends on it handles "unknown" as the SPEC says and assumes no value.
- ADR 0009: accept or propose a revision in the plan phase, with reasons.
- Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
- The config fields the SPEC needs (`ingest`, `profiles.<id>.pending_match`,
  `profiles.<id>.stable_id_field`) were delivered by T010: `IngestConfig`, `BankProfile.pending_match`
  and `BankProfile.stable_id_field` are in `src/config/types.ts` (checked in the repo 2026-12-13).
- Out of scope: tests for the config server URL/key (separate follow-up task).
- Owner decisions at the T019 spec interview (behaviour, 2026-12-13), written as the SPEC's T019
  amendment:
  - Booked items dated outside the batch window are ignored (step 1a, D20, E16), not rejected or keyed.
  - Invalid calendar dates fail the batch with a new `IngestError` kind `invalid-date` (D21, E17).
  - Day arithmetic uses a private helper inside `src/ingest`, no dependency, not exported (§Dates,
    D22, D23, E18–E20). It is replaced when `src/core` specifies dates.
  - A stable-id pending item whose text or fields change without an amount change is still ignored
    until booking, as approved (now listed under Out of scope).
- Spec-writer clarification [L]: strings are compared in UTF-16 code-unit order, and "fields sorted
  by name" in the fingerprint means `[name, value]` pairs in that order. The approved text didn't pin
  this down, and record ids depend on it.
- When several validation errors apply, which one is returned is not specified; each test case has
  a single fault [L].
- `FetchedTransaction` is defined in ingest as the SPEC says, unless `src/core` already exports it
  (T005/T021) when the tests phase starts; then ingest re-exports the core type [L].
- No new public facts needed; no placeholders added to `data/facts.json`.
- Tests phase (2026-12-13): `FetchedTransaction` is defined in `src/ingest/types.ts`, since
  `src/core` does not export it yet [V] (checked in the repo). The test oracle builds stored records
  directly from SPEC § Keys rather than through the implementation [L]. Booked items default
  `transactionDate` to the booking date in the builders [L].
