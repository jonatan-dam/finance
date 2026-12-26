---
id: T080
title: "Import command: run one import over every configured bank"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#import-command
allow_deps: false
depends_on: [T079]
paths: []
created: 2026-12-26
source: roadmap G2
---
## Goal
Build the function behind the import command, as `src/import-command/SPEC.md` § Import command (T079) describes it. It loads the
config, facts and secrets, opens the store, reads each bank's consent and links with `readBankConsent`, builds one route per bank
with `createEnableBankingRoute`, and calls `runImport` once (`src/ingest/SPEC.md` § Schedule). It prints the outcome for each
account, without amounts or tokens, and gives an exit code. Everything from the process is injected (arguments, environment,
clock, HTTP client, output, stop signal), so the tests use a fake HTTP client, a real store in a temporary directory and
synthetic data.

Not in this task:
- The entry file, the script in `package.json` and how a scheduler starts the command (T081). Until then nothing starts it.
- A change to the behaviour of `src/ingest`, `src/consent-command`, `src/store` or the adapter.
- A route for the SB1 adapter.
- The push command, the balance check and alerts.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase only takes over the criteria that the SPEC of T079 gives to this task. It changes the SPEC only where a gap
  shows. [U]
- The risk is security: the store key, the signing key and the consent links pass through this function. [U]
- No new dependency; every part that the command joins is merged (T066, T068, T069, T072, T073). [V] (read from the code)
- The boundary test of `src/secret-refs` (SR1) lists its importers by file name. The test-writer updates it for the one file of
  this module, as the SPEC amendment of T079 says; the implementer changes no test. [L]
