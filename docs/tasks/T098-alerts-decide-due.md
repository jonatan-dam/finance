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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 12 criteria, so the spec phase only copies them and corrects lines that say that
  nothing is built yet. [U]
- The risk is security, as in T096: the message leaves the machine later, so what its text can hold matters. [U]
- The tax-card gap stays apart, because AL1 to AL12 are already 12 criteria. Its later task extends the lists of exports and imports in
  the tests of AL1, as TA1 says. [V] (read in `src/alerts/SPEC.md` § Out of scope)
- How a mail is sent is still open and is the owner's decision. The three functions do not depend on it. [V] (read in § Open questions)
