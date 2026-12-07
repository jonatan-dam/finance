---
id: T007
title: Local planner page (spec)
module: planner-web
type: spec-only
risk: security
spec: src/planner-web/SPEC.md#local-server
allow_deps: false
paths: []
created: 2026-12-07
---
## Goal

Create `src/planner-web/SPEC.md` and `src/planner-web/CLAUDE.md` for a small local page where the user
of the app builds scenarios, edits suggested budget values and compares them with the baseline (ADR
0007). It covers the HTTP routes, the page's behaviour and the security rules. All numbers come from
`src/planner` (T006). No code.

## Acceptance criteria (copied from the approved SPEC section)

(filled at the spec gate)

## Progress / hand-off (written by /end-session)

Not started.

## Decisions and assumptions (with labels)

- Served by `node:http`, bound to loopback only; static HTML, CSS and JS with no framework, CDN or
  new dependency (ADR 0007, proposed).
- Amends the I/O boundary in ADR 0003: the only new network I/O, inbound and local only.
- Required protections: Host-header allow-list against DNS rebinding, CSRF protection on every write,
  a strict Content-Security-Policy, no outside assets, no financial values in logs.
- How the user reaches the page from another device (VPN only, per the threat model) [?]; decide in
  the spec, with no host or address in the repository.
- Reads the baseline read-only; writes only saved scenarios, through `src/store`. Never writes to
  Actual Budget or to real transactions.
- Whether the page needs its own login on top of loopback and VPN [?].
- Money is shown from integer øre; the page does no money arithmetic of its own [U].
- Depends on T006.
