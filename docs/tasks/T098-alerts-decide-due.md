---
id: T098
title: "Alerts: decide which alerts are due"
module: alerts
type: feature
risk: security
spec: src/alerts/SPEC.md#alert-conditions
allow_deps: false
depends_on: [T089, T096]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can decide which alerts are due for consents that end soon or have ended, and for the result of the balance check. It turns the
ones that were not sent before into one message with fixed texts, and says which keys to remember. This builds § Alert conditions of
`src/alerts/SPEC.md` (AL1 to AL12, approved in T096): the pure functions `consentAlerts`, `balanceAlerts` and `planAlerts` with their
types. It is the first follow-up task in § Out of scope there, and builds on the type `AccountBalanceCheck` of `src/reconcile` (T089).

Not in this task:
- § Tax-card gap (`taxCardAlerts`, TA1 to TA4): it needs a type of `src/tax` that does not exist yet, and has its own task.
- Remembering the keys in the store, sending a message, and the command that reads the config, the consents and the store.
- A change to the behaviour of `src/reconcile`, `src/consent-command`, `src/config` or `src/store`.

## Acceptance criteria (copied from the approved SPEC section)
§ Alert conditions, its invariants and the examples A1 to A17, B1 to B6 and P1 to P8 are in `src/alerts/SPEC.md`. No criterion needs a
store, a config or a network.

- [ ] AL1 `src/alerts/index.ts` exports exactly the functions `consentAlerts`, `balanceAlerts` and `planAlerts` and the types `Alert`,
      `AlertConditions`, `ConsentEnd`, `AlertMessage` and `AlertPlan`. The module's files import, apart from each other, only types
      from `src/reconcile/index.ts`; they use no package, `node:` built-in, network, timer or clock, and there is no new dependency.
- [ ] AL2 A consent that has not ended gives no alert when it has more days left than every warning day, or when the day of its end in
      `timezone` is after the year 9999. Else exactly one is due, for the lowest warning day that is not below the days left, whatever
      the order of `warnDays` and with repeated numbers.
- [ ] AL3 At `validUntil` and after it, only "consent ended" is due, also for an end before 1970. One millisecond before an end up to the
      year 9999, only "consent ends soon" is due. Null gives no alert, and the other entries keep their order. `over` is empty.
- [ ] AL4 Days left are calendar days in `timezone`: the result changes at midnight there, also in a week in which the clock changes in
      either direction, and it differs between two time zones where their calendar days differ.
- [ ] AL5 A consent with a new id gives alerts with new keys, so `planAlerts` plans them although those of the old id were sent.
- [ ] AL6 `mismatch` gives one alert per confirmed gap, in order, with the key from the account and `to`, and none for a gap that is not
      confirmed. `equal`, `unconfirmed` and `unknown` with each reason give none, whatever `newerNotCompared` is.
- [ ] AL7 `error` with each code gives the one alert "check failed" of the account and no `over`. Every other kind gives exactly that key
      in `over`.
- [ ] AL8 Every text and the subject are exactly those of §Texts, with `1 day` and `2 days`. No id, day, code or amount of the input is
      in a message.
- [ ] AL9 `planAlerts` plans no alert whose key is in `sentKeys` and is not over. Without new alerts the message is null and the two
      lists are equal. Several new alerts give one message with each different text once, and all their keys are in `keysIfSent` and
      none in `keysIfNotSent`.
- [ ] AL10 A key that is over is missing from `keysIfNotSent`, and from `keysIfSent` too, and is planned when it is due in a later run.
      A key that is both over and due counts as not over. A key of an unknown form stays. Both lists are ascending and without repeats.
- [ ] AL11 Each wrong input of §Wrong input throws `RangeError`, also with an empty consent list where it is not about a consent, and
      the message holds no value. No valid `Date` as `validUntil` throws, up to the first and the last one that JavaScript has.
- [ ] AL12 The examples A1 to A17, B1 to B6 and P1 to P8 give the results shown.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; ready for review.
- **Done in the implement phase:** all 5 steps of the plan. Commits: `T098: keys, texts and balance alerts`, `T098: plan the message and
  the keys to remember`, `T098: consent alerts, and exports in place of the stubs`.
- **Tests:** all 117 tests of `src/alerts` pass. The approved ones, unchanged:
  - `src/alerts/alert-conditions.exports.test.ts`: AL1 (exports, signatures, imports, no network, timer or clock).
  - `src/alerts/consent-alerts.test.ts`: AL2, AL3, AL4, AL5, and A1 to A17 of AL12.
  - `src/alerts/consent-alerts.input.test.ts`: AL11 (each wrong input, the first and last accepted value, no value in a message).
  - `src/alerts/balance-alerts.test.ts`: AL6, AL7, and B1 to B6 of AL12.
  - `src/alerts/plan-alerts.test.ts`: AL8, AL9, AL10, and P1 to P8 of AL12.
  - `src/alerts/alert-conditions.properties.test.ts`: 12 property tests for the ten invariants of § Invariants, Alert conditions; also AL2, AL3, AL8.
- **Next step:** the review and the security pass of the branch.
- **Failing checks:** in the sandbox `pnpm check` stops at `pnpm test`: 9 of 11437 tests fail, all B11 (7) and B14 (2) of
  `src/actual-sync`, which the plan expects there. Run one by one, the other parts pass: types, lint, format, `test:tools`,
  `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`. A full run outside the sandbox was not done.
- **Files changed in the implement phase:** `src/alerts/wording.ts`, `src/alerts/balances.ts`, `src/alerts/plan.ts`,
  `src/alerts/consents.ts`, `src/alerts/index.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 12 criteria, so the spec phase only copies them and corrects lines that say that
  nothing is built yet. [U]
- The risk is security, as in T096: the message leaves the machine later, so what its text can hold matters. [U]
- The tax-card gap stays apart, because AL1 to AL12 are already 12 criteria. Its later task extends the lists of exports and imports in
  the tests of AL1, as TA1 says. [V] (read in `src/alerts/SPEC.md` § Out of scope)
- How a mail is sent is still open and is the owner's decision. The three functions do not depend on it. [V] (read in § Open questions)

Decided in the spec phase (no interview; each is the recommended answer):
- 12 criteria, so no split. [U]
- The approved section was read again beside the types of `src/reconcile` and the end of a consent in `src/ingest/schedule.ts`. It fits
  them and needs no new rule, fact, config option or ADR. [U]
- The first follow-up line in `src/alerts/SPEC.md` § Out of scope now names this task. The others stay. [U]

Decided in the tests phase:
- "No new dependency" of AL1 is tested through the imports: no file of the module may import a package. The list of dependencies in
  `package.json` is not frozen by a test, because later tasks may change it for other modules. [U]
- A message about a wrong consent may name the field (`validUntil`, `id`) or the argument `consents`; the tests accept both. [U]
- The rule that no message holds a value is also tested for the message of an error's `cause`, which would be printed with it. [U]
- When several arguments are wrong at once, the SPEC does not say which one is named, so no test depends on it. [U]

Decided in the plan phase:
- One internal file holds every key form and text (`wording.ts`), and each of the three functions gets its own file. [U]
- The calendar day of `src/ingest` is computed a second time here, because AL1 allows no import from there. [U]

Decided in the implement phase:
- The code of steps 1 to 4 was written before the first test run, so the tests ran once on all of it, not after each step. The files and
  the behaviour are those of the plan. [U]
