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
- TEST-DISPUTE: src/ingest/dedup.pending.test.ts > D22 match windows and stale age count calendar days (month end, year end, 29 February) > "E18: 2026-02-26 + 5 days is 2026-03-03 (booked), + 6 is 2026-03-04 (not)": the second half expects no events. But the stored pending record (02-26, `staleFlagged: false`) stays `pending` (`pendingComplete: false`), and with `asOf` 2026-03-20 it is 22 days old, more than `staleAfterDays` 10. SPEC step 5 and D15 require one `pending-stale` (ageDays 22). The SPEC's E18 row also uses the shared `pendingComplete: true`, which would make the record `vanished` instead. Possible fixes: expect the stale event, use `pendingComplete: true` and expect `pending-vanished`, or compare only the inserts and booked events.
- TEST-DISPUTE: src/ingest/dedup.pending.test.ts > D22 match windows and stale age count calendar days (month end, year end, 29 February) > "E19: 2028-02-26 + 5 days is 2028-03-02 (booked), 2028-03-03 is 6 days (not)": same cause. The pending record (2028-02-26) stays `pending` and with `asOf` 2028-03-10 it is 13 days old, more than 10, so SPEC step 5 requires `pending-stale` (ageDays 13). The test expects no events, and the SPEC's E19 row expects `pending → vanished` (shared `pendingComplete: true`).
- **Implement session (2026-12-13):** plan steps 1–6 done and committed ("T019: add internal date helper
  and ingestRules", "T019: implement keys, validation, planImport and applyPlan"). Of 298 ingest tests,
  296 pass and only the two disputed tests above fail. Typecheck and eslint on `src/ingest` pass.
  Step 7 (`pnpm check`, ADR 0009 status line, ticking D1–D23) waits for the dispute to be resolved.
- **Phase and state:** plan: done, awaiting the plan gate (`pnpm task approve T019 plan`).
  spec and tests: done, gates passed (earlier sessions).
- **Done:** `docs/tasks/T019-plan.md` (7 steps; new files `dates.ts`, `rules.ts`, `keys.ts`,
  `validate.ts`, `plan.ts`, `apply.ts` in `src/ingest`, `index.ts` delegates; no dependency).
  ADR 0009 is **accepted as written**, with reasons in the plan. The plan's decisions were checked
  against the approved tests (property generators, helper oracle, boundary bans, core money exports).
  Commit: "T019: hand-off plan".
  Earlier tests phase: 268 tests in `src/ingest/dedup.{examples,booked,pending,validation,rules,properties,boundaries}.test.ts`,
  oracle `tests/helpers/ingest.ts`, fixture `fixtures/ingest/shared-setup.json`, stubs in
  `src/ingest/index.ts` and `types.ts` (commit "T019: hand-off tests").
- **Next step:** owner reviews the plan at the plan gate; then the implement phase follows plan steps 1–7.
- **Failing checks:** the behavioural ingest tests fail with "not implemented" (expected until
  implemented); typecheck, lint and fixtures:check passed at the tests hand-off. This session changed docs only.
- **Files changed:** `docs/tasks/T019-plan.md`, `docs/tasks/T019-ingest-dedup-pending-booked.md`, `docs/STATUS.md`.
- SPEC-QUESTION (answered in the plan as implementation decisions; a SPEC note can follow):
  ordinal tie-break for equal fingerprints is rawRef [L]; step 3.2 uses an up-front "seen in batch"
  set, so item X with P's original key matches P through 3.1 [L]; duplicate "s" keys in one batch:
  the first in (key, fingerprint, rawRef) order wins, the rest are ignored [L]; a stable-id amount change
  updates amount, description, fields, rawRef, lastSeen [L]; stale applies to records inserted in
  the same batch [V, required by the idempotence property over generated dates].
- SPEC-QUESTION (open, plan Risks): a pending key freed by a step 3.2 update in one batch and
  delivered again in a later batch would be inserted with an id that already exists (`plan-mismatch`).
  Not tested; needs a SPEC follow-up, for example letting 3.1 also match a record by `id`.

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
