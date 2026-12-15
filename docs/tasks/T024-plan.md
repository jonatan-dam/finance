# Plan: T024 Ingest: reused pending key and amountDiff range

Spec: `src/ingest/SPEC.md` §Keys "Record id (T024)", §Amounts (T024), §Pending to booked steps 1,
2.4, 3.3, §Invariants, §Acceptance criteria Amendment (T024). Approved tests:
`src/ingest/dedup.reuse.test.ts` (D24–D27), `src/ingest/dedup.amounts.test.ts` (D28), and the
D23 kind list in `src/ingest/dedup.boundaries.test.ts`. They are frozen. Baseline (2026-12-14, this
branch): `pnpm test -- src/ingest` gives 23 failed (all T024), 3545 passed [V].

Type, risk: feature, money. `allow_deps: false`: no new dependency. The `IngestError` kind
`amount-out-of-range` already exists in `src/ingest/types.ts` (tests phase); `index.ts` keeps its
exports.

## Steps (at most 7)

1. **Amount bound constant**: `src/ingest/validate.ts`. Add an internal, non-exported
   `MAX_INGEST_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / 2)`, written as that expression (no
   numeric literal), with a comment pointing to SPEC §Amounts. It is derived from the `Money`
   range, not a rate or limit, so it is not a fact in `data/` (SPEC §Amounts). Do not add it to
   `index.ts`. Done when the type check passes and `index.ts` is unchanged.

2. **Amount validation in step 1**: `src/ingest/validate.ts`. In the transaction loop, after the
   existing checks for each transaction, return
   `{ kind: "amount-out-of-range", source: "transaction", index }` when
   `t.amount > MAX_INGEST_AMOUNT || t.amount < -MAX_INGEST_AMOUNT`. Do the same in the stored-record
   loop with `source: "record"`. Plain comparisons, so no float arithmetic on money and no core call
   that could throw. The check runs on all of `batch.transactions`, before step 1a filters, so
   booked items outside the window are covered. Keep the order in the file header (dates and window,
   then transactions by index, then records by index) and add "amount" to that comment. Done when
   `pnpm test -- src/ingest/dedup.amounts.test.ts` passes, including the MAX_SAFE_INTEGER stable pair
   (it now returns an error before `subtract` is reached).

3. **Reuse-suffix helper**: `src/ingest/keys.ts`. Add an internal `reuseId(key: string, n: number): string`
   that returns `JSON.stringify([...(JSON.parse(key) as KeyPart[]), "r", n])`, canonical JSON as in
   §Keys. Also add `recordId(key, isTaken: (id: string) => boolean): string`: it returns `key` when
   `key` is not taken, else `reuseId(key, n)` for the smallest `n ≥ 1` that is not taken. The loop
   ends because the taken set is finite. Done when the type check passes.

4. **Use the helper at steps 2.4 and 3.3**: `src/ingest/plan.ts`.
   - Replace `insert`. A new record's `id` is `recordId(k.key, (id) => work.has(id))`. `work` holds
     exactly the stored records plus the earlier inserts of this plan, since ids are never removed,
     which matches the SPEC's "stored record or earlier insert in the same plan". `pendingKey` and
     `bookedKey` keep the plain key.
   - Remove the `collisions` array and its "review round 1" comment. With the helper an insert can no
     longer collide, so `inserts` is just `records().filter((r) => !storedIds.has(r.id))` sorted by id.
   - Step 3.3: replace `matched.add(k.key)` with `matched.add(<the new id>)`. Otherwise step 4 would
     mark the suffixed insert as `vanished`, and wrongly treat the stored holder of id K1 as matched.
   - Inserts keep their step order (step 2 in (bookingDate, booked key) order, then step 3 in
     pending-key order), so `n` does not depend on the order of `batch.transactions` (D27).
   - Update the header comment of `planImport` to name T024.
   Done when `pnpm test -- src/ingest/dedup.reuse.test.ts` passes.

5. **Regression run and comments**: run `pnpm test -- src/ingest`. D1–D23 must stay green: plain ids
   are unchanged whenever the key is free, and no test expects `planImport` output to fail
   `applyPlan` (D17 uses hand-built plans) [V]. Update the comment in `src/ingest/index.ts` to list
   the T024 amendment. Comment only; exports unchanged (D28 checks this). Done when all ingest tests
   pass.

6. **Full check and hand-off**: `pnpm check`. Then record in the task's Progress the files changed,
   the decisions below and the follow-ups listed in Risks, and run `/end-session T024`.

## Files to touch

- `src/ingest/validate.ts`: internal `MAX_INGEST_AMOUNT`; `amount-out-of-range` checks for
  transactions and stored records; header comment.
- `src/ingest/keys.ts`: internal `reuseId` and `recordId` helpers.
- `src/ingest/plan.ts`: inserts at steps 2.4 and 3.3 use `recordId`; `collisions` removed;
  `matched` uses the new id; comments.
- `src/ingest/index.ts`: comment only (names the T024 amendment); no export change.
- `docs/tasks/T024-ingest-reused-pending-key.md` (Progress) and `docs/STATUS.md`: at hand-off.

Not touched: `src/ingest/types.ts` (already has the error kind), `apply.ts`, all test files,
`SPEC.md`, ADRs, `data/`.

## Acceptance criteria

- [ ] D24 Reused pending key (E21): one insert `[...K1, "r", 1]` with `pendingKey` K1, stored record
  unchanged, no events, `applyPlan` succeeds, re-plan is empty. Met by steps 3–4. Checked by
  `src/ingest/dedup.reuse.test.ts` (D24 blocks, including the planImport/applyPlan history and batch order).
- [ ] D25 Freed key of a booked record (E22): booked record unchanged, item inserted as
  `[...K1, "r", 1]`, `applyPlan` succeeds. Met by steps 3–4. Checked by `dedup.reuse.test.ts` (D25 blocks).
- [ ] D26 Smallest free `n`; no suffix when the plain id is free; earlier examples keep their ids.
  Met by step 3 (`recordId`) and step 5 (regression). Checked by `dedup.reuse.test.ts` (D26 blocks)
  and the unchanged `src/ingest/dedup.examples.test.ts`.
- [ ] D27 Property: every plan from `planImport` is accepted by `applyPlan`, ids distinct, non-null
  `pendingKey`s distinct, `n` independent of batch order. Met by step 4 (allocation against `work`,
  `matched` by new id, step order). Checked by `dedup.reuse.test.ts` (D27 properties).
- [ ] D28 `amount-out-of-range` with the right `source` and `index` (also outside the window); ±M
  accepted; E23(b) `amountDiff` 2 × M without throwing; no new event kind; same exports. Met by
  steps 1–2 (and 5 for exports). Checked by `src/ingest/dedup.amounts.test.ts` and the D23 kind list in
  `src/ingest/dedup.boundaries.test.ts`.
- [ ] D1–D23 keep passing. Step 5, checked by `pnpm test -- src/ingest`; step 6, checked by `pnpm check`.

## Risks

- **`matched` keyed by the plain key** (current `matched.add(k.key)`): with a suffix this would let
  step 4 mark the new record `vanished`, and would mark the stored holder of K1 as matched. Step 4
  fixes it explicitly. [V] from reading `src/ingest/plan.ts`.
- **Step 2.1 duplicate lookup**: open SPEC-QUESTION from the tests phase, whether "the booked key is
  already stored" means `bookedKey` only or also `id`. Plan decision: keep the current
  `bookedKey`-only lookup. With the suffix, a hand-built stored set whose id equals a new booked key
  now gets a suffixed insert instead of `plan-mismatch`, which satisfies the T024 invariant
  either way. No approved test covers it [L]. Owner to confirm at the plan gate; any SPEC wording
  change is a later spec task.
- **Canonical form of the suffixed id**: `JSON.parse` then `JSON.stringify` of a key gives back the
  same prefix, because keys hold only strings, safe integers and nulls, and `-0` is already written
  as `0` [L]. The tests build the expected id the same way.
- **Validation order**: the SPEC leaves open which error wins. The plan checks amount after the
  existing checks for each item and keeps transactions before records. The D28 test with both
  amounts out of range accepts either error [V] (`dedup.amounts.test.ts`).
- **Removing `collisions`** changes no D1–D23 result: no approved test expects a `planImport` plan to
  fail `applyPlan` [V] (grep of `src/ingest/*.test.ts`).
- **SPEC status line**: `src/ingest/SPEC.md` still says the T024 amendment is "draft, awaiting spec
  gate". The implementer may not edit the SPEC. Record it as a follow-up for a SPEC sync chore
  (as T022 did for T019).
- **`MAX_INGEST_AMOUNT` not in `data/`**: per the approved SPEC §Amounts, it is a `Money` range
  bound, not a rate or limit [V] (SPEC). It relies on `Number.MAX_SAFE_INTEGER` being 2^53 − 1 [L].
- Size: 6 steps, one session. No split needed.

## Check commands

- `pnpm check:fast` after each step; `pnpm test -- src/ingest/dedup.amounts.test.ts` after step 2;
  `pnpm test -- src/ingest/dedup.reuse.test.ts` after step 4; `pnpm test -- src/ingest` at step 5.
- `pnpm check` before `/end-session`.
