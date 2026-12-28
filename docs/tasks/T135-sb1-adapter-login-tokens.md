---
id: T135
title: "SB1 adapter: login, tokens and HTTP client"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#adapter-interface
allow_deps: false
depends_on: [T133, T134]
paths: []
created: 2026-12-28
source: roadmap G10
---
## Goal
Build the first block of criteria of `src/adapters/sb1/SPEC.md` (T133): login, tokens and HTTP client. Afterwards the adapter makes the address for the login, checks `state`, exchanges the code
for tokens and refreshes them, and reads the client id and the client secret from the text of a secret. Everything from outside is injected, and tokens are only passed in and out as
values. The login of the consent command (T134) and later the import command call it; nothing calls it yet.

In scope:
- The exports, types, error kinds and options that the first block names, in `src/adapters/sb1/index.ts`, in place of the placeholder.
- Tests with a stand-in for the HTTP client, and with a server on localhost where the SPEC asks for the real one. Every token, code and id in them is invented.

Not in this task:
- The list of accounts, balances, transactions, parsing and the default profile (the second block of criteria, a later task).
- The config fields of the route, storing a token, and any command.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- It comes after T134, because that section decides what the caller needs from a refresh, and so may ask for a small change to the adapter's SPEC. [U]
- The adapter gets addresses and lifetimes as options from the caller, so tests need no checked fact. A field name or a rule of an answer that is still [?] in the
  facts is not guessed: if a criterion of this block cannot be built without it, the task ends as blocked and names the fact. [U]
- Fetching and parsing get their task when the facts about the answers are checked. [U]
- No package is needed: `node:crypto`, `URL` and an injected `fetch` are enough, as in `src/adapters/enable-banking`. [L]
- The checks of the runner need no real login. The first login with the user's own access is a check by hand of the later command, on the machine where the app is installed. [U]
