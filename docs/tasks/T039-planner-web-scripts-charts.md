---
id: T039
title: "Planner web: first-party scripts, live recalculation and charts (ADR 0013)"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#interactive-pages
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal
Make the planner page interactive as ADR 0013 allows: the app serves its own script files from its own
origin, the scripts send form input to same-origin JSON endpoints and show the planner's answer while
the user of the app types, and SVG charts drawn by the app's own code compare a scenario with the
baseline. The server keeps all money arithmetic and sends display strings next to integer øre; the
forms keep working without scripts. The spec phase adds a new section to `src/planner-web/SPEC.md`
(anchor `interactive-pages`) and amends the parts that say the page runs no script.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type and spec anchor inferred from the title and ADR 0013; the anchor does not exist yet and
  is added in the spec phase [U].
- `risk: security`: a wider CSP, first-party script and new JSON endpoints with session cookie and a
  CSRF token in a header need a security pass (ADR 0013 Consequences) [V: `docs/adr/0013-interactive-local-pages.md`].
  Amounts are shown, but the server does all money arithmetic, so the task adds none of its own [L].
- Scope is the budget planner only. Loans, tax and status pages wait for modules not built yet, and
  a rename or split of `src/planner-web` is left to a later task [V: ADR 0013].
- No new dependency and no UI framework; how the scripts are built from TypeScript with tools already
  in the repository is settled in the spec phase [V: ADR 0013]. Whether the existing tools are enough
  is unknown [?].
- ADR 0013 is still `proposed`; it must be accepted before the spec gate [U].
- Open for the spec phase: which charts (for example monthly budget lines and lending checks, baseline
  against scenario), how scripts are tested without a browser dependency, and whether the T032 SPEC
  amendment, still a draft, must pass its gate first [?].
