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
- Small matching changes in other specs, only where they list who may import a module or what is still to be built: the specs
  and `CLAUDE.md` of `src/secret-refs` (SR1), `src/ingest` and `src/consent-command`.

Not in this task:
- Code.
- The entry file `main.ts`, the script `finance:import`, how an outside scheduler starts the command, and the check by hand.
  They were in scope at first; T081 now specifies and builds them (see "Decisions and assumptions").
- A change to the due rule, the order of a run, the import of a stored response, or the aggregator route (`src/ingest`).
- A route for the SB1 adapter, until that adapter has a spec.
- Reading stored records in the push command (roadmap G3), the balance check (G4) and alerts (G5).
- Service or timer files for one machine: they are installation, outside this repository.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/import-command/SPEC.md` § Acceptance criteria. This task has no code; T080 meets the criteria.

- [ ] IC1 Exports, imports, no new dependency, and the list of SR1 with `src/import-command/start.ts`.
- [ ] IC2 Each refusal gives 1 with its message, no output line, no request and no changed row; the first cause is reported.
- [ ] IC3 Nothing to import: only accounts without a route (2), or no account (0), without facts, secrets or a store.
- [ ] IC4 The run gets the times, zone, limits, window, retention and pause from the config and the two facts.
- [ ] IC5 Only `GET` requests, for linked accounts, with the credentials of their own bank and the configured limits.
- [ ] IC6 Records and balances are stored, a second command does nothing, and stored consents are only read.
- [ ] IC7 A problem of one bank gives its line, `bank-problem` and 2; other banks are imported.
- [ ] IC8 A leftover response is imported when only the credentials or the stored consent have a problem.
- [ ] IC9 Only the fixed lines, in the fixed order, one per account, with no marker in them.
- [ ] IC10 The exit code for every outcome.
- [ ] IC11 A stop signal before and during the run; never rejects; the store is always closed.
- [ ] IC12 The examples N1 to N12.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; it waits for the spec gate.
- **Done:** first session: the SPEC and `CLAUDE.md` of `src/import-command`; the amendment of SR1 for
  `src/import-command/start.ts`; matching references in the specs of `src/ingest` and `src/consent-command`. Second session:
  the task was above the limit of 12 criteria, so the entry file with its 10 criteria left the SPEC and is follow-up work
  (T081). IC1 to IC12 did not change. Both commits: `T079: hand-off spec`.
- **Next step:** the spec gate. After the merge, T080 takes over IC1 to IC12. The spec phase of T081 writes SPEC § Entry file,
  with "Input for T081" below as a start.
- **Failing checks:** none (`pnpm check:fast`: types pass, no affected test; `pnpm public:check` passes). `pnpm check` was not
  run by hand.
- **Files changed:** `src/import-command/SPEC.md`, `src/import-command/CLAUDE.md`, `src/secret-refs/SPEC.md`,
  `src/secret-refs/CLAUDE.md`, `src/ingest/SPEC.md`, `src/consent-command/SPEC.md`, `src/consent-command/CLAUDE.md`,
  `docs/STATUS.md`, this file.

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

Decided in the spec phase, without an interview:
- Every proposed answer below is used, with the refinements that follow. [U]
- An account of a bank with wrong credentials or a stored consent that cannot be read is shown as `bank-problem`, not as
  `no-consent`, because giving a new consent may not be what is needed. [U]
- Wrong credentials are treated like a stored consent that cannot be read: the bank goes to `runImport` with `consent` null, so
  a leftover response is still imported. After an error of `checkBank` the bank is left out, because its rules cannot be
  trusted; its responses stay in the store. [U]
- Accounts without a route have the reason `no-route`, and their lines come last, so that a refused run prints nothing on
  stdout. [U]
- A bank without a configured account gets no line and none of its secrets is read. [U]
- Without any account to import, the command ends before it reads facts and secrets, as the push command does. [U]
- A stop signal before the run is a refusal (1), as in the push command. During the run it never cuts off a request. [U]
- A failed import of a leftover response gives 2 at every start until it is solved, so the problem is not silent. [U]
- The adapter's request log goes to stderr, as in the consent command: operation, status and attempt only. [U]
- Only `src/import-command/start.ts` imports `src/secret-refs`. The name is fixed now, because the test of SR1 lists files. [U]
- `accountLine` and `needsAttention` are internal functions with a fixed file, so that outcomes such as `busy` can be tested. [U]
- Split: the first draft had 22 criteria, above the limit of 12. This task keeps the 12 of the function (IC1 to IC12), which can
  be merged and built without the rest. The entry file, how the command is started and the check by hand are the follow-up
  task that already exists as T081. Its task file still says that the SPEC of T079 gives its criteria and the final steps of
  the check by hand; its own spec phase writes them instead. [U]
- No ADR: the scheduler and the separate command are already decided in ADR 0019. No new fact and no new config option. [V]

Settled in the spec phase; these were the proposed answers:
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

## Input for T081 (not part of this task's SPEC, not approved by its gate)
Worked out in the first session, for the spec phase of T081 to check and use. Everything is [U] unless stated.
- Same steps as `src/push-command/SPEC.md` § Entry file, with the prefix `finance import: `: check `--disable-sigusr1` in
  `process.execArgv` before anything else; ignore errors of the outputs; keep the signal handlers until the end; load the index
  files of this module and of the adapter; run; end with the result as exit code, never by force.
- `repoDir` and `factsPath` come from the location of `main.ts`, never from the working directory.
- The repository's own facts name the real aggregator, so a test with them must end at or before step 3 of the SPEC's § Order
  of a command. Every other test starts a copy of the program in a temporary directory, whose synthetic facts name
  `https://127.0.0.1:<port>`. `aggregatorOptions` accepts such a base URL [V] (read from the code).
- That port is a small TCP server of the test: one that ends each connection at once, or one that never answers, so that a
  request ends at `request_timeout_ms`. No certificate is needed. Node.js reports both as a failed request [L], so the
  accounts get `network` for both parts, and a second start at once gives `not-due`.
- For whoever starts the command: use `node` directly, because `pnpm` can lose the exit code after a signal; no option that
  opens the inspector; no secret in the environment or the arguments; start it often, because the time between two starts is
  how late a fetch can be; do not start again at once after exit code 2; wait for the longest time of § Stop signal before
  ending it by force.
- The check by hand: the steps H1 to H6 in the task file of T081, with exit codes 0, 0, 2 and 2 for H1 to H4. H4 needs at least
  two linked accounts.
