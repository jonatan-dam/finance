---
id: T030
title: "Config: port 0 and non-ASCII host names in URLs"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Settle two open questions that T020 and T028 left in `src/config/SPEC.md`, for both
`actual.server_url` and `adapters.enable_banking.redirect_url`. First, decide whether a port of `0`,
which the URL parser accepts but which is not a usable port, is rejected when the config loads.
Second, decide whether a host name with non-ASCII characters is rejected; today it is returned as
written, while the parser would turn it into punycode. Write the decided rules into the SPEC with
acceptance criteria, then add tests and the implementation.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Proposed default for the spec interview: reject both, in both fields, with one shared rule. The host
  can be written in its ASCII (`xn--`) form instead [U].
- `risk: security`, the same as T020 and T028: URL validation [L].
- Today both fields accept `https://app.example:0` and `https://nøkkel.example` [V: code read].
- Parser behaviour the rule must consider [V: local run 2026-12-16, Node 26]:
  - `:00` is also parsed as port `0`. An empty port (`https://app.example:`) and a leading zero
    (`:0443`) are accepted too; a port above 65535 already fails.
  - A percent-encoded host (`https://n%C3%B8kkel.example`) is also converted to punycode, and an
    ideographic full stop (U+3002) in a host becomes a plain dot.
  - Non-ASCII in a path or query is percent-encoded by the parser.
- For the spec interview: whether an empty port, leading zeros and percent-encoded hosts are covered by
  the same rule, and whether non-ASCII in a path or query stays accepted [?].
- A stricter rule can stop a config that loads today from loading, as in T028 D1 [L].
- Approved tests are not edited. The spec phase checks that the values and property-test generators in
  them keep their outcome under the new rule [U].
- Out of scope: `planner_web.port` and `planner_web.allowed_hosts`, which have their own rules, and
  whether the aggregator accepts an `http://localhost` redirect or a query string [L].
