# ADR 0010: Planner page access: loopback, no script, single-use access token

- Status: accepted (2026-12-12, owner)
- Date: 2026-12-11

## Context

ADR 0007 adds a local HTTP page for the planner, the app's only inbound network I/O. The threat model
allows no public exposure, VPN only, and names a compromised dependency as the most likely risk
(research summary §6) [L]. A local server can be reached by other processes and users on the same
host. A browser page can be attacked through DNS rebinding, cross-site requests and injected script.
The page shows hypothetical financial values, so leaks matter more than convenience.

## Decision

- `src/planner-web` listens on 127.0.0.1 only. The app has no option to listen elsewhere. Reaching it
  from another device (a port forward or reverse proxy over the VPN) is part of the private instance
  setup, outside the app and this repository. The config only lists extra accepted Host values.
- The server renders plain HTML forms (POST, redirect, GET). Pages run no script and have no inline
  style. The CSP is `default-src 'none'` with only `style-src`, `img-src` and `form-action` set to
  `'self'`. No outside assets.
- Access: at each start the process makes a random single-use access token and prints its link to
  stdout. Using it creates an in-memory session (an `HttpOnly`, `SameSite=Strict` cookie) and prints
  a new pending link. Sessions end after a configurable idle time and on restart. There is no
  password and no account.
- Every POST needs a per-session CSRF token. An `Origin` or `Sec-Fetch-Site` header, when sent,
  must be same-origin.
- Scenarios are saved encrypted through `src/store`. The baseline is a plain JSON file that the user
  maintains, read-only to the app.

## Consequences

- No script means no client-side money arithmetic and a very small browser attack surface, but no
  live recalculation while typing.
- A local process or user without console access cannot use the page, even on the same host.
- Each new device or expired session needs the current link from the console. If stdout is kept in
  a system log, readers of that log can use a pending token [U]; a token file is a later option.
- Remote access depends on setup outside the repository, which this project cannot test.

## Amendment (T032), proposed at the T032 spec gate

- The access link goes to stdout only when stdout is a terminal. Otherwise it is written to a private
  file (mode 0600) named by `planner_web.access_link_file`, and the app refuses to start if that option
  is missing. The link therefore does not reach a service manager's log.
- The link is shown only once the server listens. The file is deleted on a normal stop.

## Note (T132)

- The decision about the baseline file does not change: plain JSON that the user maintains, read-only to the app. With the
  optional setting `planner_web.stored_baseline` the page also reads stored data, and the file holds only what is entered by
  hand (`src/planner-web/SPEC.md` § Baseline from stored data; not built yet).
- T174 builds it. The decision still does not change.

## Sources

- ADR 0007 (planner local page) and ADR 0003 (I/O boundary).
- `docs/research/public-summary.md` §6, threat model (checked 2026-12-05) [L].
- `src/planner-web/SPEC.md` § Local server (T007, draft).
