---
id: T079
title: "Import command: config, facts, secrets and routes for one import run (spec)"
module: import-command
type: spec-only
risk: security
spec: src/import-command/SPEC.md#import-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G2
---
## Goal
Create `src/import-command/SPEC.md` and `src/import-command/CLAUDE.md` for the command that an outside scheduler starts often. It
reads config, facts and secrets, builds one route per configured bank, calls `runImport` once and prints the outcome for each
account, without amounts or tokens. `src/ingest/SPEC.md` § Schedule and the line "Import command" in its § Out of scope ask for
it. It is a composition root like `src/push-command` and `src/consent-command`, and it builds on `runImport` and
`createEnableBankingRoute` (T068, T069), `readBankConsent` and `aggregatorOptions` (T073), `createSigner` and `createHttpClient`
(T072) and `ingest.fetch` (T066), all merged. No code.

In scope:
- The function behind the command, with everything from the process injected: the order of a start, the input of `runImport`,
  the output lines, the messages, the exit codes, and what a stop signal does. T080 builds it.
- The entry file `main.ts`, the script `finance:import`, how an outside scheduler starts the command, and the check by hand.
  T081 builds it.
- Small matching changes in other specs, only where they list who may import a module or what is still to be built: the specs
  and `CLAUDE.md` of `src/secret-refs` (SR1), `src/ingest` and `src/consent-command`.

Not in this task:
- Code.
- A change to the due rule, the order of a run, the import of a stored response, or the aggregator route (`src/ingest`).
- A route for the SB1 adapter, until that adapter has a spec.
- Reading stored records in the push command (roadmap G3), the balance check (G4) and alerts (G5).
- Service or timer files for one machine: they are installation, outside this repository.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

The SPEC gives each criterion to T080 or T081, at most 12 to each.

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Spec first, because the module has no SPEC yet. The code is split as for the push command (T061, T062): the function first
  (T080), then the entry file (T081). [U]
- The risk is security: the command handles the store key, the signing key of the aggregator app and the consent links. [U]
- No new dependency, outside host or port. The only host is the one of the fact `enable_banking.api.base_url`. The command opens
  no listening port. [V] (read from the specs)
- Secrets are read as the consent command reads them, from the secrets directory (ADR 0012). Nothing changes in how they are
  stored. [V] (read from the specs)

Already fixed by approved specs, to keep:
- Without `ingest.fetch` in the config the command refuses to start. It also refuses when the fact
  `enable_banking.background_fetches_per_day` or `enable_banking.rate_limit_pause` is unknown (`src/ingest/SPEC.md` § Config
  options). A fact never gets a default in code.
- `limit-above-fact` and `too-many-sync-times` come from `runImport`; the command only reports them (`src/config/SPEC.md`
  § Ingest fetch options).
- `runImport` keeps the daily limit, also with two runs at the same time (`busy`), so the command needs no lock of its own
  (`src/ingest/SPEC.md` § Order of a run, step 5).

For the spec phase to settle, each with a proposed answer:
- Banks with `adapter: "sb1"`: there is no route for them. Proposed: their accounts get a line of their own that says so, no
  request is made for them, the other banks are imported, and the exit code is 2, so that missing data is never silent. [U]
- A problem that concerns one bank only (credentials with the wrong form, an error of `checkBank`, a stored consent that cannot
  be read). Proposed: a line names the bank and the kind, the other banks are imported, and the exit code is 2. Problems with
  the config, the facts, the secrets directory or the store refuse the whole command with 1 before any request. [U]
- Whether the accounts of a bank whose stored consent cannot be read still go to `runImport` with `consent` null. Proposed:
  yes, so that a response left from an earlier run is still imported; the line about the bank tells the real cause. [U]
- Arguments. Proposed: none; any argument is refused without being repeated. Fetching on demand is out of scope in
  `src/ingest/SPEC.md`. [U]
- The output. Proposed: one line per account as soon as it is finished (`report` of `runImport`), with only the configured
  account id, counts, reasons and kinds. Never an amount, balance, date of a transaction, description, record id, consent id,
  `uid`, address, path or secret. [U]
- The exit codes. Proposed: 0 when every account was imported or had nothing to do (`not-due`, `daily-limit`, `paused`,
  `busy`); 1 when the start was refused and no request was sent; 2 for everything else, such as `no-consent`,
  `consent-expired`, `not-linked`, `clock`, `stopped`, or a failed fetch or import. [U]
- A stop signal. Proposed: the account that has started is finished and the later ones get `stopped`, as `runImport` does it.
  The SPEC gives the longest time this can take from the request limits in the config, so that a service manager waits long
  enough before it ends the process by force. [U]
- The boundary test of `src/secret-refs` lists exactly which files import that module, so SR1 needs an amendment for the one
  file of this module that does; the test-writer of T080 then updates the test. [V] (read from
  `src/secret-refs/secret-refs.boundaries.test.ts`)
