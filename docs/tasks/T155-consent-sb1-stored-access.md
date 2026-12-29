---
id: T155
title: "Consent command: stored access and refresh for the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#functions-for-a-run
allow_deps: false
depends_on: [T134, T135, T154]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
Build the first code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL1 to SL6, and SL12 for this part. Afterwards the module can read the stored document of an SB1 bank, get a new access token
with the stored refresh token without losing a new one, and make the options of the login from facts and config. `readBankConsent` then gives the end of the access of an SB1 bank too, which the alert command (not built yet) needs to warn before a new login.
It builds on the adapter (T135), the settings in the config (T154) and the table of consents in the store.

In scope:
- `readSb1Consent`, `refreshSb1Access` and `sb1LoginOptions` with their four types, exported from `src/consent-command/index.ts`, as § Functions for a run, § Reading for a run and for the alerts, § Getting an access token and
  § Options of the login say.
- The document `StoredAccess`: its check on read, its changes, and what counts as empty (§ Stored document of an SB1 bank).
- `readBankConsent` for a document of either route, with its signature unchanged.
- The existing rules and the approved test that the table § Existing rules and tests that change gives to "Stored access": the lists of exports and imports (§ Public API, CC1), and § Reading for an import, CC13 and CC23.
- The property tests of § Invariants of this section that are about reading and refreshing, with two processes that take turns.

Not in this task:
- Any change to a command, its lines or its exit codes: `give` and `revoke` still refuse an SB1 bank, and `status` does not show it (T156, and a later task for `give`).
- Any change to `src/store`, `src/alerts`, `src/import-command` or the adapter. There is no migration.
- The list of accounts, balances and transactions of the API, which are still a draft.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The section is approved and gives this task SL1 to SL6 and SL12, so it has 7 criteria. The spec phase changes only the places that the table there names for "Stored access". [V] (read in `src/consent-command/SPEC.md`)
- ADR 0024 is proposed, not accepted. This task builds what the approved section says, as earlier tasks did for ADR 0022, and changes no accepted ADR. The refresh token is kept in the sealed document per bank that
  ADR 0020 and ADR 0011 describe, so no new place, key or file for secrets is made. [U]
- No checked fact is needed to build it: the tests use synthetic facts and invented tokens. While one of the first eight facts of § Options of the login is unknown, `sb1LoginOptions` refuses, and nothing is sent. [V] (read there)
- `src/consent-command/CLAUDE.md` already allows the import of `src/adapters/sb1/index.ts` once a task builds this route. [V] (read there)
- `main.ts` does not change, because its HTTP client serves both adapters. [V] (read in § The commands for an SB1 bank)
- If the name or form of `Sb1Config` in T154 differs from § Functions for a run, the spec phase brings that section in line. [U]

## Before first use
- The six facts `sb1.personal_client.api.authorize_url`, `.token_url`, `.client_authentication`, `.login_scope`, `.bank_parameter` and `.grant_refused_codes` are still [?] and hold up every login and refresh. Each is checked
  with `pnpm task facts <fact-id>`.
