---
id: T045
title: "Planner page: scenario bars and lending check badges"
module: planner-web
type: feature
risk: money
spec: src/planner-web/SPEC.md#scenario-page
allow_deps: false
paths: []
created: 2026-12-18
---
## Goal
Second half of the new scenario page layout (follows T044). The server draws bars that compare the
baseline with the scenario, so they also show without scripts. Each lending check gets a status badge for
each side (pass, fail, not applicable or unknown) and, where the amounts are known, a bar with a limit line.
Every bar and badge also has its meaning as text, and works on narrow screens and in light and dark mode.

Not in this task:
- Follow-up task: Planner page: live updates in the new scenario layout.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Scope is the follow-up task named in T044 and in `src/planner-web/SPEC.md` § Out of scope
  [V: decision, owner, 2026-12-18].
- Module, type, risk and dependencies are the same as in T043 and T044 [U].
- The planner already gives each check's status, reason, limit and actual [V: `src/planner/types.ts`, read
  2026-12-18], so `src/planner` should not need to change [L].
- The status `unknown` has its own badge, never shown as one of the other three [U].
- Bars are drawn from the exact øre, for geometry only, as in § Charts [U].

Open for the spec phase:
- Which amounts get a bar: the budget rows of today's chart, or also the figures of the summary band [?].
- The look and wording of the badges, `unknown` most of all, and whether they use colour. Differences have
  no colours (T044), and colour must never be the only sign of a status [?].
- Where the badge and the limit line stand: each check is a closed `details`, and its status must stay
  visible in the `summary` [?].
- How a limit line shows a check with no limit or actual, and the stress test, whose limit is 0 [?].
- Whether the preview panel's own charts stay beside the server-drawn bars until the live-updates task [?].
- How the server sets bar sizes: the CSP allows no inline style, so SVG attributes as in today's charts are
  the likely way [L].
