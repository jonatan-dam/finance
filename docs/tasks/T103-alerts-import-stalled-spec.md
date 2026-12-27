---
id: T103
title: "Alerts: account whose import fails or brings no new data for too long (spec)"
module: alerts
type: spec-only
risk: security
spec: src/alerts/SPEC.md#import-alerts
allow_deps: false
depends_on: [T088, T098]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
Add a section § Import that fails or stops to `src/alerts/SPEC.md`, with the anchor `import-alerts`. The app warns the user of the app about
an account whose import fails, or that gets no new data for too long. Roadmap G5 asks for it, while § Out of scope of that SPEC still lists
alerts for failed imports as not planned. The section uses the form of § Alert conditions (T096, built in T098): a pure function that gives
`AlertConditions`, so `planAlerts` needs no change. It reads what the import already stores for each account. No code.

In scope:
- What counts as an import that fails, and what counts as no new data for too long: the stored values that show it, the limits, and the
  result for an account that was never imported, has no consent, is paused, or belongs to a bank without a route.
- The types and the pure function, with the key that names one condition, when a condition is over, the fixed texts and the wrong input. At
  most 12 acceptance criteria, with invariants and synthetic examples.
- What `src/ingest` must offer for it, as a requirement in `src/alerts/SPEC.md`. A follow-up task of the module `ingest` specifies and builds
  that.
- The config option for the number of days. The spec describes it, and a follow-up task of the module `config` adds it.
- What the alert command does with it, next to § What runs the alerts.
- § Purpose, § Config options, § Out of scope and § Open questions, `src/alerts/CLAUDE.md`, and the lines in other specs that say that nobody
  reports a failed import. Each piece of later work gets its own `Follow-up task:` line, in the order in which the pieces must be built.

Not in this task:
- Code.
- A change to the rules of an import, to the stored fetch state or to the exit codes of the import command.
- § Alert conditions and § Tax-card gap: their rules, keys and texts stay as they are.
- How an alert is sent. That stays an open question for the owner.
- Alerts for stored events and for problems of a push, and an alert when the scheduler does not start the alert command itself.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec first, because no approved SPEC describes this alert. The parts in `ingest`, `config` and `alerts` get tasks after the approval. [U]
- The risk is security, as in T096: the message leaves the machine later, so what its text can hold matters. [U]

Read from the specs, to keep:
- Other modules get stored records through `storedRecords` and the imported day through `storedImportedTo`, and no other part of the fetch
  state (`src/ingest/SPEC.md` § Imported day). `src/alerts` must not import `src/ingest`. [V]
- `importedTo` is the latest `window.to` of an imported transactions response. It also moves on when the bank answers without any new
  transaction, and it stays when a fetch or an import of the transactions fails, or when nothing runs. A null does not say why. [V]
- The state keeps the last attempt, the numbers of the stored raw responses and the pointers to responses that are not imported yet. The
  outcome of a run is only printed. When both parts of a fetch fail, only the attempt is saved, unless the bank also gave a rate limit or
  an expired consent (`src/ingest/SPEC.md` § Order of a run). [V]
- An ended consent also stops the import, and `consentAlerts` already reports it. [V]
- An account at a bank without a route has no state at all, and the import command names it in every run. [V]

Proposed for the spec phase:
- Everything is read from what is stored, so the alert also comes when the import command is no longer started. No new outcome is stored,
  so stored data does not change. [U]
- No new data for too long: the imported day is more than a configured number of calendar days before today in `sync.timezone`. An account
  without purchases is no alert, because the imported day still moves on. [U]
- One failed fetch is no alert, because the next sync time often repairs it. The spec decides whether a stored response that cannot be
  imported is a condition of its own or is covered by the number of days. [U]
- An account that was linked but never imported must not stay silent. The spec decides from when its days are counted. [U]
- The condition of an account is over when its import works again, so a later stop is a new alert. [U]
- The config option is optional, so an existing instance config still loads. The spec decides what its absence means, and the check
  or the alert command must not hide that the alert is off. [U]
- The text is fixed. It names the condition and where to look, and no account, bank, day or code. [U]
- An account whose consent has ended gives only the alert about the consent, if the spec can decide that from the values it gets. [U]
