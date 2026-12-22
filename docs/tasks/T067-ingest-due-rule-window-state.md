---
id: T067
title: "Ingest: due rule, fetch window and stored state"
module: ingest
type: feature
risk: security
spec: src/ingest/SPEC.md#schedule
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Build the first part of `src/ingest/SPEC.md` § Schedule: the pure functions `decideFetch` (may an account be fetched
now, and if not, why) and `fetchWindow` (which days to ask for), the types they need, and the checks on stored data.
`storedRecords` returns the checked records of one account from the store, or an error when a document is invalid
(F1 to F6 and F24). The spec phase also updates the SPEC text on two facts that now have values.

Not in this task:
- The import run and the aggregator route: `runImport`, `createEnableBankingRoute` and F7 to F23 and F25.
- The consent command, the import command, and reading stored records in the push command.
- Changes to the store, to config, or to the approved dedup and pending-to-booked rules.

## Acceptance criteria (copied from the approved SPEC section)
When and which dates:
- [ ] F1 `decideFetch` applies its rules in the order given: when several reasons apply, the first one is returned.
- [ ] F2 An account without an attempt is due at any time of day. Otherwise it is due from the minute of a sync time,
      once per sync time, and several missed sync times give one fetch. An attempt in the same minute as a sync time
      counts as made for it.
- [ ] F3 Before the first sync time of a day, yesterday's last sync time counts only when there are fewer sync times
      than `maxPerDay`.
- [ ] F4 `daily-limit` is returned at `countThatDay` = `maxPerDay` and not at one below; the count starts again on a new
      local day. Midnight is `00:00` of the new day.
- [ ] F5 On both clock-change days, a sync time in the skipped or the repeated hour gives exactly one fetch.
- [ ] F6 `fetchWindow` gives the windows of examples W1 to W4, across month ends, year ends and 29 February.
- [ ] F26 An invalid `validUntil` gives `consent-expired` and an unreadable `pausedUntil` gives `paused`, never
      `fetch`. At exactly `validUntil` the answer is `consent-expired`, and at exactly `pausedUntil` it is not `paused`.
- [ ] F27 Each `RangeError` case of §When a fetch is due and §Which dates throws, for `decideFetch` also when the
      consent is null. No message contains a consent id or a value from the arguments.

Stored records and exports:
- [ ] F24 `storedRecords` returns the checked records unchanged and ascending by id, `[]` for an account without data,
      `stored-invalid` when one record among valid ones breaks any rule of §Stored records (a missing key, an extra key,
      a wrong type, another account's id or another record's id, an amount or date that is not valid, keys that do not
      fit the status), and the store's error otherwise. The error is exactly `{ kind: "stored-invalid" }`, and the
      stored data and the revision are unchanged. A wrong account id rejects with `RangeError`.
- [ ] F28 `index.ts` exports the functions `applyPlan`, `decideFetch`, `fetchWindow`, `ingestRules`, `planImport` and
      `storedRecords` and no other value. It also exports the types `LocalMinute`, `FetchState`, `Consent`,
      `ScheduleRules`, `SkipReason`, `FetchDecision` and `WindowRules`. `decideFetch` and `fetchWindow` do no I/O and
      do not change their arguments. The tests phase may change exactly three checks in approved tests: the two lists of
      exported functions (D23 in `dedup.boundaries.test.ts`, D28 in `dedup.amounts.test.ts`), and the `Intl` check in
      `dedup.boundaries.test.ts`, which then allows `Intl.DateTimeFormat` for the time zone and still forbids
      `localeCompare` and every other use of `Intl`.
- [ ] F25 (the part of this task) The examples R1 to R15, W1 to W4 and S1 to S6 pass as tests; every fixture carries
      `"_synthetic": true`. The boundary test of D18 still passes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all five plan steps are finished.
- **Done:** commits "T067: date from day number helper", "T067: fetch window", "T067: due rule", "T067: checked stored
  records". No approved test, fixture, helper or SPEC changed. All 571 tests in `src/ingest` pass.
  `dateFromDayNumber` was also checked against `dayNumber` for every day of the years 0000 to 9999: no mismatch.
- **Tests, from the tests phase:**
  - `src/ingest/schedule.decide.test.ts`: F1 to F5, F26, examples R1 to R15 (F25).
  - `src/ingest/schedule.window.test.ts`: F6, examples W1 to W4 (F25), the invariant on `fetchWindow`.
  - `src/ingest/schedule.arguments.test.ts`: F27, each `RangeError` case and its message, and the accepted edges.
  - `src/ingest/schedule.exports.test.ts`: F28, the exported types, unchanged arguments, no I/O.
  - `src/ingest/schedule.properties.test.ts`: the invariant on `decideFetch` (at most `maxPerDay` fetches per local day,
    a sync time between two fetches).
  - `src/ingest/stored-records.test.ts`: F24, examples S1 to S6 (F25), the invariant on `storedRecords`; mostly on a real
    store in a temporary directory.
  - `src/ingest/dedup.boundaries.test.ts` (D23 list, `Intl` check) and `src/ingest/dedup.amounts.test.ts` (D28 list): only
    the three checks that F28 names. The two list tests have a new name, because the old ones named three functions.
- **Proof:** `pnpm test:prove` on 2026-12-22 printed: Proof: 302 tests in 8 files pass with the throwaway implementation.
  Shown to fail: 234 on the stubs, 2 on 23 deliberate faults, 2 by the type check only. Not checked (names that existed
  before): 64.
- **Next step:** run `pnpm check` outside the sandbox, then the code review and the security review.
- **Failing checks:** `pnpm check` as one command cannot pass in the sandbox, so its parts were run one by one:
  - `format:check`: stops on an unreadable placeholder file of the sandbox (`.mcp.json`); it reports no other problem,
    and `biome ci src/ingest` passes.
  - `test`: 8676 pass and 9 fail, all of them B11 (7) and B14 (2) of `src/actual-sync`, the known sandbox-only failures.
  - `typecheck`, `lint`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed (implement phase):** `src/ingest/dates.ts`, `src/ingest/schedule.ts`, `src/ingest/stored-records.ts`,
  `src/ingest/validate.ts`, `src/ingest/index.ts`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Scope is F1 to F6 and F24, as `src/ingest/SPEC.md` § Out of scope lists for this follow-up task [V] (repository
  source, 2026-12-22). The merged § Schedule is the starting point and is not reopened, except for errors found in the
  spec phase [U].
- Risk is security: the due rule limits how often bank data is requested, and `storedRecords` reads decrypted bank data
  from the store. Records hold amounts, but this task calculates none [U].
- `allow_deps: false`: the SPEC names nothing that needs a new dependency [L].
- The store tables (T065) and the config fields (T066) that this part builds on are merged [V] (repository source,
  2026-12-22).
- Text to correct in `src/ingest/SPEC.md`: § Config options and § Open questions still treat
  `enable_banking.rate_limit_pause` and `enable_banking.background_history_depth` as unknown. Both have had a value in
  `data/facts.json` since 2026-12-22 [V]. The code of this task reads neither fact [L].
- Decided by the owner in the interview (2026-12-22) [U: decision]:
  - The check of a stored `FetchState` is built with the import run, its only caller. This task only defines the type.
  - `storedRecords` checks shape and values: dates, amount range, the id it was stored under, and keys that fit the
    status. One invalid record fails the whole account.
  - Input that cannot be read never leads to a fetch: an invalid consent end gives `consent-expired`, an unreadable
    pause gives `paused`. Wiring errors throw `RangeError`.
  - The approved boundary test may allow `Intl.DateTimeFormat` and nothing else of `Intl`.
- Decided in the spec session, for the owner to check at the gate [U]:
  - `index.ts` exports only the names this task builds (F28); the run's types follow with the run.
  - The examples R and W belong here, with new ones R12 to R15 and S1 to S6; X1 to X6 stay with the run.
  - F26, F27 and F28 are new. The task has 11 criteria, so it is not split.
  - `decideFetch` accepts local years 1970 to 9999, a technical bound that keeps days in the form `YYYY-MM-DD`.
- The merged examples R1 to R11 and W1 to W4 were checked by hand against the rules, and no error was found [L].
- Every record that `planImport` makes from valid input passes the stricter check [L] (read from `src/ingest/plan.ts`,
  2026-12-22; the property test of § Invariants confirms it).
- The text on the two facts in `src/ingest/SPEC.md` is corrected; no new fact is needed, and `data/facts.json` is
  unchanged [V] (repository source, 2026-12-22).
- Decided in the plan session [U: decision]: when `from` would be before the year 0000, the `RangeError` message names
  the rule field used (`overlapDays` or `firstFetchDays`). The SPEC leaves it open, and the tests accept any name.
- For the import-run task: the check of a stored `FetchState` should accept `pausedUntil` only in the exact UTC form.
  `Date` also reads some odd texts, and a time without a zone as local time, which could end a pause early [V] (checked
  on the local Node.js, 2026-12-22).
- For the import-run task: the boundary test refuses the text `fetch(` in ingest sources, which `BankRoute.fetch` needs
  [V] (repository source, 2026-12-22). It is listed in `src/ingest/SPEC.md` § Open questions.
