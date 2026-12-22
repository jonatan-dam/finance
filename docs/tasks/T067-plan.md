# Plan: T067 Ingest: due rule, fetch window and stored state

Source: `src/ingest/SPEC.md` § When a fetch is due, § Which dates, § Stored records, § Acceptance criteria › Schedule
(F1 to F6, F24 to F28) and the T067 lines of § Invariants. Approved tests, frozen: the five
`src/ingest/schedule.*.test.ts` files, `src/ingest/stored-records.test.ts`, and the three changed checks in
`src/ingest/dedup.boundaries.test.ts` and `src/ingest/dedup.amounts.test.ts`.

State at plan time [V] (local run, 2026-12-22): in `src/ingest` 224 tests fail and 337 pass. All 224 are in the six new
files, because `decideFetch`, `fetchWindow` and `storedRecords` are stubs in `src/ingest/index.ts`. `pnpm typecheck`
passes. The types and their exports are in place.

## Steps (at most 7)
1. Date helper: `src/ingest/dates.ts`. Done when `pnpm typecheck` passes and the dedup tests still pass.
   - Add `dateFromDayNumber(n)`, the inverse of `dayNumber` for the years 0000 to 9999: civil-from-days in integer
     arithmetic with `Math.floor`, the year padded to four digits. No `Date` object, as the file header says.
   - It is internal: do not export it from `index.ts`.
2. Fetch window: `src/ingest/schedule.ts` (new), `src/ingest/index.ts`. Done when `schedule.window.test.ts` and the
   `fetchWindow` part of `schedule.arguments.test.ts` pass.
   - Check first, each with a fixed message that names the argument: `today`, a non-null `importedTo` (`isValidDate`),
     `overlapDays` (safe integer from 0), `firstFetchDays` (safe integer from 1). Check both rule fields always.
   - Compute `from` as a day number. Compare it with the day number of `0000-01-01` before turning it into a date, so
     the largest safe integer also gives the `RangeError`. That message names the rule field used (`overlapDays` or
     `firstFetchDays`).
   - `from` is the smaller of that day and `today`; `to` is `today`.
   - In `index.ts`, replace the stub with a re-export.
3. Due rule: `src/ingest/schedule.ts`, `src/ingest/index.ts`. Done when all `schedule.*.test.ts` files pass.
   - An internal function gives the `LocalMinute` of `now` with `Intl.DateTimeFormat("en-US", ...)` and `formatToParts`.
     Set `calendar: "gregory"`, `numberingSystem: "latn"` and `hourCycle: "h23"` explicitly, so midnight is `00:00`.
   - Wrap only the constructor in `try`/`catch`. Its own message holds the time zone, so throw a new `RangeError` that
     names `timezone`, without a `cause`.
   - Refuse `now` when it is an invalid `Date`, when its UTC year is below 1969, or when the formatted local year is not
     from 1970 to 9999. The UTC year is needed because the formatted year has no era: 1971 BC reads as 1971.
   - Check `times` (not empty, each `HH:MM` by a pattern with `[0-9]`, strictly ascending with `<`) and `maxPerDay`
     (safe integer from 1). All checks run before rule 1, also when the consent is null.
   - Then rules 1 to 7 in the order of the SPEC, one early return each. Write rule 2 as "not (`now` < `validUntil`)" and
     rule 4 as "not (`now` ≥ `pausedUntil`)", so an unreadable value never leads to a fetch.
   - Compare (day, time) pairs as one text, `day` + space + `time`, with `<`. Yesterday is `dateFromDayNumber` of
     `dayNumber(today)` − 1.
   - In `index.ts`, replace the stub with a re-export.
4. Stored records: `src/ingest/stored-records.ts` (new), `src/ingest/validate.ts`, `src/ingest/index.ts`. Done when
   `stored-records.test.ts`, `dedup.boundaries.test.ts` and `dedup.amounts.test.ts` pass.
   - In `validate.ts`, only add `export` to `outOfRange`, so the amount limit stays in one place.
   - One table of checks, typed `{ readonly [K in keyof IngestRecord]: (value: unknown) => boolean }`, so the type checker
     reports a key that is missing in it. Use `isMoney` from `src/core/index.ts`, `outOfRange` and `isValidDate`.
   - A type guard then checks: an object, not an array; the same number of own keys as the table, each one present by
     `Object.hasOwn` (never `in`); each value; `id` and `accountId` against the expected ones; keys that fit the status.
   - `storedRecords` is `async`: one call of `imports.records`, the store's error returned as it is, and the documents
     themselves in the result (no copy, no sort). The first invalid record gives `{ kind: "stored-invalid" }`.
   - In `index.ts`, replace the last stub with a re-export; remove the stub comment, the `eslint-disable` line and the
     imports that are no longer used.
5. Full check: no further files. Done when every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the module: `pnpm exec biome format --write src/ingest`.
   - Confirm with `git diff --name-only` that no test, fixture, helper or SPEC changed.

## Files to touch
- `src/ingest/dates.ts`: `dateFromDayNumber`.
- `src/ingest/schedule.ts` (new): `decideFetch`, `fetchWindow` and their internal checks.
- `src/ingest/stored-records.ts` (new): `storedRecords` and the record check.
- `src/ingest/validate.ts`: `outOfRange` is exported inside the module; no other change.
- `src/ingest/index.ts`: re-exports in place of the three stubs.
- `docs/tasks/T067-ingest-due-rule-window-state.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/ingest/types.ts` (done in the tests phase), `src/ingest/plan.ts`, `src/ingest/keys.ts`,
`src/ingest/apply.ts`, `src/ingest/rules.ts`, `src/store`, `src/config`, `data/`, every test, fixture, helper and SPEC.

## Acceptance criteria
- [ ] F1 Rules in the order given: met by step 3, checked by `src/ingest/schedule.decide.test.ts`.
- [ ] F2 Due from the minute of a sync time, once per sync time: met by step 3, checked by
      `src/ingest/schedule.decide.test.ts` and `src/ingest/schedule.properties.test.ts`.
- [ ] F3 Yesterday's last sync time: met by steps 1 and 3, checked by `src/ingest/schedule.decide.test.ts` and
      `src/ingest/schedule.properties.test.ts`.
- [ ] F4 `daily-limit` and the new local day: met by step 3, checked by `src/ingest/schedule.decide.test.ts` and
      `src/ingest/schedule.properties.test.ts`.
- [ ] F5 Clock-change days: met by step 3, checked by `src/ingest/schedule.decide.test.ts` and
      `src/ingest/schedule.properties.test.ts`.
- [ ] F6 Windows across month ends, year ends and 29 February: met by steps 1 and 2, checked by
      `src/ingest/schedule.window.test.ts`.
- [ ] F26 Unreadable input never gives `fetch`; exact ends: met by step 3, checked by
      `src/ingest/schedule.decide.test.ts`.
- [ ] F27 Each `RangeError` case, no value in a message: met by steps 2 and 3, checked by
      `src/ingest/schedule.arguments.test.ts`.
- [ ] F24 `storedRecords`: met by step 4, checked by `src/ingest/stored-records.test.ts`.
- [ ] F28 Exports, purity and the `Intl` check: met by steps 2 to 4, checked by `src/ingest/schedule.exports.test.ts`,
      `src/ingest/dedup.boundaries.test.ts`, `src/ingest/dedup.amounts.test.ts` and `pnpm typecheck`.
- [ ] F25 (the part of this task) Examples R1 to R15, W1 to W4 and S1 to S6; the boundary test of D18: met by steps 2 to
      4, checked by `src/ingest/schedule.decide.test.ts`, `src/ingest/schedule.window.test.ts`,
      `src/ingest/stored-records.test.ts`, `src/ingest/dedup.boundaries.test.ts` and `pnpm fixtures:check`.

## Risks
- Security, a value in an error: the runtime's message for a bad time zone holds the zone [V] (checked on the local
  Node.js, 2026-12-22). Step 3 throws a new error without a `cause`. All messages are fixed texts.
- `pausedUntil` is read by `Date`, as the SPEC says. `Date` accepts some odd texts, such as a word and a number, and reads
  a time without a zone as the machine's local time [V] (checked on the local Node.js, 2026-12-22). Such a text could end
  a pause early. Mitigation: only the import run writes this field, and its check of a stored `FetchState` should accept
  only the exact UTC form. Noted for that task; not added here.
- `decideFetch` does not check the other fields of the state (`lastAttempt`, `countThatDay`). The owner placed that check
  in the import run [U: decision].
- The `RangeError` for a start before the year 0000: the SPEC does not say which argument the message names. Decided: the
  rule field used [U: decision]. The tests accept any name.
- The literals 1970, 9999 and 0000 are technical bounds from the SPEC, not facts. Use named constants with a comment.
- The boundary test refuses the text `fetch(`, `new Date()` without an argument, and every use of `Intl` except
  `Intl.DateTimeFormat` in module code [V] (repository source). Do not name a function `fetch`.
- A new `Intl.DateTimeFormat` for each call takes about 40 microseconds [V] (local measurement, 2026-12-22). That is fast
  enough for the tests and the run, so do not add a cache.
- Sandbox only: `format:check` stops on a placeholder file, which also stops `pnpm check`, and B11 and B14 of
  `src/actual-sync` fail. Run the parts one by one and report each result. Stage files by name.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/ingest` for this module only.
- `pnpm check` before `/end-session`; in the sandbox its parts one by one: `typecheck`, `lint`,
  `pnpm exec biome ci src/ingest`, `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`.
