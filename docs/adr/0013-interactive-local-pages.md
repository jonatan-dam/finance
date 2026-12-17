# ADR 0013: Interactive local pages with the app's own scripts

- Status: accepted (2026-12-17, owner decision in the T039 spec session)
- Date: 2026-12-17

## Context

ADR 0010 made the local pages plain HTML forms with no script. That keeps the browser attack surface
very small, but there is no live recalculation, no charts that respond to input, and no comfortable
daily view. The user of the app wants interactive pages for the planner, loans, tax and the app's
status and alerts. Actual Budget stays the view for transactions and envelope budgets (ADR 0007). The
threat model names a compromised dependency as the most likely risk (research summary §6) [L], and
ADR 0002 requires money as integer øre in one tested code path.

## Decision

- Pages may run scripts, but only the app's own script files, served by the app from its own origin.
  CSP: `script-src 'self'` and `connect-src 'self'`. No inline script, no `eval`, no CDN, no outside
  assets, no UI framework and no new dependency. How the scripts are built is settled in the first
  task's spec, using tools already in the repository.
- The server does all money, tax and loan arithmetic. Scripts send input to JSON endpoints on the
  same server and show the answer. Scripts format nothing as money themselves; the server sends
  display strings next to integer øre.
- JSON endpoints follow ADR 0010: loopback only, session cookie, CSRF token on every write (sent in a
  header), same-origin checks, `Cache-Control: no-store`.
- Scripts build the page with DOM methods and `textContent`, never `innerHTML` or HTML strings.
- Charts are SVG drawn by the app's own code.
- The pages still work without scripts: the forms stay, and scripts add live updates and charts.
- Scope: budget planner, loans dashboard, tax overview, and status and alerts. Pages may save user
  input (scenarios, monthly loan balances) through `src/store` only. They never write to Actual Budget
  or to real transactions.
- Amends ADR 0010 (no script; CSP) and ADR 0007 ("static HTML"). Everything else in them stands.

## Settled in T039 (first task)

- Build: browser code is TypeScript with erasable syntax only, in `src/planner-web/client/`. A
  generator strips the types with a tool already in the repository and writes the JavaScript into a
  committed module that the server serves from memory. A test fails when the committed output differs
  from a fresh build. There is no bundler: files import each other as same-origin ES modules.
- Client code declares its own small DOM interfaces, so the existing type check covers it. It is tested
  in Vitest with a hand-written fake DOM, with no browser and no new dependency. A browser check with
  the demo is a manual step.
- JSON endpoints take the form's own fields, form-encoded, so the server reuses one field parser. The
  CSRF token goes in an `x-csrf-token` header, and a plain form post cannot reach them.
- CSP also has `require-trusted-types-for 'script'; trusted-types 'none'`, so browsers that support it
  refuse HTML sinks at runtime.
- Previews never write. Saving stays the form's own submit.

## Consequences

- Live recalculation and charts, with one place for money arithmetic.
- More attack surface than no script: first-party script, JSON endpoints and a wider CSP need a
  security pass in every task that adds them.
- No framework means more hand-written UI code and tests for it; browser behaviour is harder to test
  than server-rendered HTML.
- The loans, tax and status pages depend on modules that are not built yet (reconcile, alerts,
  actual-sync, the tax projection). The planner comes first.
- `src/planner-web` grows beyond the planner; a rename or split is decided in a task.

## Sources

- ADR 0002, ADR 0007 and ADR 0010 (this repository).
- `docs/research/public-summary.md` §6, threat model (checked 2026-12-05) [L].
