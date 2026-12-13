---
id: T020
title: Config server URL and key validation tests
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-13
---
## Goal
Add tests, and an implementation if missing, for validating `actual.server_url` and the API key
field `actual.api_key_ref` in config, as specified in `src/config/SPEC.md`. The SPEC does not yet
state the stricter `server_url` rule the loader already applies (no user info, query or fragment),
so this is a spec-first task: write the SPEC section and stop at the spec gate. Fixtures use only
synthetic URLs, hosts and keys, each fixture marked `"_synthetic": true`.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec-first: SPEC rule "absolute https, http only for localhost" does not mention the stricter
  rejection of user info, a query and a fragment in `actual.server_url` that the loader applies
  since T002's security round [V] (`docs/tasks/T002-config-facts-loaders.md`, Progress). The spec
  phase adds that rule; the anchor `#server-url-and-keys` is created there [L].
- Existing tests (`src/config/config.schema.test.ts`, AC17 and secret-field tests) already cover
  the scheme and localhost rule and the `SecretRef` form of `*_ref` fields [V]. New tests add to
  them; approved tests are not edited [V].
- The T002 follow-up also named `safeKey` (key names in issue paths). Whether that is in scope
  here alongside `actual.api_key_ref` is for the spec writer to confirm with the owner [U].
- Out of scope: contacting any Actual Budget server, or checking that a key is valid at the
  server [L].
