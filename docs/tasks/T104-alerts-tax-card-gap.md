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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 4 criteria, so the spec phase only copies them and corrects lines that say that nothing is
  built yet. [U]
- The risk is money, because the function compares an amount of tax with a threshold. [U]
- It comes after T102, because its two texts send the user of the app to `pnpm finance:check --show-amounts`, which must show the gap by
  then. [V] (read in `src/alerts/SPEC.md` § Out of scope)
- The approved tests of AL1 list every export and import of the module, so they get the new names, as § Out of scope says. [V] (read
  there) Probably no other approved test changes. [U]
- The key holds the two interest amounts. No test or message may print a key outside the tests' own synthetic values. [U]
