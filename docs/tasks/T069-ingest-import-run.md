---
id: T069
title: "Ingest: import run"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#order-of-a-run
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build `runImport` (`src/ingest/SPEC.md` § Order of a run): one import run over all banks and accounts, one at a time and
in the order given. For each account it imports what an earlier run left, deletes old raw responses, decides whether a
fetch is due, saves the attempt before the first request, stores the raw response before anything is parsed, and imports
it with `importStored`. The daily limit, pauses after a rate limit and expired consents always hold, and a crash or an
overlapping run never gives an extra attempt, a lost response or a duplicate.

In scope: F7 to F10, F12 to F16, F18 to F22, F37, and the part of F25 with the examples X1 to X9. F11 and F17 must also
hold in a run.

Not in this task:
- The consent command, the import command with its composition root, and reading stored records in the push command.
- Alerts, the balance check (reconcile), and a route for the SB1 adapter.
- Repairing a stored state that is not valid.
- Changes to the store, to config, or to the merged due rule, fetch window, aggregator route, import of a stored
  response, and dedup and pending-to-booked rules.

## Acceptance criteria (copied from the approved SPEC section)
Tests use a fake route, a fake clock and a real store in a temporary directory, or a fake `ImportRepository` where a
store error is needed. All data are synthetic. F11 and F17 of T068 also hold in a run.
- [ ] F7 `limit-above-fact`, `too-many-sync-times` and each `RangeError` case are returned or thrown before any call to
      the store or a route, also when `banks` is empty. As many sync times as `maxPerDay` are accepted. A `RangeError`
      goes before an error value, and `limit-above-fact` before `too-many-sync-times`.
- [ ] F8 The attempt is committed before `route.fetchAccount` is called. If `fetchAccount` never answers and a new run
      starts, the attempt counts and that sync time is not fetched again. If the commit fails, `fetchAccount` is not
      called: a `revision-conflict` gives `skipped`, `busy`, and any other error gives `error`, `storage`.
- [ ] F9 The raw response is committed before any parser is called for it. If that commit fails, no parser is called for
      it, `imported` is null and the outcome is `error`.
- [ ] F10 After a successful fetch, `storedRecords` equals `applyPlan` of the earlier records and the plan of the batch;
      the stored events equal the plan's events in order, each with its day; the balance is saved for the day of the
      attempt; `importedTo` is `window.to`; both pointers are null; and the outcome has the right counts. Fetching the
      same data again at the next sync time adds no record, update or event.
- [ ] F12 When only one part of a fetch fails, the other part is stored and imported. When both fail, no raw response is
      stored, `imported` is null, and `importedTo`, the records and the balances are unchanged.
- [ ] F13 `rate-limited` pauses only that account, by `retryAfterSeconds` when given (0 included), else by
      `rateLimitPauseMinutes` (also for a number that is negative or `NaN`); with both parts limited, by the longer one,
      and never by more than 31 days. A stored later `pausedUntil` is kept. The pause ends exactly at `pausedUntil`. The
      other accounts of the bank are still fetched.
- [ ] F14 After `consent-expired` no further request goes to that bank, in this run (also when the commit after the
      fetch fails) and in later runs, also when another account of the bank is first in the order; other banks go on.
      With a new consent id, fetching starts again. `now ≥ validUntil` and a missing consent give no request. The skip
      reasons come in the order of step 4.
- [ ] F15 After any other error, or a `fetchAccount` that throws, rejects or answers without the two results, the account
      is not fetched again before its next sync time. The last three give `unexpected` for both parts.
- [ ] F16 A crash after the raw commit and before the import commit is repaired by the next run without a request, also
      when the account is paused, not due or without consent, or the response is older than `rawRetentionDays`. When the
      next run is on the same day, the end state is the same as without the crash. After a failed import of the
      transactions, the account is still fetched when it is due, also when an invalid stored record is the cause; that
      fetch uses the same `from`, and its response replaces the pointer.
- [ ] F18 Two runs at the same time on one store make one attempt per account and sync time and give the same records as
      one run. A second run that commits during the first run's fetch does not make the first run lose its response. If
      the second run stored a newer raw response in that time, the first run's response is stored, in its place in
      `raws`, and not imported: both parts of `imported` are `none`. After 3 conflicts in a row, in step 3 or step 6, the
      outcome is `conflict`, and there is no fourth commit.
- [ ] F19 Raw responses are deleted once their day is before `today − rawRetentionDays`, and not on that day itself, for
      every account in the input that is not `stopped`, fetched or not. One that a pointer names is imported first; when
      that fails, it is deleted all the same and the pointer becomes null.
- [ ] F20 An invalid stored state, or a store error when the run itself reads the state or commits in steps 1 to 5,
      gives `error` for that account and no request, with `retried` as §Order of a run says; stored data are not
      overwritten, and the next account is still handled. An error inside `importStored` shows in `retried` or
      `imported` only.
- [ ] F21 Accounts are handled in the order given and never at the same time. `report` gets each outcome once, in order,
      as soon as the account is finished, and `runImport` returns the same list, with one outcome per account, also when
      `report` throws. After `stopped()` turns true or throws, the started account is finished and the rest are
      `stopped`. A `now()` that fails at the start of a later account gives `skipped`, `clock` for it; one that fails
      after the route has answered does not lose the response.
- [ ] F22 No outcome, error or thrown message contains a marker placed in an amount, a description, a record id, a raw
      response, a link uid, a consent id or a thrown error. The module writes nothing to `console`.
- [ ] F25 (the part of this task) The examples X1 to X9 pass as tests; every fixture carries `"_synthetic": true`. The
      boundary test of D18 still passes.
- [ ] F37 `index.ts` also exports the function `runImport` and the types `ImportBank`, `ImportRunInput`, `ImportDeps`,
      `ImportOutcome`, `FetchOutcome`, `AccountOutcome` and `ImportRunError`, and still not `importStored`. The boundary
      test of D18 passes without a change to its source checks. The tests phase may change exactly two checks in
      approved tests, their titles and comments included: the lists of exported functions (D23 in
      `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`), which then have eight names.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done; all 7 steps of the plan are built, and no approved test, fixture or helper changed.
- **Done:** commits "T069: share helpers inside the ingest module", "T069: pure changes of the fetch state" and
  "T069: import run over all banks and accounts". All 948 tests of `src/ingest` pass.
- The approved tests, from the tests phase (commit "T069: hand-off tests"):
  - `src/ingest/import-run.arguments.test.ts`: F7, and the types of F37.
  - `src/ingest/import-run.examples.test.ts`: F25, the examples X1 to X9, with the aggregator route over a fake adapter.
  - `src/ingest/import-run.storing.test.ts`: F8, F9, F10 (with F11 in a run) and F12 (with F17 in a run).
  - `src/ingest/import-run.limits.test.ts`: F13, F14, F15, and the daily limit from the config or the fact.
  - `src/ingest/import-run.recovery.test.ts`: F16 and F19.
  - `src/ingest/import-run.overlap.test.ts`: F18; fast-check orders the store calls of two runs.
  - `src/ingest/import-run.errors.test.ts`: F20 and F22.
  - `src/ingest/import-run.order.test.ts`: F21.
  - `src/ingest/import-run.properties.test.ts`: the invariants about sequences of runs with crashes, clock steps and
    failing requests: the daily limit, requests per attempt, `importedTo`, no older data within a run, no duplicates.
  - `dedup.boundaries.test.ts` (D23) and `dedup.amounts.test.ts` (D28): the two lists, now with eight names (F37).
  - Shared: `tests/helpers/import-run.ts` and `fixtures/ingest/run-setup.json`.
- Proof: 274 tests in 11 files pass with the throwaway implementation. Shown to fail: 177 on the stubs, 2 on 34
  deliberate faults, 1 by the type check only. Not checked (names that existed before): 94.
- **Next step:** code review and security review of the branch, then the merge gate.
- **Failing checks:** `pnpm check` stops at `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync` fail, known to fail
  inside the AI sandbox only; the other 9053 pass. The parts after it were run on their own and pass: tool tests, golden
  tests and the three scans. Type check, lint and format check pass too.
- **Files changed:** `src/ingest/import-run.ts` (new), `src/ingest/run-state.ts` (new), `src/ingest/index.ts`,
  `src/ingest/schedule.ts`, `src/ingest/import-stored.ts`, this file, `docs/STATUS.md`.
- SPEC-QUESTION: (built as the plan recommends: yes, it may have been read) § Order of a run says that nothing is read for a `stopped` account, and also that the states of all
  accounts of a bank are read at its start. The tests ask for no store call at all only when `stopped()` is true from
  the start of the run; whether an account that is stopped later may have been read at the start of its bank is not
  tested.

## Decisions and assumptions (with labels)
- Risk is security: the task controls when requests are sent and handles raw bank responses, stored bank data and
  consent ids. It passes amounts on, but calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- The scope is the follow-up task that T068 split off (`src/ingest/SPEC.md` § Out of scope). The merged text of
  § Order of a run is the starting point and is not reopened, except for errors found in the spec phase [U].
- Decided by the owner in the interview (2026-12-22) [U: decision]:
  - Size: the task has 16 criteria and is not split. They all describe one function, and its safety rules depend on each
    other. The tests phase may need more than one session.
  - A response that an earlier run left is imported before old raw responses are deleted. The merged text had the other
    order, so a response could be deleted unread after a long stop. Steps 2 and 3 of § Order of a run are swapped.
  - A failed import of a leftover response never stops the next fetch, also when stored data are the cause.
- Decided in the spec session, for the owner to check at the gate [U]:
  - A `bankId` that occurs twice is a wiring error, because the rule for expired consents holds per bank. So is a
    `rawRetentionDays` that goes back before the year 0000.
  - When both error values apply, `limit-above-fact` is returned.
  - A state that cannot be read at the start of a bank does not stop the bank's other accounts.
  - A `now()` that fails later in the run gives `skipped`, `clock`; after an answer, the earlier `now` is used, so the
    response is kept. A `stopped()` that throws counts as true.
  - No commit when both parts failed and nothing has to be saved. For a late response, both parts of `imported` are
    `none`.
  - An `error` ends the account at that step; `retried` is kept if the import before it was done.
  - F37 says which names `index.ts` exports and which two approved checks may change. X7 to X9 are new examples.
- Error found in the merged text: the invariant about crashes said that the records are equal. `rawRef` can differ, since
  it names the response that was imported first, and bank data that change between runs can give other ids. The invariant
  is now limited to that [L].
- No new public fact, config option or ADR is needed; ADR 0019 still holds [L].
- Decided in the plan session, for the owner to check at the plan gate [U: decision] (see Risks in the plan):
  - Only the outer shape of the route's answer is checked before it is stored; the rest is left to `importStored`.
  - A state that cannot be read after the request gives `error` with its code, as a failed commit does.
  - An expired consent that an overlapping run saves later stops only that account in this run.
- Decided in the implement session [U: decision]:
  - The states at the start of a bank are read only until one has the expired consent, and not at all without a consent,
    since more reads cannot change the answer.
  - The checks of `overlapDays` and `firstFetchDays` are the ones inside `fetchWindow`; the run does not repeat them.
