---
id: T182
title: "Ingest: an incomplete answer keeps the imported day"
module: ingest
type: feature
risk: money
spec: src/ingest/SPEC.md#incomplete-answer
allow_deps: false
depends_on: [T181]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the first part of the spec of T181, `src/ingest/SPEC.md` § Incomplete answer. Afterwards a route can say that an answer with transactions is not complete. The import then stores what did arrive, leaves
`importedTo` where it is so that the next fetch asks for the same days again, and says so in the outcome of the run. § Incomplete answers of `src/adapters/sb1/SPEC.md` asks for this. The aggregator route keeps its
behaviour, and no route gives an incomplete answer yet: the SB1 route is the next task.

In scope:
- The change to the types and to the import of a stored response that the section describes, with its criteria, examples and a test for each invariant.
- The comment on `FetchBatch.window` in `src/core/types.ts`, as the spec words it. Only this comment changes there.
- The approved tests that the section names, and no other.
- The lines of the SPEC and of `src/ingest/CLAUDE.md` that say that this part is not built yet.

Not in this task:
- The SB1 route itself, the access token, the quota and `overlap_days` (the second part of the spec of T181).
- Showing an incomplete answer in the output of the import command, unless the changed types cannot compile without a line there; then only that line.
- Any change to the due rule, the order of a run, the keys, or the matching of pending to booked items.
- Any change to the form of the stored fetch state or of a stored raw response.

## Acceptance criteria (copied from the approved SPEC section)
From `src/ingest/SPEC.md` § Incomplete answer (specified in T181), § Acceptance criteria of an incomplete answer. PA7 and PA9 are more precise than in T181. The examples PX1 to PX8 and the invariants are in the same section. No approved test changes.

- [ ] PA1 **Types.** `incomplete` is an optional `readonly string[]` in the result of `BankRoute.parseTransactions` and in the kind `imported` of `ImportOutcome`.
      `createEnableBankingRoute` still gives exactly the keys `batch` and `leftOut`, and the outcome of a complete answer has exactly the keys it had. `index.ts` exports
      no new name.
- [ ] PA2 **Import.** After `importStored` of an incomplete answer, the records equal `applyPlan` of the earlier records and the plan of the batch with
      `pendingComplete` false; the events are those of that plan, each with `today`; the balance is saved; both pointers are null; `importedTo` and every other field
      of the state are unchanged; the raw response is still stored. The outcome has the four counts and the reasons in the order of the route. All of it is one commit.
- [ ] PA3 **Nothing vanishes.** A stored pending record inside the window that matches no item of an incomplete batch stays `pending` without an event
      `pending-vanished`, also when the batch has `pendingComplete` true. With the same batch, `pendingComplete` true and no reason, it becomes `vanished`.
- [ ] PA4 **Empty list.** With `incomplete` `[]` the import does the same as without the key: `importedTo` moves, `pendingComplete` counts, and the outcome has no
      key `incomplete`.
- [ ] PA5 **First import.** With `importedTo` null an incomplete answer leaves it null: `storedImportedTo` gives null, and `storedImportProgress` gives `never-imported` with
      the day of the attempt. A complete answer after it gives `imported` with its `window.to`.
- [ ] PA6 **Failures.** An incomplete answer whose plan gives an `IngestError`, whose batch is for another account, or whose commit fails with `storage` or with three
      conflicts, has the same outcome and leaves the same stored data as without the reasons: `failed`, no key `incomplete`, and the pointer stays. After one
      conflict it is imported as in PA2.
- [ ] PA7 **Leftover.** When the process ends between the raw commit and the import of an incomplete answer, the next run imports it without a request: `retried` has
      the reasons, `importedTo` stays, and the pointer is null. In the run after that, `retried` is null. This is also tested with a stored window that ends after
      `importedTo` (PX8, the second crash), because only there would a day that moves be seen.
- [ ] PA8 **Next window.** The clock is not put back here. In a run, the fetch after an incomplete answer has the same `from` as the one before it when `importedTo` is
      not null, also after several of them on different days, and `to` is its own day. When `importedTo` is null, `from` is `firstFetchDays` before the day of the fetch.
- [ ] PA9 **Complete after incomplete.** A complete answer with the items of the incomplete ones and more adds only the missing ones and moves `importedTo` to its
      `window.to`, also with look-alikes on one day (PX4). An item is missing when its `bookedKey` is not stored; look-alikes with different texts follow the rule of
      that name in "What follows". The balance of each response is saved for its own day.
- [ ] PA10 **Late response.** A late incomplete response is stored and not imported. When the newer response was incomplete and the late one is complete, the late one is
      not imported either, and `importedTo` stays. When it is not null, the next fetch covers the days of both; when it is null, the next fetch has the `from` of PA8.
- [ ] PA11 **Secrecy.** With markers in the amounts, texts, ids and raw response of an incomplete answer, no outcome holds one. Of the parser's result only the
      reasons and `leftOut` are in the outcome, beside the counts of the plan.
- [ ] PA12 **Examples and invariants.** PX1 to PX8 pass as tests, property tests check the invariants below, and every fixture carries `"_synthetic": true`. The
      comment on `FetchBatch.window` in `src/core/types.ts` is that of `src/core/SPEC.md`, and nothing else in that file changes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 steps of the plan are built.
- **Done:** the behaviour in `src/ingest/import-stored.ts`, and the two comments in `src/core/types.ts` and `src/ingest/types.ts`. Commit: `T182: import an incomplete answer without moving the imported day`. All 46 new
  tests pass, and no approved test changed. The diff of `src/core/types.ts` is that one comment.
- **Done before, in the tests phase:** 46 tests in 5 new files, and the types with their comments in `src/ingest/types.ts`. No approved test changed. Commit: `T182: hand-off tests`.
  - `src/ingest/incomplete-answer.types.test.ts`: PA1 (both types, the keys of the aggregator route) and the comment of PA12. The lists of exports in `imported-day.test.ts` and
    `dedup.boundaries.test.ts` already check that `index.ts` has no new name.
  - `src/ingest/incomplete-answer.import.test.ts`: PA2, PA3, PA4, PA5, PA9 (with look-alikes, also with different texts), PX1 to PX5.
  - `src/ingest/incomplete-answer.failures.test.ts`: PA6 (each `IngestError` that a batch can cause, another account, `storage`, one and three conflicts) and PA11.
  - `src/ingest/incomplete-answer.run.test.ts`: PA7 (both crashes of PX8, the second also without reasons), PA8 (PX6, PX7) and PA10.
  - `src/ingest/incomplete-answer.properties.test.ts`: the five invariants of the section, and those of § Invariants with the mark T182 on the records and on `storedImportedTo`.
  - Helpers: `fakePages`, `fakeRoute` and `answer` take reasons as an option, as the section allows; without it they do what they did. `partly` is the outcome of an incomplete answer.
- Proof: 46 tests in 5 files pass with the throwaway implementation. Shown to fail: 30 on the stubs, 14 on 21 deliberate faults, 2 by the type check only. Not checked (names that existed before): 0. Slow
  (over 1 s): none.
- **Next step:** the review of the branch. That nothing else in `src/core/types.ts` changes has no test: the review reads it in the diff.
- **Failing checks:** `pnpm check` as one command cannot pass in the AI sandbox, so its parts ran one by one. `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync` fail, known to fail in the AI sandbox only; the other
  18620 pass. `pnpm format:check` stops on a placeholder file of the sandbox that it may not read; Biome on `src` and `tests` passes. Types, lint, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** in the implement phase `src/ingest/import-stored.ts`, `src/ingest/types.ts`, `src/core/types.ts`, `docs/STATUS.md` and this file. In the plan phase `docs/tasks/T182-plan.md`. In the tests phase `src/ingest/types.ts`, `src/ingest/incomplete-answer.*.test.ts` (5),
  `tests/helpers/import-stored.ts` and `tests/helpers/import-run.ts`.

## Decisions and assumptions (with labels)
- It builds only what T181 approves. When that spec differs from this Goal, the spec holds. [U]
- It does not wait for T180: the tests use a stand-in for a route, so no SB1 parser is needed. [U]
- The stored fetch state needs no new field: `importedTo` only stays as it was, so stored data is not rewritten. [L] The spec of T181 confirms this.
- The risk is money: an imported day that moves too far would leave transactions out for good, and every sum after it would be wrong. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The section was compared with the code of the import, the run, the plan and the keys. It fits, and no behaviour in it changes. [V] (read on 2026-12-30)
- The comparison found two gaps in the text of the section. The first session only noted them here; the SPEC now closes them. The wording is the recommended one. [U]
  - In PX8 the window ended on the day that `importedTo` already had, so a wrong move of that day would have passed. PX8 has a second crash, on 03-11, and PA7 asks for it. [V] (read in the example X5 and in
    `src/ingest/import-stored.ts`)
  - "Adds only what was missing" did not say what happens to look-alikes of one day with different texts. Both records can end with the text of the same item, with an event `booked-changed`. "What follows" now
    says so, and PA9 and the invariant about sets of booked items refer to it. [V] (read in `src/ingest/keys.ts` and `src/ingest/plan.ts`)
- 12 criteria, so no split. [V] (read in `src/ingest/SPEC.md` § Acceptance criteria of an incomplete answer)
- No approved test changes: no test in `src/ingest` or `src/import-command` compares the exact type of the parser's result or of `ImportOutcome`, and the stand-in routes there give no reasons. [V] (searched on
  2026-12-30) That the code still compiles with the new optional key was not tried, because this role may not change code; the tests phase tries it. [L]
- The role of the implement phase may not write a `CLAUDE.md`, so the line in `src/ingest/CLAUDE.md` already says "built by T182". It is true once this task is merged. The SPEC already says so. [U]
- The comments that this task copies are those on `parseTransactions`, `ImportOutcome`, `importedTo` and `StoredImportProgress` into `src/ingest/types.ts`, and the one on `FetchBatch.window` into `src/core/types.ts`. [V]
  (read in § Acceptance criteria of an incomplete answer, "Approved text that changes")

Decided in the tests phase, in an unattended run:
- The code compiles with the new optional key, and `src/import-command/output.ts` needs no line. [V] (type check of 2026-12-30)
- The comments in `src/ingest/types.ts` are already those of the SPEC, because the types are the stubs of this phase. [U]
- PA6 compares two imports of the same stored response: the route gives reasons in one and none in the other. So the stored data can be compared in full. [U]

Decided in the plan phase, in an unattended run:
- An absent key and an empty list become the same value in one place, so that the plan, the imported day and the outcome cannot disagree on what is complete. [U]
- A route that gives something else than a list breaks its contract. It gives `failed` with `unexpected`, as other broken contracts of a parser do; no approved test has it. [U]
- One comment in `src/ingest/types.ts` lacks a space that the SPEC has. The implement phase adds it. [V] (read on 2026-12-30)

Decided in the implement phase, in an unattended run:
- The import checks with `Array.isArray` that the reasons are a list. Looking at the length alone, as the plan says, would take a number or an object for a complete answer and move the imported day. Null gives
  `unexpected` too; only an absent key counts as an empty list. No approved test has these cases. [U]
