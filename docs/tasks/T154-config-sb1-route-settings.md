---
id: T154
title: "Config: settings of the SB1 route"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#sb1-route-options
allow_deps: false
depends_on: [T133, T135]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
The instance config can hold the settings of the SB1 route: the optional section `adapters.sb1` with its five fields, and the optional field `banks[].bank_key`. `src/adapters/sb1/SPEC.md` § Config options
(T133) names each field, its type, limits and default, and lists the places in `src/config` that change with them. The spec phase brings them into `src/config/SPEC.md` as a new section § SB1 route options,
because that SPEC rejects unknown keys today. Then the schema and the types follow. The stored access of the consent command (T155) needs the type `Sb1Config`, and later the login and the import do too.

In scope:
- `adapters.sb1`: `redirect_url` by the rule of `adapters.enable_banking.redirect_url`, and `max_retries`, `retry_backoff_ms`, `max_pages` and `request_timeout_ms` with the limits of that table. All five are
  required when the section is there.
- `banks[].bank_key`: its form, and the refusal for a bank with another adapter than `sb1`.
- The type of the section, exported from `src/config/index.ts` as `Sb1Config`, the name that `src/consent-command/SPEC.md` § Functions for a run uses; `AdaptersConfig` and `BankConfig` with the new optional fields.
- The one approved test that becomes wrong (E12, on the only field of `AdaptersConfig`), and the case of E3 that moves, as the table "What that config task changes" there says. The section names both, and any other
  approved test that the spec phase finds.
- No message and no line of `formatConfigIssues` holds a value from the file.

Not in this task:
- Code that reads the new fields, and any change outside `src/config`, its tests and helpers, and `config/example.json`.
- A refusal of a config whose `sb1` bank has no `adapters.sb1` or no `bank_key`. The config stays valid, and the command that needs them refuses the bank (`src/adapters/sb1/SPEC.md` § Config options).
- The parameters that a redirect address may not have for a login (`state`, `code`, `error`): `give` checks them (`src/consent-command/SPEC.md` § The commands for an SB1 bank).
- The rules for Enable Banking banks, the default profile of this route, and a balance check on it.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Names, types, limits and defaults come from T133 and are not chosen again here. [V] (read in `src/adapters/sb1/SPEC.md` § Config options)
- The limits are technical and belong to the app, not to the bank, so no fact is needed. [V] (stated there)
- Both new parts are optional, so an existing config, `fixtures/config/valid.json` and `config/example.json` stay valid as they are. [V] (stated there)
- Recommended: `config/example.json` shows `adapters.sb1` and a `bank_key` on its `sb1` bank with the synthetic values of that table, and `fixtures/config/valid.json` stays unchanged, so that it shows an existing
  config. If an approved test does not allow the change of the example, it stays as it is. [U]
- The risk is security: the section holds the address to which the bank sends the user back with the code of a login. No secret is in the config; `credentials_ref` stays a reference. [U]
- No checked fact about the API is needed: whether `bank_key` is used at a login is decided by a fact that the consent command reads. [V] (read in `src/consent-command/SPEC.md` § Options of the login)
