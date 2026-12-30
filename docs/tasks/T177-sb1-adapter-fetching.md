---
id: T177
title: "SB1 adapter: fetch accounts, transactions and balances"
module: adapters/sb1
type: feature
risk: security
spec: src/adapters/sb1/SPEC.md#fetching
allow_deps: false
depends_on: [T135, T154, T160]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Fetching of `src/adapters/sb1/SPEC.md` (approved with T160, SF1 to SF12): `createSb1Reader`. Afterwards the adapter can list the accounts that an access covers, and fetch the transactions
and the balance of one account as texts that the caller stores before anything is parsed. It uses the HTTP client and the error types of T135. Nothing calls it yet: `give` for an SB1 bank and
the route in `src/ingest` are tasks of their own.

In scope:
- `createSb1Reader` and the types of § Types of fetching, with the rules of § Requests and answers, § What is stored and § Facts and options of the reader.
- What § Incomplete answers asks of fetching: an answer with errors, or with as many items as the row limit, is stored unchanged, with the row limit that was sent.
- The two approved tests that § Acceptance criteria of fetching names under "Approved tests that change", and no other.
- The comment on `Sb1Config.max_pages` in `src/config/types.ts`: the text of `src/config/SPEC.md` § SB1 route options is copied. Only this comment changes there.
- `src/adapters/sb1/CLAUDE.md` and the lines of the SPEC that say that fetching is not built are brought in line.

Not in this task:
- Parsing and profiles, which is only a draft. Nothing is built from it.
- The function that builds `Sb1ReaderOptions` from facts and config: it belongs to the task of `give`.
- Any change to the login, the tokens and the HTTP client (LT1 to LT12).
- Credit cards and pension agreements: they are counted and not listed.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved and has 12 criteria, SF1 to SF12. The spec phase copies them and does not add any. [V] (read in `src/adapters/sb1/SPEC.md`)
- No fact has to be checked before this is built: the tests use invented options and answers. The facts that are still [?], `sb1.personal_client.api.row_limit` among them, stop the use and not
  the building. [V] (read in § Facts and options of the reader)
- The SPEC says that the `paths` of this task name `src/config/types.ts`. The runner accepts `paths:` only for a chore, so the list is empty and the file is named in the goal; the roles of a
  feature may write it. The spec phase corrects that remark in the SPEC. [V] (read in `scripts/new-tasks.mjs` and `.claude/roles.json`)
- The risk is security: the reader handles access tokens, and the answers hold account numbers, balances and data about the holder. [U]
- No new dependency, host, port or secret is needed: the host comes from a fact that is already checked, and the HTTP client is there. [V] (read in `data/facts.json` and the SPEC)

## Before first use
- By the user of the app, with their own access and outside this repository, as § Open questions of fetching says; only the rule is reported, never the data. Nothing is fetched while the fact
  `sb1.personal_client.api.row_limit` is unknown.
