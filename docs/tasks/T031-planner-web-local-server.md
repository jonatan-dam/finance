---
id: T031
title: "Planner-web: implement the local server"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#local-server
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Implement the Local server section of `src/planner-web/SPEC.md` (approved in T007, amended in T026 and
T029): the loopback-only page where the user of the app lists scenarios, builds them from changes,
edits budget values and compares each one with the baseline. Tests first, covering criteria W1–W24,
the invariants and examples X1–X18 with in-memory fakes of the store ports, then the implementation.
The page renders plain HTML forms without any script, and every number comes from `src/planner`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type and spec anchor inferred from the title and the SPEC; `risk: security` as in T007:
  network listener, access token, sessions and CSRF. The module does no money arithmetic [L].
- No new dependency: `node:http` and `node:crypto` for the server, fast-check (an existing dev
  dependency) for the property tests [L].
- The code it builds on is merged: `src/planner` (T026, T029), the store ports `openStore` and
  `createBaselineSource` (T015), the `planner` and `planner_web` config sections (T014) and
  `rateToPercentString` (T013) [V: `src/*/index.ts`, `src/config/types.ts`].
- Posted names and labels are trimmed before the planner's length rule applies (W13) [V: SPEC § Routes].
- To settle in the spec phase, before the gate:
  - `main.ts` needs `planner_web.baseline_path_ref` resolved to a path, but the config and store SPECs
    leave resolving `secret:<name>` to a later task, and W1 allows no `node:fs` in this module
    [V: both SPECs § Out of scope, W1]. Proposed: do the handler, the server and the parsers here, and
    leave `main.ts` to a follow-up task that adds the resolver [U].
  - The SPEC still describes T013, T014 and T015 as future work in "Needed from other modules" and the
    open questions; update that text [V: SPEC].
- Out of scope: building the baseline from stored data, TLS, any proxy or VPN setup, and script in the
  page [V: SPEC § Out of scope].
