---
id: T024
title: "Ingest: reused pending key and amountDiff range"
module: ingest
type: feature
risk: money
spec: src/ingest/SPEC.md#dedup
allow_deps: false
paths: []
created: 2026-12-14
---
## Goal
Decide in the SPEC what happens when a bank reuses a pending key, and the allowed amountDiff range
for matching pending to booked; then tests and implementation.

## Acceptance criteria (copied from the approved SPEC section)

From `src/ingest/SPEC.md` §Acceptance criteria, Amendment (T024). D1–D23 stay as approved and must
keep passing.

- [ ] D24 Reused pending key (E21): a stored `pending` record whose `id` is pending key K1 but whose `pendingKey` is K2 (after a step 3.2 re-key), with a batch that delivers pending items with keys K2 and K1, gives exactly one insert: `id` = canonical JSON of `[...K1, "r", 1]`, `pendingKey` = K1, `status: "pending"`. The stored record is unchanged, no event is emitted, `applyPlan` succeeds, and planning the same batch against the result gives an empty plan.
- [ ] D25 Freed key of a booked record (E22): a stored `booked` record with `id` K1 and `pendingKey` K2 stays unchanged when a pending item with key K1 arrives; the item is inserted with `id` `[...K1, "r", 1]` and `pendingKey` K1, and `applyPlan` succeeds.
- [ ] D26 The suffix takes the smallest free `n`: when ids K1 and `[...K1, "r", 1]` are both taken by stored records whose `pendingKey` is something else, a new item with key K1 gets `id` `[...K1, "r", 2]`. A key whose plain id is free gets no suffix (all earlier examples keep their ids).
- [ ] D27 For any stored set with distinct ids and any batch, a successful `planImport` gives a plan that `applyPlan` accepts (never `plan-mismatch`); in the result, ids are distinct and no two records share a non-null `pendingKey`. (Property test; the stored sets are built by applying earlier generated plans.)
- [ ] D28 `planImport` returns `amount-out-of-range` with the right `source` and `index` when a transaction (also one dated outside the window) or a stored record has `|amount| > MAX_INGEST_AMOUNT`; an error gives no plan. Amounts of exactly `±MAX_INGEST_AMOUNT` are accepted, and on the stable-id path a pair at `+MAX_INGEST_AMOUNT` booked and `−MAX_INGEST_AMOUNT` pending gives `amountDiff` `2 × MAX_INGEST_AMOUNT` without throwing (E23). `IngestEvent` gains no kind; `src/ingest/index.ts` exports the same names as before.

## Progress / hand-off (written by /end-session)
- TEST-DISPUTE: src/ingest/dedup.reuse.test.ts > "D24 E21 reused pending key: a re-keyed pending record
  still holds id K1 > the inserted record has amount −10000 and the stored record is unchanged by
  applyPlan", "D25 E22 freed key of a booked record > applyPlan succeeds and keeps the booked record
  as it was" and "D25 E22 freed key of a booked record > reached through planImport: insert K1, re-key
  to K2, book it, then deliver K1 again": each expects the `applyPlan` result to be
  `[record with id K1, record with id [...K1, "r", 1]]`. The approved SPEC says the `applyPlan` result
  is "sorted by id" (§Public API) in UTF-16 code-unit order (§Keys, String order), and the approved
  invariant test in `src/ingest/dedup.properties.test.ts` ("output is sorted by id") checks that order.
  A suffixed id is the key's JSON with `,"r",1]` in place of the final `]`, and `,` (0x2C) sorts before
  `]` (0x5D), so `[...K1, "r", 1]` always comes before K1. No implementation can pass both. Suggested
  fix at the tests gate: compare the `applyPlan` result in id order (`[freshFirst(K1_R1), storedE21]`
  and `[freshFirst(K1_R1), bookedE22]`) or compare it as a set. The implementation agrees with the SPEC
  order; the inserts and plans these tests check already match.
- **Phase and state:** implement phase blocked by the TEST-DISPUTE above; it goes back to the tests gate.
  Plan steps 1–4 and step 5's comment are done; step 6 (`pnpm check`) waits on the dispute.
- **Done (implement):** commits "T024: validate amounts against MAX_INGEST_AMOUNT" (internal constant
  and amount checks in `validate.ts`), "T024: give new records a reuse-suffixed id when their key is
  taken" (`recordId`/`reuseId` in `keys.ts`; in `plan.ts`, inserts use `recordId`, `collisions` is
  removed and `matched` uses the new id), and "T024: name the T024 amendment in index.ts; record test
  dispute". Earlier phases: spec, tests and plan (commits "T024: hand-off spec/tests/plan").
- **Next step:** once the tests gate fixes the three disputed expectations, run
  `pnpm test -- src/ingest` (expect all green without code changes), then `pnpm check` (plan step 6)
  and `/end-session T024`.
- **Failing checks:** `pnpm test -- src/ingest`: 3 failed (only the disputed D24/D25 `applyPlan`
  order checks), 3565 passed. D26–D28, D23 and every other D24/D25 case pass. `pnpm check` was not run.
- **Files changed (implement):** `src/ingest/validate.ts`, `src/ingest/keys.ts`, `src/ingest/plan.ts`,
  `src/ingest/index.ts`, `docs/tasks/T024-ingest-reused-pending-key.md`, `docs/STATUS.md`.
- SPEC-QUESTION (still open, from the tests phase): in step 2.1, does "the booked key is already
  stored" mean a record's `bookedKey` only, or also a record's `id`? The plan keeps `bookedKey` only.
  This matters only for hand-built stored sets, and with the suffix the result is accepted either way.
- Follow-up: the `src/ingest/SPEC.md` status line still calls the T024 amendment "draft, awaiting spec
  gate". This needs a SPEC sync chore.

## Decisions and assumptions (with labels)
- Owner brief (2026-12-14): feature, module ingest, risk money, no new dependencies [V].
- Background: the two open SPEC-QUESTIONs in `docs/tasks/T019-ingest-dedup-pending-booked.md`
  (Progress section) [V]:
  - A pending key freed by a step 3.2 re-key and delivered again in a later batch currently fails
    with `plan-mismatch`; the SPEC should state the expected result (for example, step 3.1 also
    matching by `id`), followed by a regression test.
  - On the step 2.2 stable-id path, an amount difference outside the safe-integer range makes
    `subtract` throw a RangeError; either add an `IngestError` kind or state in the SPEC that
    adapter amounts are bounded.
- Synthetic fixtures only, each with `"_synthetic": true`. Money is integer øre.
- Owner decisions at the T024 spec interview (behaviour, 2026-12-14), written as the SPEC's T024
  amendment [V]:
  - Reused pending key: a new record whose key is already taken as an id gets a deterministic reuse
    suffix `[...key, "r", n]`, smallest free `n ≥ 1` (§Keys, Record id). Not chosen: step 3.1
    matching by `id` (ambiguous when both keys are in one batch), and a new error (the account would
    stay stuck).
  - amountDiff range: step 1 validates every transaction and stored amount against
    `MAX_INGEST_AMOUNT = floor(Number.MAX_SAFE_INTEGER / 2)` with a new `IngestError` kind
    `amount-out-of-range` (§Amounts). Not chosen: an error only on overflow, or a bound stated in the
    SPEC without a check.
  - No new `IngestEvent` kind for a suffixed insert.
- Spec-writer analysis [L], from reading `src/ingest/plan.ts`: only step 2.2 can produce an unsafe
  difference. The step 2.3 and 3.2 differences are within the tolerance, which is `Money`, and
  `withinTolerance` compares in bigint. Only steps 2.4 and 3.3 can insert, and with distinct stored
  ids a booked key cannot collide in practice; the suffix rule still covers both steps.
- `MAX_INGEST_AMOUNT` is derived from the `Money` range, not a rate or limit, so it is not a fact in
  `data/` [L]. No placeholders added to `data/facts.json`.
- ADR 0009 got a dated amendment (reuse suffix, amount bound), awaiting this spec gate; no new ADR.
- D27's property test needs generated stored sets reached through `applyPlan`, so that they hold the
  same invariants as real stored state [L].
- Plan decisions (2026-12-14):
  - The new id is chosen against the working map (stored records plus earlier inserts), so no insert
    can collide. The `collisions` path in `plan.ts` goes away [L].
  - Step 3.3 must add the new id, not the plain key, to `matched`. Otherwise step 4 would mark the
    suffixed insert `vanished` [V] (from reading `plan.ts`).
  - The amount check compares plainly against ±`MAX_INGEST_AMOUNT`, with no core call that could
    throw. It runs after the existing checks for each item, transactions before records [L].
