---
id: T133
title: "SB1 adapter: login, tokens, fetching and parsing (spec)"
module: adapters/sb1
type: spec-only
risk: security
spec: src/adapters/sb1/SPEC.md#adapter-interface
allow_deps: false
depends_on: []
paths: []
created: 2026-12-28
source: roadmap G10
---
## Goal
Write `src/adapters/sb1/SPEC.md`, which is a draft with "TBD" parts, and bring `src/adapters/sb1/CLAUDE.md` in line with it. The adapter is the second access
route of ADR 0003: it reads accounts, balances and transactions through the personal-client API, with a login that the user of the app does in a browser.
It has the same three parts as `src/adapters/enable-banking/SPEC.md` (setup checks, calls that return raw answers, pure parsing) and gives the shared types of
`src/core/SPEC.md` § Adapter output types. Roadmap G10 asks for an approved SPEC first. No code.

In scope:
- The login (OAuth, authorization code): the address that the user opens, the check of `state`, the exchange of the code, and the refresh of the access token. What a
  token answer holds, when each token ends, and what happens when an answer to a refresh has a new refresh token and when it has none.
- Tokens go in and out as values. The adapter stores nothing, and its result says which token the caller must save before the next step.
- The client id and the client secret: the form of the text behind `banks[].credentials_ref`, and how it is refused without being repeated.
- The list of accounts, with what the user needs to recognise an account once, and an id with which it is found again. Then the balances and transactions
  of one account for a window of days, with pages if the API has them.
- Parsing: status, sign, amount in øre without floating point, dates, currency, and the names in `FetchedTransaction.fields`. The default profile for a bank with
  `profile: null`, which `src/ingest/SPEC.md` § Config options leaves to this SPEC, and the checks of a bank's own profile.
- Errors as data, retries, time and size limits and the HTTP client, no redirect followed, and a log line that holds no token, code, id or body.
- Read-only: the only paths that the adapter can call, as a closed list. A transfer endpoint is documented and is never called.
- The facts that the adapter needs and that `data/facts.json` does not have yet, each with the label [?], the value "unknown" and a check date of the day it is added, so that
  they are checked before the code is written. The section says for each fact which criteria cannot be built without it.
- The config fields of the route under `adapters`, with form, limits and defaults, as a table. A config task builds them.
- Acceptance criteria in two blocks of at most 12 each: login, tokens and HTTP client (T135), and fetching and parsing (a later task). With invariants and synthetic examples.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: login and stored access (T134, spec), the first code block (T135), the config
  fields, fetching and parsing, the route in `src/ingest`, the import command, the balance check, and the runbook `docs/runbooks/sb1-personal-client.md`.

Not in this task:
- Code, and the config fields themselves.
- The command for the login, and where tokens are stored (T134).
- Changes to the import run, the due rule, or the dedup rules of `src/ingest`.
- Loans, cards that the API does not document, and payments of any kind.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The route and its folder are decided. ADR 0003 names `src/adapters/sb1` and allows network I/O there, and roadmap G10 asks for it, so the API's host is part of the goal
  and no new decision. [V] (read in `docs/adr/0003-bank-agnostic-adapters.md` and `docs/ROADMAP.md`)
- The host and every path come from facts, through options, as `baseUrl` does for the aggregator. [U]
- The access token lasts 10 minutes and the refresh token 30 days. [V] (facts `sb1.personal_client.access_token_lifetime` and `refresh_token_lifetime`) Whether a refresh gives a
  new period is unknown [?] (fact `sb1.personal_client.refresh_rolls_forward`): the SPEC must be right in both cases and never assume a longer period.
- No fact holds the addresses of the login, the paths or the field names of an answer yet. [V] (searched in `data/facts.json`) The spec session has no web access. It must
  not fill them in from memory: they are written as [?] facts, and rules that depend on them are marked.
- The publisher's public tutorials can be read, and the developer portal cannot without a login. [V] (`docs/facts-log.md`, 2026-12-13) A detail that no public source gives
  is checked by hand by the user of the app, as the goal says for pending items.
- Pending items: the SPEC gives rules for an answer with them and for one without them, because it is unknown whether they are delivered. [?]
  (fact `sb1.personal_client.pending_transactions`)
- Adapters never import each other, so the HTTP client of the other adapter cannot be used from here. The spec phase chooses between one of its own and another way
  within the import rules; recommended is one of its own, with the same limits. [U]
- If the login needs to name the bank within the group, that name is a config value and never stands in code, a fixture or the SPEC. [V] (ADR 0003, no bank-specific branch)
- No test environment is known [?] (fact `sb1.personal_client.sandbox`), so all tests use invented answers. [U]
- The risk is security: the module handles tokens and a client secret and makes network calls. [U]
