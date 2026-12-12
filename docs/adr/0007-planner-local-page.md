# ADR 0007: Hypothetical budget planner in the app; optimiser as a separate app

- Status: accepted (2026-12-12, owner)
- Date: 2026-12-07

## Context

The user of the app wants to try "what if" changes, such as a new mortgage, and get suggested budgets
with editable values. The app records what happened; it has no view of its own. Actual Budget is the
view, but its API key is scoped to one budget [V], so scenarios do not fit there cleanly. By design,
budget income is the net salary actually received (research summary §1), so a scenario needs the tax
and loan models. Lending rules (stress test, debt-to-income cap, down payment) apply in Norway [L];
their values are not yet in `data/` [?]. The threat model allows no public exposure, VPN only
(research summary §6). A later optimiser (card benefits, investments) would need outside product data
that changes often [L].

## Decision

- New pure module `src/planner`: a scenario is a baseline plus changes. It suggests budgets by fixed,
  documented rules, never AI (ADR 0005). It checks lending rules read from facts. Money is integer øre.
  It imports `core`, `facts`, `tax` and `loans` through their index files; no I/O.
- New module `src/planner-web`: a small local page served by `node:http`, bound to loopback only, with
  static HTML and no framework, CDN or new dependency. It reads the baseline read-only and saves
  scenarios through `src/store`. It never writes to Actual or to real transactions.
- This amends the I/O boundary in ADR 0003: `src/planner-web` is the only new network I/O, and it is
  inbound and local only. Outbound traffic is unchanged.
- The optimiser is not part of this repository. If built, it is a separate app that reads only a
  read-only aggregated export (monthly totals per category, loan terms and balances, net income),
  never raw transactions, payees or account numbers. Its shape is a later ADR.

## Consequences

- One codebase for the planner's money, tax and loan logic; no copies.
- A local HTTP server is new attack surface. Its spec needs a Host-header check against DNS
  rebinding, CSRF protection for writes, a strict CSP, no outside assets, and a security pass.
- Lending-rule values become labelled facts. The page shows the label and says "unknown" when a value
  is missing.
- Results are estimates for planning, not financial advice; the page says so.
- The planner can only be implemented after Money, the facts loader, tax and loan amortisation.
- The optimiser's network needs stay out of this app, at the cost of a second app to maintain.

## Sources

- `docs/research/public-summary.md` §1, §5 and §6 (checked 2026-12-05).
- ADR 0003 (I/O boundary) and ADR 0005 (no AI in the running app).
- `data/facts.json` id `tax.interest_deduction.scope` [V].
