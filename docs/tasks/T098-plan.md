# Plan: T098 Alerts: decide which alerts are due

Source: `src/alerts/SPEC.md` § Alert conditions, AL1 to AL12, the invariants under "Alert conditions" and the examples A1 to A17, B1 to
B6 and P1 to P8. Approved tests, frozen: the six test files that the task file lists, `tests/helpers/alerts.ts` and
`fixtures/alerts/alert-examples.json`.

State at plan time [V] (local run, 2026-12-27): `src/alerts` has 117 tests; 112 fail, all on the three stubs in `src/alerts/index.ts`.
The 5 that pass are the ones of AL1 that read the source files or the types; they must stay green. `pnpm typecheck` passes. The types in
`src/alerts/types.ts` are complete.

## Steps (at most 7)
1. Keys and texts: new internal file `src/alerts/wording.ts`. Done when `pnpm typecheck` passes; the tests of steps 2 to 4 check it.
   - The constant `SUBJECT`, and one function per condition that gives an `Alert` with its key and text: consent ends soon (warning day,
     id), consent ended (id), balance gap (`to`, account id), check failed (account id).
   - Also the function for the key "check failed" alone, which `over` needs, so that each form of a key is written once.
   - Copy the texts exactly from § Texts. `day` only for 1. Numbers go into a text with `String(n)`, as the lint rules ask.
   - `to` is typed as `string` or `BalanceGap["to"]`. Do not import `src/core`: AL1 forbids it.
2. `balanceAlerts`: new file `src/alerts/balances.ts`; `src/alerts/index.ts` re-exports it in place of its stub. Done when
   `balance-alerts.test.ts` passes.
   - `import type` from `../reconcile/index.js`.
   - One loop over the checks. `error`: one alert "check failed" and nothing in `over`. Every other kind: that key in `over`. Only for
     `mismatch`: one alert for each gap with `confirmed: true`, in the order of `gaps`.
3. `planAlerts`: new file `src/alerts/plan.ts`; `index.ts` re-exports it. Done when the tests of `plan-alerts.test.ts` and
   `alert-conditions.properties.test.ts` that do not call `consentAlerts` pass.
   - Collect the due alerts in the order of `found` and `due` in a `Map` from key to text; the first one with a key counts. Collect the
     keys of all `over` lists in a `Set`.
   - `keysIfNotSent`: `sentKeys` without a key that is over and not due. New alerts: the due ones whose key is not in that result.
   - `lines`: the different texts of the new alerts, each at its first place (a `Set` keeps that order). No new alert: `message` is null.
   - `keysIfSent`: `keysIfNotSent` plus the keys of all new alerts, also those that share a line.
   - Both lists without repeats and sorted by one helper that compares with `<`, never `localeCompare`. Sort only new arrays.
4. `consentAlerts`: new file `src/alerts/consents.ts`; `index.ts` then holds only exports: remove the last stub, the `eslint-disable`
   line and the imports that only the stubs used. Done when `pnpm exec vitest run src/alerts` is green (117 tests).
   - Check everything first, also for an empty list: `warnDays` not empty and each a safe integer from 1; `timezone`; `now`; each
     consent that is not null (`validUntil` a valid `Date`, `id` not empty). Fixed texts that name the argument (`warnDays`, `timezone`,
     `now`, `validUntil`, `id`), without a value and without a `cause`: the runtime's own error for a time zone holds its name.
   - Build one `Intl.DateTimeFormat` per call, with `calendar: "gregory"`, `numberingSystem: "latn"` and numeric year, month and day.
     Read the parts with `formatToParts`, never from formatted text.
   - `now`: the formatted year has no era, so first refuse a UTC year below 1969, then a local year outside 1970 to 9999. The same
     method is in `localMinute` of `src/ingest/schedule.ts`; do not import it.
   - Then the rules in the order of the SPEC, per consent: null; `now` at or after `validUntil` (compare `getTime()`); local year of the
     end above 9999; days left; nearest warning day. Rule 2 comes before any formatting of the end, so an end before our era is never
     formatted.
   - Days left: the difference of two whole day numbers, each `Date.UTC(year, month - 1, day)` divided by the milliseconds of a day.
     That is exact and does not read the clock. Never divide the difference of the two times themselves.
   - Nearest warning day: one loop that keeps the lowest number that is not below the days left. No sort of `warnDays` in place.
   - `over` is always an empty list.
5. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/alerts/wording.ts`: new, the subject and the keys and texts of the four conditions.
- `src/alerts/balances.ts`: new, `balanceAlerts`.
- `src/alerts/plan.ts`: new, `planAlerts`.
- `src/alerts/consents.ts`: new, `consentAlerts` with its checks and calendar days.
- `src/alerts/index.ts`: exports in place of the stubs.
- `docs/tasks/T098-alerts-decide-due.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/alerts/types.ts`, `src/alerts/SPEC.md`, `src/alerts/CLAUDE.md`, every other module, and every test file.

## Acceptance criteria
- [ ] AL1 Exactly the three functions and five types; only types from `src/reconcile`; no package, network, timer or clock: met by steps
      1 to 4, checked by `src/alerts/alert-conditions.exports.test.ts` and `pnpm typecheck`; no new dependency: `git diff` in step 5.
- [ ] AL2 At most one alert, for the nearest warning day; none after the year 9999: met by step 4, checked by
      `src/alerts/consent-alerts.test.ts` and `src/alerts/alert-conditions.properties.test.ts`.
- [ ] AL3 Before, at and after the end; null; order; `over` empty: met by step 4, checked by the same two files.
- [ ] AL4 Calendar days in `timezone`: met by step 4, checked by `src/alerts/consent-alerts.test.ts`.
- [ ] AL5 A new consent id gives new keys: met by steps 1, 3 and 4, checked by `src/alerts/consent-alerts.test.ts`.
- [ ] AL6 One alert per confirmed gap, none for the other kinds: met by step 2, checked by `src/alerts/balance-alerts.test.ts`.
- [ ] AL7 `error` gives "check failed", every other kind gives its key in `over`: met by step 2, checked by
      `src/alerts/balance-alerts.test.ts`.
- [ ] AL8 Exact texts and subject, nothing of the input in a message: met by steps 1 to 4, checked by `src/alerts/plan-alerts.test.ts`
      and `src/alerts/alert-conditions.properties.test.ts`.
- [ ] AL9 Only new alerts, one message, the two lists of keys: met by step 3, checked by `src/alerts/plan-alerts.test.ts` and
      `src/alerts/alert-conditions.properties.test.ts`.
- [ ] AL10 Keys that are over, unknown keys, order without repeats: met by step 3, checked by the same two files.
- [ ] AL11 `RangeError` for each wrong input, without a value; every valid `Date` accepted as `validUntil`: met by step 4, checked by
      `src/alerts/consent-alerts.input.test.ts`.
- [ ] AL12 The examples: met by steps 2 to 4, checked by `src/alerts/consent-alerts.test.ts`, `src/alerts/balance-alerts.test.ts`,
      `src/alerts/plan-alerts.test.ts` and `pnpm fixtures:check`.

## Risks
- Privacy: a message leaves the machine later. Only `wording.ts` makes texts, and its only variable in a text is the warning day. The
  functions log nothing. The property test of AL8 checks every line.
- Stored keys: the forms of the keys become stored data, so a wrong form could not be corrected later without a plan. They are written
  once, in `wording.ts`, exactly as in § Keys, and the tests compare them as text.
- Years without an era: `Intl` gives the year 2026 before our era as `2026` [V] (run locally, 2026-12-27). The check of the UTC year for
  `now`, and rule 2 before the formatting for `validUntil`, cover this.
- The calendar day of `src/ingest` is now computed in a second place. AL1 allows no import from there, and the SPEC asks for days, not
  for a shared helper. Moving dates to `src/core` is a later task.
- The bounds 1970 and 9999 and the milliseconds of a day are technical constants from the SPEC, not rates, limits or tax values. Give
  them names.
- The proof of the tests phase counts 116 tests, 111 of them failing on the stubs; the run at plan time gives 117 and 112 [V] (run
  locally). Why they differ by one is not known [?]. Expect 117 at step 4.
- `pnpm format:check` can report that it cannot read `.mcp.json`. That is a sandbox placeholder, and the exit code is still 0 [V] (run
  locally). Never stage it or the other placeholders; add files by name.

## Open questions
None

## Check commands
- `pnpm exec vitest run src/alerts` after steps 2 to 4; until step 4 is done, tests that call `consentAlerts` still fail.
- `pnpm check:fast` after step 4.
- `pnpm check` before `/end-session`.
