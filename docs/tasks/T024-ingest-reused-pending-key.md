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
- **Phase and state:** tests phase done; tests await the tests gate. (Spec phase: SPEC amendment
  T024, ADR 0009 amendment, module CLAUDE.md; commit "T024: hand-off spec".)
- **Context:** the T019 implementation exists, so the new tests fail on wrong values, not on
  "not implemented". No function stubs were needed: `src/ingest/index.ts` is unchanged.
- **Type stub:** `src/ingest/types.ts` gains the `IngestError` kind `amount-out-of-range`
  (`source: "transaction" | "record"`, `index: number`) as in the SPEC, and the T024 note on
  `IngestRecord.id`.
- **Approved test changed (needed by the approved SPEC):** in `src/ingest/dedup.boundaries.test.ts`,
  the D23 check "IngestError has exactly the six SPEC kinds" now lists seven kinds, including
  `amount-out-of-range`. Without this change the type check fails. Nothing else in D1–D23 changed.
- **Test files:**
  - `src/ingest/dedup.reuse.test.ts`: D24 (E21, given as stored data and as a planImport/applyPlan
    history; order of the batch; again → empty), D25 (E22, also as a history), D26 (smallest free
    `n`: `r,2` when K1 and `r,1` are taken, `r,1` when only `r,2` is taken, the plain id when K1 is
    free), D27 (property: histories of 1–4 generated batches, each plan accepted by `applyPlan`,
    ids and non-null `pendingKey`s distinct, each inserted id follows § Keys Record id; shared and
    stable-id rules; idempotence; `n` independent of batch order). E21 and E22 are always included
    as fast-check `examples`. Fails now: the insert gets the plain id K1, so `applyPlan` returns
    `plan-mismatch`.
  - `src/ingest/dedup.amounts.test.ts`: D28 (E23a; ±(M+1) and ±MAX_SAFE_INTEGER transactions, booked,
    pending, and booked outside the window on either side; stored records at a given index;
    properties for any out-of-range amount at any index; stable pair at MAX_SAFE_INTEGER returns an
    error instead of throwing). Fails now: `planImport` returns `ok`, or throws `RangeError` for
    the MAX_SAFE_INTEGER pair.
- **Tests that pass now, by design (regression guards in the criteria):** D26's "plain id when K1
  is free"; D27's stable-id property (no step 3.2 re-key there, so no reuse); D28's "exactly ±M accepted",
  E23(b) (2 × M is still safe today), the in-range stable-pair property, and "same exports, no
  new event kind".
- **Not tested:** a collision at step 2.4 (booked insert). It needs a stored record whose id is a
  booked key but whose `bookedKey` differs, which no applied plan produces, and it is unclear
  whether step 2.1 "the booked key is already stored" looks at ids too.
  SPEC-QUESTION: in step 2.1, does "the booked key is already stored" mean a record's `bookedKey` only,
  or also a record's `id`? This only matters for hand-built stored sets.
- **Done:** the tests above; commit "T024: hand-off tests".
- **Failing checks:** `pnpm test`: 23 failed (all new T024 tests, by design until implementation),
  3545 passed. `pnpm typecheck`, eslint and biome on the changed files, `pnpm fixtures:check`: PASS.
- **Next step:** owner reviews at the tests gate; then the implement phase (reuse suffix in steps 2.4
  and 3.3, amount check in step 1). D1–D23 must stay green.
- **Files changed (tests phase):** `src/ingest/types.ts`, `src/ingest/dedup.boundaries.test.ts`,
  `src/ingest/dedup.reuse.test.ts`, `src/ingest/dedup.amounts.test.ts`, this task file,
  `docs/STATUS.md`.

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
