---
id: T108
title: "Alerts: the alert for an import that fails or stops"
module: alerts
type: feature
risk: security
spec: src/alerts/SPEC.md#import-alerts
allow_deps: false
depends_on: [T104, T105, T106, T107]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The app can decide whether the import of an account is an alert: when it fails, or when it brings no new data for more days than the user of
the app allows. This builds § Import that fails or stops of `src/alerts/SPEC.md` (IA1 to IA10, approved in T103): the pure function
`importAlerts` with the types `ImportProgress` and `AccountImport`. Its result goes to `planAlerts` (T098) like the other three. Its input
has the form of what `storedImportProgress` of `src/ingest` gives (T105), and its text names the option `--show-imports` of the check
command (T107).

Not in this task:
- Calling the function: the alert command reads the store and the config, and has its own follow-up tasks.
- A change to `consentAlerts`, `balanceAlerts`, `taxCardAlerts` or `planAlerts`, or to `src/ingest`, `src/config` or `src/check-command`.
- Remembering the keys in the store (T109), and sending a message.
- An alert for one failed fetch, or for an account of which only the balance fails.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved and complete, with 10 criteria, so the spec phase only copies them and corrects lines that are out of date. [U]
- Lines that are out of date: `src/alerts/SPEC.md` § Purpose (nothing is built yet), § Config options and § Out of scope (the config option is
  called new and a follow-up task; T106 added it), and the lines of `src/ingest/SPEC.md` and `src/import-command/SPEC.md` that call this alert
  not built yet. [V] (read there)
- One approved test file changes: `src/alerts/alert-conditions.exports.test.ts` lists every export of the module, so it gets the new function
  and the two types. [V] (read there) No other approved test needs a change. [L]
- The code of the section imports only types from `src/core/index.ts`, and never `src/ingest`: the module declares `ImportProgress` itself.
  [V] (read in the SPEC section)
- The risk is security: a message leaves the machine, so neither the text nor an error may hold an account id or a day. No amount is touched.
  [U]
