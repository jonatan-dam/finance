---
id: T178
title: "Consent command: give on the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#the-commands-for-an-sb1-bank
allow_deps: false
depends_on: [T155, T156, T177]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the third code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL10 and SL11, and SL12 for this part. Afterwards `pnpm finance:consent give <bank>` connects a bank with the
adapter `sb1`: the user of the app logs in through their own browser, pastes the address they are sent back to, and links the accounts to those of the config. It builds on the login of T135, the stored
document of T155, the commands of T156 and the list of accounts of T177.

In scope:
- `give` for an SB1 bank, first login and renewal, as § The commands for an SB1 bank says: the start, the exchange, the saves, the linking, the cleaning up, the lines and the exit codes.
- The function that builds `Sb1ReaderOptions` from facts and config, by `src/adapters/sb1/SPEC.md` § Facts and options of the reader. The import command needs it later too.
- The rules, criteria and approved tests that the table § Existing rules and tests that change gives to "Give". The refusal of an SB1 bank by `give` (in SL13 and its tests) ends with this task.
- The property tests of § Invariants of this section with `give` in the sequences.

The spec phase settles these points first, in the same section:
- Step 5 of `give` with the approved `Sb1AccountList`: what the command says about accounts without an owner (credit cards and pension agreements) and without a key, which are only counted.
- An incomplete list: an account that is missing from it must not lose its link without a word.
- When the facts for the reader are read. A fact that is unknown should stop `give` at the start, before the user logs in, and not after the exchange.
- Whether the end of a login in `unlinked`, which `revoke` and `revoke --forget` drop without a line, belongs in the line about access that may last (open from T156).
- Two places where the text should follow the code of T155 (its task file): `refreshSb1Access` gives `conflict` at once, without a save, when the newest document is one of the other route; and the result
  when the save after `consent-expired` fails. Only the text changes, not the behaviour.

Not in this task:
- The import, the balance check, an alert and the runbook.
- A request that ends the access at the bank: none is known [?] (fact `sb1.personal_client.api.revocation`).
- Any change to what `give` does for an aggregator bank.
- Sending the field `state` in the exchange: a task of its own, only if the first login by hand is refused.
- Any value for a fact that is still unknown, and any call to the real API.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- No missing fact holds up building: the tests use synthetic facts, invented tokens and a fake bank. While `sb1.personal_client.api.login_scope` is unknown, `sb1LoginOptions` refuses, so with the real
  facts no login can start and nothing is sent. [V] (read in § Options of the login)
- The row limit is unknown too. Recommended: `give` needs only the list of accounts, but `createSb1Reader` takes all options, so an unknown row limit is refused at the start like an unknown scope. [U]
- While it is unknown whether an account keeps its key, there is no suggestion when linking, and the user answers each question. [V] (read in § The commands for an SB1 bank)
- Recommended for an incomplete list: the user is told that accounts can be missing. When an account that has a link now is not on it, the renewal does not take that link away without saying so. [U]
- The new function stands beside `sb1LoginOptions` in this module, because both read facts and config, and the adapter may import neither facts nor this module. [U]
- `main.ts` does not change, because its HTTP client serves both adapters. [V] (read in § The commands for an SB1 bank)
- ADR 0024 is not changed. The refresh token is kept where T155 already keeps it, so no new place, key or file for secrets is made. [L]
- No new dependency, host or port is needed. [L]

## Before first use
- Only by the user of the app, on the production machine and outside this repository, once the scope and the row limit are known facts: a first login, a renewal, and whether the accounts keep their keys
  after a refresh and after a new login. Only the rule is reported, never the data.
