# Plan: T019 Ingest dedup and pending-to-booked tests and implementation

Implement `ingestRules`, `planImport` and `applyPlan` in `src/ingest` so that the approved tests
(`src/ingest/dedup.*.test.ts`, tests gate passed) go green. Source of truth: `src/ingest/SPEC.md`
§Dedup (Keys, Dates), §Pending to booked, §Invariants, §Synthetic examples E1–E20. No new
dependency (`allow_deps: false`), no edits to tests, the test helpers, the fixture or the SPEC.

Checked against the approved tests on 2026-12-13: the property generators (pending dates
03-01..03-20, `asOf` 03-20), the expected records in `tests/helpers/ingest.ts`, the boundary bans
and the `src/core` money exports.

## ADR 0009: accepted as written

ADR 0009 (deterministic dedup keys as record ids, one pure `planImport`) is **accepted without
revision**. Reasons:
- The approved SPEC (T004, and the T019 amendment) and all 268 approved tests are built on it:
  record ids are keys, `planImport` is pure with `asOf` passed in, nothing is deleted.
- The T019 amendment strengthens its one weak point rather than changing it: step 1a (booked items
  outside the window are ignored) keeps ordinals stable, which is the ADR's "fetch windows must cover
  whole days" consequence.
- No alternative (random ids plus a lookup table, or a content hash) would keep both look-alikes and
  stay checkable as property tests without a clock or storage in ingest.
The status line (`proposed` → `accepted`, dated) is not a file this planner may write. Proposed:
the implementer sets it in step 7 if the role guard allows `docs/adr/`; otherwise it goes into a
follow-up status-sync chore like T016. Content stays unchanged either way.

## Decisions the implementation must follow (open SPEC questions from the tests phase)

Each one is the reading the approved tests need or the only reading that keeps the SPEC invariants.
- **Stale applies to records inserted in the same batch** (step 5 says "each record"). Required by
  the idempotence property: the generators insert pending items up to 19 days old against `asOf`
  2026-03-20; if step 5 skipped inserts, the second plan would emit `pending-stale` [V] (checked in
  `dedup.properties.test.ts`, 2026-12-13).
- **"Not seen in this batch" (step 3.2)**: a stored `pending` record is unavailable to 3.2 when its
  `pendingKey` equals the pending key of any item in the batch, or when it was already matched in
  step 2 or earlier in step 3. Computed up front from the whole batch, so the result does not depend
  on processing order (D5). This answers SPEC-QUESTION 2 for one batch: item X with P's original
  key matches P through 3.1; item Y can't take P through 3.2 [L].
- **Ordinal tie-break**: items with the same key-without-ordinal are sorted by fingerprint, then by
  `rawRef` (code-unit order). Equal fingerprints then get a fixed rawRef per ordinal, so D5 holds
  for them too (SPEC-QUESTION 1) [L]. Tests give one rawRef per batch, so they are unaffected.
- **Two pending items with the same stable-id key in one batch** (SPEC-QUESTION 3): the first in
  (key, fingerprint, rawRef) order is processed; the rest are ignored. Processing both would make the
  second update the first's insert, and the re-import would emit `pending-changed` again, breaking
  idempotence [L]. Not tested.
- **Stable-id amount change (step 3.1)** (SPEC-QUESTION 4): update `amount`, `description`,
  `fields`, `rawRef` and `lastSeen` from the delivered item, the same set as step 3.2; keep `id`,
  `pendingKey`, `stableId`, `transactionDate`, `status`, `staleFlagged` [L]. The test checks id,
  status, amount and the event only. A delivery whose amount is unchanged is ignored entirely (no
  `lastSeen` change), as §Out of scope and the description-only test require.
- **Revive (step 3.1, vanished)**: only `status` changes to `pending`; the other stored values stay,
  as example E9 expects (`{ ...record, status: "pending" }`) [V] (read in
  `dedup.examples.test.ts`, 2026-12-13). The record then counts as matched for step 4 and is
  checked for stale in step 5.
- **missing-field**: every transaction (pending and booked, inside or outside the window) must have
  every `dedupFields` name, and `stableIdField` when it is non-null, as a key of `fields` [L].
  Stored records are not checked for fields.
- **Validation order** (the SPEC leaves it open; tests have one fault each): `asOf` and window
  dates (`invalid-date`), then `invalid-window`, then each transaction by index (account,
  dates, booking date null, fields), then each stored record by index (account, dates). Dates are
  validated before `window.from > window.to` is compared [L].
- **Working state**: steps 2–5 run on a map id → record holding the stored records plus this plan's
  inserts, so step 3.1 sees a record that step 2 just booked (D11). At the end, a record that was
  stored and changed goes to `updates` (one final version even if two steps changed it), a new one
  to `inserts`; events sorted by id, then by the order of the `IngestEvent` union.

## Steps (at most 7)

1. **Date helper**: `src/ingest/dates.ts`. `isValidDate(s)` (regex `^[0-9]{4}-[0-9]{2}-[0-9]{2}$`,
   ASCII digits only, then month 1–12 and day ≤ days in month with the Gregorian leap rule),
   `dayNumber(date)` (days-from-civil integer arithmetic) and `daysBetween(a, b)`. No `Date`
   object, no package, not exported from `index.ts`. Done when `pnpm typecheck` passes and a
   scratch check of `2028-02-29` valid, `2027-02-29`/`2100-02-29` invalid, 02-26→03-03 = 5 days
   (2026) and 6 days (2028), 2026-12-25→2027-01-05 = 11 holds (verified finally by D21/D22 tests).
2. **Rules**: `src/ingest/rules.ts` with `ingestRules(profile, ingest)` per D1:
   `dedupFields` ← `profile.dedup_fields`, `pendingHasStableId` ← `profile.pending_has_stable_id`,
   `stableIdField` ← `profile.stable_id_field ?? null`, `matchWindowDays` ←
   `profile.pending_match?.window_days ?? ingest.pending_match_window_days`, `amountToleranceOre`
   likewise, `staleAfterDays` ← `ingest.pending_stale_after_days`. Wire it in `index.ts`. Done when
   `pnpm test -- src/ingest/dedup.rules.test.ts` passes.
3. **Keys and fingerprint**: `src/ingest/keys.ts`. `byCodeUnits` comparator (`<`, never
   `localeCompare`); `fingerprint(t)` = `JSON.stringify([amount, bookingDate, transactionDate,
   description, [[name, value] …] sorted by name])`; `stableIdOf(t, rules)`; booked and pending
   key bases without ordinal; `withOrdinals(items, baseOf)` that groups by base, sorts each group by
   (fingerprint, rawRef) and appends ordinal 0, 1, …; the `"s"` key gets no ordinal. Done when
   typecheck passes; the keys must equal the oracle in `tests/helpers/ingest.ts` (checked through
   the example tests in step 5).
4. **Validation**: `src/ingest/validate.ts` returning `IngestError | null` for (stored, batch,
   rules, asOf), in the order above: `invalid-date` (source and index as in §IngestError),
   `invalid-window`, `account-mismatch`, `missing-booking-date`, `missing-field`. Covers items that
   step 1a later leaves out. Done when `pnpm test -- src/ingest/dedup.validation.test.ts` passes
   except the `applyPlan` cases (step 6).
5. **planImport**: `src/ingest/plan.ts`, steps 1a–5 of §Pending to booked on the working state:
   1a drop booked items outside `[window.from, window.to]` before ordinals; 2 booked items in
   (bookingDate, booked key) order through 2.1 duplicate/`booked-changed` (only `lastSeen`
   changes), 2.2 stable id, 2.3 tolerance candidates (same `sign`, `withinTolerance`/`abs(subtract)`
   from `src/core`, `daysBetween(record.transactionDate, bookingDate)` in `[0, matchWindowDays]`,
   tie-break diff → transactionDate → id), 2.4 insert; 3 pending items in key order through 3.1,
   3.2, 3.3; 4 vanished only if `pendingComplete` and `transactionDate ≥ window.from`; 5 stale with
   `ageDays = daysBetween(transactionDate, asOf) > staleAfterDays`. Money only through `src/core`
   helpers; no literal for window, tolerance or age (all from `rules`). Done when
   `dedup.examples`, `dedup.booked`, `dedup.pending` tests pass.
6. **applyPlan and index**: `src/ingest/apply.ts`: `plan-mismatch` for an update of an unknown id
   or an insert of an existing id (also a duplicate id inside `inserts`), else replace updates,
   append inserts, sort by id with `byCodeUnits`. `index.ts` delegates to the three files, keeps the
   type re-exports and exactly three runtime exports, and drops the file-level eslint-disable. Done
   when `dedup.validation`, `dedup.boundaries` and `dedup.properties` tests pass.
7. **Whole check and hand-off**: run `pnpm check`; fix lint or type findings in the new files only;
   ADR 0009 status line per the section above; tick D1–D23 in the task file and update Progress.
   Done when `pnpm check` is green.

## Files to touch
- `src/ingest/dates.ts` (new): calendar validation and day differences, internal.
- `src/ingest/rules.ts` (new): `ingestRules`.
- `src/ingest/keys.ts` (new): code-unit comparator, fingerprint, keys, ordinals.
- `src/ingest/validate.ts` (new): `IngestError` checks for `planImport`.
- `src/ingest/plan.ts` (new): `planImport` steps 1a–5.
- `src/ingest/apply.ts` (new): `applyPlan`.
- `src/ingest/index.ts`: delegate to the files above; remove the stub eslint-disable.
- `docs/tasks/T019-ingest-dedup-pending-booked.md`: Progress and ticked criteria.
- `docs/adr/0009-deterministic-dedup-keys.md`: status line only, if the implementer's guard allows.
- Not touched: `src/ingest/types.ts`, all tests, `tests/helpers/*`, fixtures, `SPEC.md`, `package.json`.

## Acceptance criteria
- [ ] D1 rules merge: step 2, `src/ingest/dedup.rules.test.ts`.
- [ ] D2 idempotent re-import, also with new rawRefs: steps 3, 5, `dedup.examples` (E1, E11, E13),
  `dedup.properties` (idempotence).
- [ ] D3 look-alikes get ordinals 0 and 1: step 3, `dedup.booked`, `dedup.examples` (E1).
- [ ] D4 overlapping windows insert once: steps 3, 5, `dedup.booked`, `dedup.examples` (E2).
- [ ] D5 order independence: steps 3, 5 (sorted processing, up-front "seen" set), `dedup.properties`.
- [ ] D6 `booked-changed`, stored data kept: step 5, `dedup.booked`, `dedup.examples` (E11).
- [ ] D7 stable-id transition: step 5, `dedup.booked`, `dedup.examples` (E12).
- [ ] D8 tolerance and window bounds: steps 1, 5, `dedup.booked`, `dedup.examples` (E4–E6).
- [ ] D9 tie-break: step 5, `dedup.booked`, `dedup.examples` (E7).
- [ ] D10 no tolerance matching with stable ids: step 5, `dedup.booked`.
- [ ] D11 booked at most once, late pending ignored: step 5 (working state), `dedup.booked`,
  `dedup.properties`.
- [ ] D12 vanished on complete batches only, from `window.from`: step 5, `dedup.pending`, E5, E8.
- [ ] D13 revive, booked from vanished: step 5, `dedup.pending`, E9, E10.
- [ ] D14 pending changed without stable id: step 5, `dedup.pending`, E14.
- [ ] D15 stale once, boundary not stale: steps 1, 5, `dedup.pending`, E13.
- [ ] D16 missing booked record unchanged: step 5, `dedup.booked`.
- [ ] D17 every error kind, no plan on error: steps 4, 6, `dedup.validation`, E15.
- [ ] D18 no I/O, allowed imports only: steps 1–6, `dedup.boundaries`.
- [ ] D19 all examples pass, fixtures synthetic: step 5, `dedup.examples`, `pnpm check` (fixtures).
- [ ] D20 outside-window items ignored, edges included: step 5 (1a before ordinals), `dedup.booked`,
  `dedup.properties`, E16.
- [ ] D21 `invalid-date` with source and index: steps 1, 4, `dedup.validation`, E17.
- [ ] D22 calendar days over month end, year end, leap day: steps 1, 5, `dedup.pending`, E18–E20.
- [ ] D23 exactly the SPEC exports, no dependency: step 6, `dedup.boundaries`.

## Risks
- Pending-key reuse across batches: after step 3.2 moves record P from key K0 to K1, a later batch
  delivering an item with key K0 (and P no longer matching it) inserts a record with id K0, which
  equals P's id, so `applyPlan` returns `plan-mismatch` [L]. Not tested and not covered by the SPEC.
  Mitigation: the implementer does not invent a rule; this is listed for a SPEC follow-up (e.g. let
  3.1 also match a record by `id`). Within one batch the up-front "seen" set prevents it.
- The `"s"`-key duplicate rule and the ordinal rawRef tie-break are planner decisions [L], not SPEC
  text; they are the only choices found that keep D2 and D5. Recorded here for the owner; a SPEC
  note can follow.
- Boundary test bans `new Date()`, `crypto`, `localeCompare`, `Intl.`, `parseFloat` and `.toFixed`
  in source, also in comments only after stripping. The helper uses integer arithmetic, so none is
  needed [V] (read in `dedup.boundaries.test.ts`).
- Branded `Money`: amount differences use `subtract`, `abs`, `sign`, `withinTolerance` or
  `compare` from `src/core/index.ts` [V] (exports checked 2026-12-13); `ageDays` is a plain integer.
  `subtract` throws when the result leaves the safe-integer range, while `withinTolerance` compares
  in bigint [V] (`src/core/money.ts`). So the candidate filter uses `withinTolerance` first, and
  `abs(subtract(...))` runs only on candidates already within tolerance. A stable-id
  `amountDiff` over extreme synthetic amounts could still throw [L]; the tests use small amounts.
- Size: one module, six small files, all logic specified; fits one implementer session [L]. If
  step 5 runs long, steps 6–7 hand off cleanly because the other files are independent.
- The pending-related facts (`enable_banking.pending_date_range`, `sb1.personal_client.pending_transactions`)
  stay [?]; the rules don't depend on their values, and the plan assumes none.

## Check commands
- `pnpm test -- src/ingest/<file>` per step; `pnpm check:fast` after each step.
- `pnpm check` before `/end-session`.
