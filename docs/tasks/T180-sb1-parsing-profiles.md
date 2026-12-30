---
id: T180
title: "SB1 adapter: parsing and profiles"
module: adapters/sb1
type: feature
risk: money
spec: src/adapters/sb1/SPEC.md#parsing-and-profiles
allow_deps: false
depends_on: [T135, T177, T179]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Parsing and profiles of `src/adapters/sb1/SPEC.md` (approved with T179, SP1 to SP11): `parseTransactions`, `parseBalance` and `checkBank`. Afterwards the adapter turns the texts that `createSb1Reader`
(T177) gives into the shared types of `src/core`, says why an answer is not complete, and gives the profile of a bank on this route. All three functions are pure. Nothing calls them yet: the route in `src/ingest`
is a task of its own.

In scope:
- The three functions with the types and constants of § Types of parsing and profiles, exported from `src/adapters/sb1/index.ts`.
- The criteria SP1 to SP11, the synthetic examples P1 to P9, and a test for each invariant of § Invariants of parsing.
- The two approved tests that § Acceptance criteria of parsing names under "Approved tests that change", and no other.
- The lines of the SPEC and of `src/adapters/sb1/CLAUDE.md` that say that this part is not built yet.
- One sentence in § Fetching of the SPEC, in the spec phase (follow-up of T177): a list of accounts that is JSON but nested too deeply to be read gives "json" for the balance, as the code does now.

Not in this task:
- Any change to the behaviour of the login, the tokens, the HTTP client or the reader (LT1 to LT12, SF1 to SF12).
- What a caller does with an incomplete answer, a skipped item or `balance_check`: the route in `src/ingest` and the balance check.
- Credit cards and pension agreements, accounts in another currency, and currency conversion.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved with 11 criteria, so this is one task. [V] (read in `src/adapters/sb1/SPEC.md` § Acceptance criteria of parsing)
- No fact has to be checked before this part is built. [V] (read in § Fact of the parser) What is still unknown about the API is a setting of the profile or makes an item skipped.
- The risk is money: this part decides the amount, the sign and the day of every transaction on this route. The rules for secrecy hold too (SP11). [U]
- The reader of T177 already has a way to keep the text of a JSON number (`src/adapters/sb1/json.ts`). Whether the parser uses it is for the plan. [U]
- The sentence about the deeply nested list follows the recommended answer in the task file of T177. It changes no code, criterion or test. [U]
- No new dependency is needed. [L]

## Before first use
- By the user of the app, with their own access and outside this repository, before the first import: the points of § Open questions of parsing, the sign of money out first. Only the rule is reported,
  never the data.
