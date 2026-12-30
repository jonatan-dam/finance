---
id: T179
title: "SB1 adapter: parsing and profiles (spec)"
module: adapters/sb1
type: spec-only
risk: money
spec: src/adapters/sb1/SPEC.md#draft-parsing-and-profiles
allow_deps: false
depends_on: [T160]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Turn § Draft: parsing and profiles in `src/adapters/sb1/SPEC.md` into a section that can be approved and built. It says how the stored answers of § Fetching become the shared types of `src/core/SPEC.md`
§ Adapter output types: `parseTransactions`, `parseBalance`, and `checkBank` for the profile of a bank. Roadmap G10 asks for an approved SPEC, and the route in `src/ingest` needs this part. No code.

In scope:
- Each rule of the draft is checked against § Fetching, the facts `sb1.personal_client.*` in `data/facts.json`, and the approved rules of `src/core`, `src/ingest` and `src/config`, and changed where they do
  not fit. The word "draft" then goes, here and in `src/adapters/sb1/CLAUDE.md`.
- Amounts: read from the text of the answer into øre, never through a floating-point value. An item that cannot be read with certainty is skipped and named, never guessed.
- Incomplete answers: how the parser says that an answer has errors, may have been cut or has skipped items, by the binding rules of § Incomplete answers.
- The day of a transaction, the default profile, the fields that a profile may name, and the ids that it may not name.
- The proposed criteria SP1 to SP11 with their invariants and the examples P1 to P9: checked, changed where needed, and made the acceptance criteria of the follow-up code task, at most 12.
- The approved tests that the code task may change are named, and § Out of scope keeps a `Follow-up task:` line for each later piece, in the order in which they must be built.

Not in this task:
- Code, and any change to § Fetching (SF1 to SF12) or to the login (LT1 to LT12).
- The route in `src/ingest`, the import command and the balance check. What they must do with an incomplete answer stays in their own follow-up lines.
- Credit cards, accounts and purchases in another currency than NOK, and currency conversion.
- A value for a fact that is still unknown. What is [?] keeps its label.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- No fact has to be checked before this part is specified or built. [V] (read in § Fact of the parser) The open ones each have a safe result: the sign of an amount is a setting of the profile, a second currency
  makes an item skipped, and the ids of the bank are not used.
- It needs only the types and the stored texts of § Fetching, which are approved, so it does not wait for the code of T177. [V] (read in § Out of scope)
- When T177 has been merged first, the spec phase keeps its changes to the SPEC and to `CLAUDE.md`. [U]
- The choices of the draft stand in the task file of T160 as proposals. The recommended answer to each is to keep it, unless the check finds a rule that it breaks. [U]
- The risk is money: this part decides the amount, the sign and the day of every transaction on this route. The rules for secrecy hold too, because the answers hold personal data. [U]
- No new dependency is needed. [L]

## Before first use
- By the user of the app, with their own access and outside this repository, before the first import: the points of § Open questions of parsing, the sign of money out first. Only the rule is reported,
  never the data.
