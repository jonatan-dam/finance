---
id: T109
title: "Store: remember the keys of sent alerts"
module: store
type: feature
risk: security
spec: src/store/SPEC.md#sent-alerts
allow_deps: false
depends_on: [T098]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The store can keep one list: the keys of the alerts that were sent, so that the user of the app gets each alert once and not at every run.
`src/alerts/SPEC.md` § What the app remembers gives the requirements: read the whole list with its revision, and replace it in one
transaction, only if the revision is still the one that was read. The list is one sealed document, checked on read and on write. The spec
phase writes a new section, § Sent alerts, in `src/store/SPEC.md` first; it builds on § Encryption, on the revision rule of § Consents and on
the migration rules of § Scenarios.

Not in this task:
- Calling it: the alert command does that, and it has its own follow-up tasks.
- Any rule about alerts: which are due, which are over, and the form of a key (`src/alerts`).
- Removing old keys, a list of past alerts, and storing the time or the text of a message.
- A way to delete, repair or start again with a list that cannot be read.
- A change to the other repositories or to what they have stored.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Nothing saved gives an empty list and revision 0. A document that cannot be opened or is not valid is an error: never read as an empty list
  and never repaired. [V] (read in `src/alerts/SPEC.md` § What the app remembers)
- A list is valid when it holds strings in ascending code-unit order without repeats. The store does not check the form of a key, so a new kind
  of alert needs no change here. [U]
- The keys hold ids, days and, for the tax-card gap, amounts. So no key is plain text in the file, and no key is in an error or a log. [V] (read
  there)
- The table comes with a new migration, 5, that only adds. What a store at an earlier version holds stays as it is. The existing data key is
  used with a subkey of its own, as for the other tables, so nothing changes in how keys are kept. [U]
- The approved tests that name the schema version, the list of tables or the version that is too new change, as in T071. The spec phase names
  them. [L]
- `src/store` may not import `src/alerts`, so the types use plain strings. [V] (read in `src/store/CLAUDE.md`)
- `src/alerts/SPEC.md` § Open questions leaves it to this spec whether the user of the app needs a way to start again with an empty list.
  Recommended: not now, because that replaces stored data that cannot be read, which is a decision for the owner. The spec phase keeps it as an
  open question. [U]
- The task does not need T108: the keys are opaque here. [U]
- The risk is security: storage of private data, a new table and a migration. [U]
