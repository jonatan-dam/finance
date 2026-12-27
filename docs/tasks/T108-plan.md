# Plan: T108 Alerts: the alert for an import that fails or stops

Source: `src/alerts/SPEC.md` § Import that fails or stops, IA1 to IA10, the invariants under "Import that fails or stops" and the examples
I1 to I24 and Q1 to Q6. Approved tests, frozen: every `*.test.ts` in `src/alerts`, `tests/helpers/import-alerts.ts`,
`tests/helpers/alerts.ts` and the files in `fixtures/alerts/`.

State at plan time [V] (local run, 2026-12-27): `src/alerts` has 293 tests; 128 fail in the three `import-alerts*.test.ts` files, on the
stub in `src/alerts/index.ts`, and 165 pass and must stay green. `pnpm typecheck` passes. The types are already in `src/alerts/types.ts`.

## Steps (at most 7)
1. Key and text: `src/alerts/wording.ts`. Done when `pnpm typecheck` passes; the tests of step 3 check the content.
   - `importStoppedKey(accountId)` gives `import-stopped:<account id>`, and `importStopped(accountId)` gives the `Alert`. Two functions, as
     for "check failed", because `over` needs the key alone. The form of the key is written once.
   - Copy the text exactly from the SPEC. Add § Import that fails or stops and T108 to the comment at the top of the file.
2. Shared day helpers: new file `src/alerts/days.ts`; `src/alerts/consents.ts` imports them. Done when
   `pnpm exec vitest run src/alerts/consent-alerts src/alerts/alert-conditions` is green, without a change of behaviour.
   - Move `FIRST_LOCAL_YEAR`, `LAST_LOCAL_YEAR`, `MS_PER_UTC_DAY`, `LocalDay`, `dayFormat`, `localDay` and `requireToday` as they are, with
     their comments and messages. Export only what another file uses. The body of `consentAlerts` does not change.
   - Add `storedDayNumber(day, name)`: the number of a stored `YYYY-MM-DD` day on the same scale as `LocalDay.dayNumber`, or `RangeError`
     with a fixed text that holds `name` and no value.
   - It first tests the form with `/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/`, then parses `<day>T00:00:00.000Z`, and accepts the day only when the time
     is not NaN and the first ten characters of `toISOString()` equal the input. Test for NaN before `toISOString()`, which throws its own
     error. Not `Date.UTC`: see Risks.
   - `days.ts` imports no value from another module.
3. `importAlerts`: new file `src/alerts/import-stopped.ts`; `src/alerts/index.ts` re-exports it in place of the stub. Done when
   `pnpm exec vitest run src/alerts` is green (293 tests).
   - First check everything, in a pass of its own over all accounts: `maxAgeDays` is a safe integer from 1, `dayFormat(timezone)`,
     `requireToday(now, format)`, and for each account a valid `consentEnd` and a real `to` or `lastTried`. This pass also gives the age of
     each stored day: `today.dayNumber` minus `storedDayNumber`. Accounts without a consent or with an ended one are checked too.
   - Then the rules, in the order of the table. Rules 1 and 2: `consentEnd` is null, or it is a `Date` and `now` is at or after it. An
     `"unreadable"` consent goes on to rules 3 to 8.
   - Rules 3 to 8: a `switch` over `progress.kind` without a `default`, so that a new kind fails the type check. Too far away is
     `Math.abs(age) > maxAgeDays`.
   - `due` and `over` are new lists at every call, in the order of the accounts. No argument is changed.
   - Every message is a fixed text with the name of the argument or field (`maxAgeDays`, `consentEnd`, `to`, `lastTried`). No value, no
     account id and no `cause`.
   - From another module, only `import type` from `../core/index.js`, and only where a type is needed.
   - `index.ts` then holds only exports: remove the stub, both `eslint` comments and the type import that only the stub used.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/alerts/wording.ts`: the key and the text of "import stopped".
- `src/alerts/days.ts` (new): the day helpers moved from `consents.ts`, and `storedDayNumber`.
- `src/alerts/consents.ts`: imports the moved helpers; nothing else.
- `src/alerts/import-stopped.ts` (new): `importAlerts` with its checks and rules.
- `src/alerts/index.ts`: an export in place of the stub.
- `docs/tasks/T108-alerts-import-stopped.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/alerts/types.ts`, `balances.ts`, `tax-card.ts`, `plan.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module,
and every test file.

## Acceptance criteria
- [ ] IA1 The exports, only types from `src/core/index.ts`, and the rest of AL1: met by steps 1 to 3, checked by
      `src/alerts/alert-conditions.exports.test.ts`, `src/alerts/import-alerts.test.ts` and `pnpm typecheck`.
- [ ] IA2 Nothing in `due` or `over` without a consent or from its end on; one millisecond before the end, rules 3 to 8 apply: met by
      step 3, checked by `src/alerts/import-alerts.test.ts` and `src/alerts/import-alerts.properties.test.ts`.
- [ ] IA3 `imported`: the alert from an age of `maxAgeDays` + 1 in either direction, else exactly the key in `over`: met by step 3, checked
      by the same two files.
- [ ] IA4 Calendar days in `timezone`, also when the clock changes, across 29 February and between two time zones: met by steps 2 and 3,
      checked by the same two files.
- [ ] IA5 `never-tried` and `never-imported`: met by step 3, checked by the same two files.
- [ ] IA6 `stored-invalid`, and an `"unreadable"` consent: met by step 3, checked by the same two files.
- [ ] IA7 The exact key and text, the same for every cause, no value of the input in the text, and the order of the accounts: met by steps 1
      and 3, checked by the same two files.
- [ ] IA8 With `planAlerts`, planned once, planned again after a run in which it is over, one line for several accounts: met by steps 1 and
      3, checked by the same two files.
- [ ] IA9 `RangeError` for each wrong input, also without a consent or an account, without the value; 0000-01-01 and 9999-12-31 accepted:
      met by steps 2 and 3, checked by `src/alerts/import-alerts.input.test.ts`.
- [ ] IA10 The examples I1 to I24 and Q1 to Q6: met by steps 1 to 3, checked by `src/alerts/import-alerts.test.ts` and
      `pnpm fixtures:check`.

## Risks
- `src/alerts/consents.ts` changes, while the task leaves out a change to `consentAlerts`. The plan reads that as a change of behaviour: the
  helpers only move, so that the calendar day of `now` is worked out in one place. Its tests are frozen and must stay green after step 2
  [U: decision].
- `Date.UTC` reads the years 0 to 99 as 1900 to 1999, so it would give a wrong age and no error. Parsing the ISO text gives the right number
  for 0000-01-01, 0000-02-29 and 0099-12-31 [V] (local run, 2026-12-27). For today `Date.UTC` stays safe, because `now` is in 1970 or later.
- `Date` parsing does not refuse 2026-02-30: it gives 2026-03-02 [V] (local run, 2026-12-27). Hence the comparison with the input in step 2.
- Privacy: the key holds an account id and the input holds days. Neither goes into a text, an error or a log. The error of the runtime for a
  time zone holds its name; `dayFormat` already drops it, and it moves unchanged.
- A missed alert: a mistake in rules 1 and 2, or a wrong `over`, would hide an import that has stopped. The property tests compare every
  result with the whole table of rules.
- Stored keys: the form of the key becomes stored data, so a wrong form could not be corrected later without a plan. The tests compare it as
  text.
- IA1 looks for the one file that declares `importAlerts`. No other file of the module, comments included, may hold the text
  "function importAlerts".
- The limit is the argument `maxAgeDays`; the default of 3 days stays in `src/config` and is not written here. No new dependency.
- `pnpm check:fast`, and so the Stop hook, fails until step 3 is done. Do steps 1 to 3 in one session.
- B11 and B14 (9 tests of `src/actual-sync`) fail in the AI sandbox only, by earlier hand-offs [L]; not run for this plan.
- The sandbox puts placeholder files in the working tree. Never stage them; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after step 1; the tests of the stub still fail then.
- The command of step 2 after step 2.
- `pnpm exec vitest run src/alerts` and `pnpm check:fast` after step 3.
- `pnpm check` before `/end-session`.
