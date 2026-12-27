---
id: T104
title: "Alerts: the alert for the tax-card gap"
module: alerts
type: feature
risk: money
spec: src/alerts/SPEC.md#tax-card-gap
allow_deps: false
depends_on: [T098, T100, T102]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can decide whether the gap in the tax card is an alert: when the yearly tax that is withheld too much or too little is above the
threshold of the user of the app. An unknown gap gives no alert. This builds § Tax-card gap of `src/alerts/SPEC.md` (TA1 to TA4, approved in
T097): the pure function `taxCardAlerts`, whose result goes to `planAlerts` (T098) like the other two. It builds on the type `TaxCardGap` of
`src/tax` (T100), and its texts name the output of the check command that T102 adds.

Not in this task:
- Calling the function: the alert command loads `data/` and reads the threshold, and has its own follow-up tasks.
- A change to `consentAlerts`, `balanceAlerts` or `planAlerts`, or to the rules of `src/tax`.
- Remembering the keys in the store, and sending a message.
- The alert for an import that fails or stops (T103 specifies it).

## Acceptance criteria (copied from the approved SPEC section)
One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export and import of the module, so its lists and
their wording get `taxCardAlerts`, `src/core/index.ts` and the types of `src/tax/index.ts`. No other approved test changes.

- [ ] TA1 `src/alerts/index.ts` exports the function `taxCardAlerts` next to the names of AL1. Next to what AL1 allows, the module's files
      import only from `src/core/index.ts` and types from `src/tax/index.ts`. The rest of AL1 still holds.
- [ ] TA2 One alert is due when the gap is above the threshold or below its negative, with the text for that direction. None is due for a
      gap that equals either limit or lies between them, or for `unknown` with each reason. `over` is always empty.
- [ ] TA3 The key and the two texts are exactly those of §Tax-card gap. No year or amount of the input is in a text. Another year, card
      interest or expected interest gives another key; another gap or threshold with the same three does not.
- [ ] TA4 A threshold that is negative, a fraction or not a safe integer throws `RangeError`, also with `unknown`, and the message does not
      hold the value. The examples T1 to T10 give the results shown.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; at the spec gate.
- **Done:** the criteria TA1 to TA4 copied without a change, the approved test that changes named in the SPEC, and the lines corrected
  that said that the alert has no task yet (commit "T104: hand-off spec").
- **Next step:** the spec gate, then the tests phase: tests for TA1 to TA4 with the examples T1 to T10, the property tests of
  `src/alerts/SPEC.md` § Invariants (Tax-card gap), and the new names in `src/alerts/alert-conditions.exports.test.ts`.
- **Failing checks:** none known; only documents changed, and no test was run.
- **Files changed:** `src/alerts/SPEC.md`, `src/tax/SPEC.md`, `docs/tasks/T104-alerts-tax-card-gap.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 4 criteria, so the spec phase only copies them and corrects lines that say that nothing is
  built yet. [U]
- The risk is money, because the function compares an amount of tax with a threshold. [U]
- It comes after T102, because its two texts send the user of the app to `pnpm finance:check --show-amounts`, which must show the gap by
  then. [V] (read in `src/alerts/SPEC.md` § Out of scope)
- The approved tests of AL1 list every export and import of the module, so they get the new names. [V] (read in
  `src/alerts/alert-conditions.exports.test.ts`) No other approved test needs a change. [L]
- The key holds the two interest amounts. No test or message may print a key outside the tests' own synthetic values. [U]
- The spec run was unattended, so there was no interview. The section was compared with the code: `TaxCardGap` has the fields that the
  key and the rules need, and `src/core` offers `isMoney` for the threshold. No criterion or example changed. [V] (read there)
- `-0`, `NaN` and `undefined` as a threshold also throw, by "Wrong input" of the section: none is a core `Money`. TA4 does not name
  `-0`. [L]
- The runbook `docs/runbooks/tax-card-check.md` is still to be corrected. This task does not wait for it, because neither text names it;
  `docs/STATUS.md` had it first in the order. [U]
- 4 acceptance criteria (TA1 to TA4), so the task is not split. No new fact, config option or ADR is needed. [L]
