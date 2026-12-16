---
id: T028
title: Facts key-name tests and raw-string checks for redirect_url
module: config
type: feature
risk: security
spec: src/config/SPEC.md#server-url-and-keys
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Close the two follow-ups T020 left open. First, `adapters.enable_banking.redirect_url` gets raw-string
checks before parsing, like `actual.server_url`: whitespace, control characters, a backslash or an
inexact prefix are rejected instead of being silently repaired by the URL parser. A query string stays
allowed. Second, `src/facts` gets SPEC criteria and tests for how unusual key names are shown in issue
paths (`safeKey`), matching K1–K4 in `src/config/SPEC.md`; no behaviour change is expected there.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- One task covers two modules. `module` is `config`, where the behaviour changes; the facts part needs
  criteria in `src/facts/SPEC.md` and tests in `src/facts` [U].
- `risk: security`, the same as T020: URL validation, and pasted data in issue paths [L].
- Today `isAllowedRedirectUrl` in `src/config/schema.ts` checks the raw string only for `#`, then
  checks the parsed URL [V: code read]. The existing E5 and U9 cases should keep their outcome, so
  approved tests need no edit [L].
- For the spec phase to settle: whether `@` is rejected everywhere, as in `server_url`, or only before
  the query. An `@` in the query is accepted today, and so is an empty user info
  (`https://@app.example/cb`) [L: code read, not run].
- `safeKey` in `src/facts/issues.ts` has the same rule as the one in `src/config/issues.ts`. It is not
  exported from `src/facts/index.ts`; `parseFacts` and `formatFactsIssues` are [V: code read]. Tests
  go through those, as in T020 D5. The modules may not import each other, so the copies stay
  separate [L].
- The spec phase also updates the lines in `src/config/SPEC.md` § Out of scope and § Open questions
  that name these two follow-ups [L].
- Out of scope: the other T020 open questions (port `0`, non-ASCII host names), and whether the
  aggregator accepts an `http://localhost` redirect or a query string [U].
