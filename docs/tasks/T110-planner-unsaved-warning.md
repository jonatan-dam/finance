---
id: T110
title: "Planner page: warn about unsaved amounts on the scenario page"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#live-updates-t046
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G6
---
## Goal
When the user of the app has typed amounts in the edits form of the scenario page and has not saved them, the browser asks before
those amounts are lost: when the user leaves the page, reloads or closes it, or uses another form or link on it. Saving with the
form's own button never gives the warning, and neither does a page without unsaved amounts. `src/planner-web/SPEC.md` § Out of scope
(T046) names this as a possible follow-up task, and roadmap G6 now asks for it. It builds on the states of § Scenario page, Live
updates. The spec phase adds the rules and criteria there first and changes the line in § Out of scope.

The spec phase settles:
- In which of the states of § Live updates the warning is on, also while an answer is awaited, after an answer without new results,
  and for text that a refused write or the browser left in the form. The client never compares amounts itself: whether edits are
  saved stays the server's answer.
- What happens when the saving is refused or the page comes back from the browser's history.
- Which additions the injected `ClientEnv` and its types need, so that only `client/planner.ts` refers to browser globals.

Not in this task:
- Saving from the script (autosave), keeping typed amounts in browser storage, and a save button in the bar.
- A warning on the change forms, on the other pages, or on a page without scripts or without live updates.
- A text of the app's own in the browser's dialog, and any change to the security headers, the routes or the wire format.
- Tests in a real browser: the repository has none, and a tool for it would be a new dependency.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The first version of the page left the warning out on purpose, as a possible follow-up task (T046). Roadmap G6 now asks for it, so
  this is no change against a decision of the owner. [V: `docs/ROADMAP.md` G6, read 2026-12-27]
- The browser's own dialog for leaving a page is enough, and covers the other forms and links too, because each of them loads a new
  page. Its text is the browser's. [L]
- When it is not known whether the typed amounts are saved, a warning too many is better than lost amounts. [U]
- `risk: money`, as in T046: the task changes the code that shows whether amounts are saved, though it computes none. [U]

## Before first use
- With `pnpm finance:demo` (synthetic data only) in a browser: type an amount and then leave the page, reload it, and use another form
  on it. The browser asks each time. Save the amount: it does not ask.
