---
id: T068
title: "Ingest: aggregator route and import of a stored response"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#import-of-a-stored-response
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build the parts that the import run of `src/ingest/SPEC.md` § Order of a run stands on:
- `createEnableBankingRoute` (§ Aggregator route) gives one bank's access through the aggregator adapter.
- `importStored` (§ Import of a stored response) takes the raw responses that an account's stored state points to, and
  saves the transactions, events and balance in one commit, so that a repeated or interrupted import never gives
  duplicates. It is internal until the run uses it.
- Both the stored `FetchState` and a stored raw response are checked before use (§ Import of a stored response, "Checks
  on read").

Not in this task:
- `runImport` and everything about when to fetch: attempts, the daily limit, pauses, expired consents, deleting old raw
  responses, and overlapping runs (F7 to F10, F12 to F16, F18 to F22, X1 to X6). This is a follow-up task.
- The consent command, the import command with its composition root, and reading stored records in the push command.
- Alerts, the balance check (reconcile), and a route for the SB1 adapter.
- Changes to the store, to config, to the due rule and fetch window, or to the approved dedup and pending-to-booked
  rules.

## Acceptance criteria (copied from the approved SPEC section)
The tests of `importStored` import it from its file and use a real store in a temporary directory, or a fake
`ImportRepository` where a store error or a conflict is needed.
- [ ] F23 `createEnableBankingRoute` behaves as in §Aggregator route for each `EbError` kind, for an account without a
      link, for an answer with no result, two results or another account's result, and for an adapter that rejects;
      tested with a fake adapter. Each `fetchAccount` calls `fetchAccounts` once with exactly one link and the given
      window, and not at all without a link. Two links with one account id or one `uid` throw `RangeError`.
- [ ] F29 After `importStored`, `storedRecords` equals `applyPlan` of the earlier records and the plan of the batch; the
      stored events equal the plan's events in order, each with `today`; the balance is saved for the raw response's day,
      also when `today` is later; both pointers are null; `importedTo` is the later of the old value and `window.to`;
      every other field of the state is unchanged; the raw response is still stored; and the outcome has the right
      counts. All of it is one commit.
- [ ] F30 Null pointers give `none`, `none` and no commit, so a second call right after a successful one changes nothing.
      When the pointers name two different responses, each part uses its own response, `rawRef` and day.
- [ ] F11 Importing a newer response with the same data adds no record, update or event, and `importedTo` moves to its
      `window.to`. A second balance of one day replaces the first; a balance of another day adds one.
- [ ] F17 When the transactions fail, by a parser error, a parser that throws, an `IngestError` or a batch for another
      account, the outcome has the code of §Import of a stored response, the balance is still saved, and the records,
      the events, `importedTo` and `pendingTransactions` are unchanged. When the balance fails in one of these ways, the
      transactions are still imported and `pendingBalance` stays. When both fail, there is no commit.
- [ ] F31 A state that breaks any rule of "Checks on read" gives `stored-invalid` for both parts and no commit. Tested for
      each field with a wrong type and each rule, a missing key and an extra key, a saved `null`, and `pausedUntil`
      without a zone, without milliseconds, with another offset, and as a date only.
- [ ] F32 A raw response that breaks any rule of "Checks on read" (no pages and a null for the named part included) gives
      `stored-invalid`, and one that is not in the store gives `raw-missing`, for the parts that name it. An invalid
      stored record gives `stored-invalid` for the transactions only. Stored data are not overwritten.
- [ ] F33 After one or two conflicts, the import succeeds on the newest state and records, and nothing is stored twice.
      After three, each part that is not `none` is `failed` with `conflict`, and there is no fourth commit. Records read
      at another revision than the state count as a conflict. A part whose pointer changed between two tries is `none`.
- [ ] F34 A store error other than `revision-conflict` gives `storage` for the parts that the codes table names, and so
      does a store call that rejects. `importStored` never rejects.
- [ ] F35 No outcome, error or thrown message of the route and of `importStored` contains a marker placed in an amount, a
      description, a record id, a raw response, a link's `uid` or a thrown error. Neither writes to `console`.
- [ ] F36 `index.ts` also exports the function `createEnableBankingRoute` and the types `RouteError`,
      `RawTransactionPages` and `BankRoute`, and not `importStored`. The boundary test of D18 passes without a change to
      its source checks. The tests phase may change exactly two checks in approved tests, their titles and comments
      included: the lists of exported functions (D23 in `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`),
      which then have seven names.
- [ ] F25 (the part of this task) The examples A1 to A5 and I1 to I9 pass as tests; every fixture carries
      `"_synthetic": true`. The boundary test of D18 still passes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement: done, all six steps of the plan. No approved test, fixture or helper was changed.
- **Done:** commits "T068: aggregator route", "T068: share the checks of stored documents", "T068: check a stored state
  and raw response" and "T068: import a stored response, with conflicts".
- **Next step:** the review of the branch (`/review-task`, `/security-pass`).
- **Failing checks:** `pnpm check` stops at `pnpm test` in the AI sandbox: 9 tests fail, all B11 and B14 of
  `src/actual-sync`, which this task does not touch; they failed before it too. The other 8870 tests pass, all 765 of
  `src/ingest` included. The parts of `pnpm check` after `test` were run on their own, and all pass: `test:tools`,
  `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`. `typecheck`, `lint` and `format:check` pass.
- **Files changed:** `src/ingest/route.ts`, `src/ingest/shape.ts`, `src/ingest/stored-checks.ts`,
  `src/ingest/import-stored.ts` (all new), `src/ingest/stored-records.ts`, `src/ingest/schedule.ts`,
  `src/ingest/index.ts`, this file and `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Risk is security: the task handles raw bank responses, stored bank data and links to accounts. It passes amounts on,
  but calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- The merged § Schedule is the starting point and is not reopened, except for errors found in the spec phase [U].
- Decided by the owner in the interview (2026-12-22) [U: decision]:
  - Size: the original scope had 18 criteria, so the task is split in two. T068 is the route, the checks on read and the
    import of a stored response (12 criteria); `runImport` is a follow-up task. The task got a new title and `spec:`
    anchor; the file name is unchanged.
  - The route's method is `fetchAccount`, not `fetch`, so the approved boundary test (D18) keeps its check as it is.
  - A response that arrives after a newer one was stored is kept but not imported. The merged text would have imported
    it over newer data. This is built with the run (F18).
- Decided in the spec session, for the owner to check at the gate [U]:
  - `importStored` is internal, in `src/ingest/import-stored.ts`. It never rejects; a state that cannot be read gives
    `failed` for both parts.
  - The check of a stored state covers how its fields fit together, not only their types: counts, the order of `raws`,
    and pointers that name an entry in `raws`. `pausedUntil` must equal its own `toISOString()` form. An account with an
    invalid state is not fetched until it is repaired, and no repair tool exists yet.
  - A stored transactions part without any page is invalid: it would mark every pending item as vanished.
  - A parsed batch or balance for another account fails with `account-mismatch`. For an account without records,
    `planImport` alone would not notice it.
  - Two links with the same `uid` are refused, because one account would be imported twice.
- Clarified in the text of the run, for its own task [U]: the order of the skip reasons, when the clock is read, which
  arguments are wiring errors, the outcome when the raw commit fails, that a store call that rejects counts as `storage`,
  and that a later `pausedUntil` is never shortened.
- `Date` also reads texts in other forms than UTC with milliseconds, and a time without a zone as local time [V] (checked
  on the local Node.js, 2026-12-22).
- Decided in the tests phase [U]:
  - `tests/helpers/import-stored.ts` loads `src/ingest/import-stored.ts` at the first call, because the file does not
    exist yet. The type check does not compare its signature with the SPEC; the tests do so only by calling it.
  - F35 covers a thrown error's text, so when the adapter rejects, `fetchAccount` must reject with an error whose
    message and causes hold none of the adapter's text.
  - "Each part that is not `none`" in F33 includes a part that failed for another reason in each try: after three
    conflicts it is `conflict`.
- The lint rule on imports also refuses `../adapters/enable-banking/index.js`, which the module rules allow. The stub
  and `route.test.ts` turn it off for that line [V] (`pnpm lint`, 2026-12-22). The rule's pattern is the owner's to fix.
- Decided in the plan phase [U]:
  - `storedRecords` does not return the revision, so its check of the documents becomes an internal function that the
    import uses too. The behaviour of `storedRecords` does not change.
  - Records at another revision than the state are a conflict also when they are not valid: the revision comes first.
  - A raw response that another run deletes during a try gives `raw-missing`, without a new try. Nothing is written for
    that part.
- Built in the implement phase as the plan recommends, for its two open questions; no test covers either [U]:
  - When both pointers name one raw response of which one part is null, only the null part is `stored-invalid`.
  - A state that cannot be read or is not valid in a later try gives `failed` for both parts, also for a part that was
    `none` in the first try.
- `src/ingest/shape.ts` also holds the small checks for a string, a string or null, and a date, because the records, the
  state and the raw response all use them [U].
- No new public fact is needed; `data/facts.json` is unchanged [V] (repository source, 2026-12-22).
