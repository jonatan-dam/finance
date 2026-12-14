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
- **Phase and state:** spec phase done; draft awaiting the spec gate.
- **Done:** SPEC amendment T024 in `src/ingest/SPEC.md`: §Keys Record id (reuse suffix), §Amounts
  (`MAX_INGEST_AMOUNT`, new `IngestError` kind `amount-out-of-range`), steps 2.4 and 3.3, criteria
  D24–D28, invariants, examples E21–E23, out of scope, open questions. Dated amendment in ADR 0009;
  module CLAUDE.md invariants. Commit: "T024: hand-off spec".
- **Next step:** owner runs `pnpm task approve T024 spec` (or reject with a reason); then the tests
  phase writes tests for D24–D28 and E21–E23 (D1–D23 tests must stay green).
- **Failing checks:** none run (spec-only change).
- **Files changed:** `src/ingest/SPEC.md`, `src/ingest/CLAUDE.md`,
  `docs/adr/0009-deterministic-dedup-keys.md`, `docs/tasks/T024-ingest-reused-pending-key.md`,
  `docs/STATUS.md`.
- The two T019 SPEC-QUESTIONs are answered by this amendment (pending the spec gate).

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
