---
id: T084
title: "Push command: push the stored records"
module: push-command
type: feature
risk: security
spec: src/push-command/SPEC.md#push-command
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G3
---
## Goal
`pnpm finance:push`, with or without `--preview`, pushes the records that the import command has stored, and no longer needs a
synthetic records file. For each account that is mapped to Actual, the command reads the records with `storedRecords`
(`src/ingest/SPEC.md` § Stored records) from the store that it already opens, and gives them to `runPush`. The specs ask for this
in `src/ingest/SPEC.md` § Out of scope ("Follow-up task: Push command") and `src/push-command/SPEC.md` § Purpose and
§ Out of scope. It builds on T061 and T062 (push command), T067 (`storedRecords`) and T080 and T081 (import command), all merged.
This is the last task that roadmap goal G3 needs.

In scope for the spec phase:
- `src/push-command/SPEC.md`: where the records come from, the order of a command, what happens when the records of an account
  cannot be read, the output, messages, exit codes and allowed imports, and a step for stored records in § Check by hand. It says
  which of the criteria PC1 to PC11 and PE1 to PE9 are amended, so that the test-writer can update their tests.
- `src/push-command/CLAUDE.md`, and the lines in `src/ingest/SPEC.md`, `src/actual-sync/SPEC.md`, `src/import-command/SPEC.md` and
  `src/consent-command/SPEC.md` that call this work still to be done.

Not in this task:
- A change to the behaviour of `src/ingest`, `src/store` or `src/actual-sync`, or to the planning rules of a push.
- Fetching or importing in the push command, starting it after an import, and a schedule or service files.
- The balance check and matching transfers (roadmap G4), and alerts (G5).
- The check of `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` in the push command.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- One task: the change is one new source of records in a command that exists, and no part of it is of use alone. [U]
- The risk is security: the command reads financial data from the encrypted store and handles the store key and the API key.
  Amounts are passed on unchanged. [U]
- No new dependency, outside host, port, secret, config option or fact is needed. `IngestRecord` is assignable to `PushRecord`
  (`src/actual-sync/types.ts`), and the store is already opened with the configured key. [V] (read from the code)

Already fixed by approved specs, to keep:
- Stored records are read only through `storedRecords`. One invalid record gives `stored-invalid` for the whole account, and no
  record is skipped or repaired (`src/ingest/SPEC.md` § Stored records).
- Nothing is printed but the fixed forms: no record id, description, amount or date (`src/push-command/SPEC.md` § Output).
- All reads that can lead to a refusal come before the client is made, and exit code 1 means that no client was made (§ Exit
  codes). A `pushed` list is saved only for a `done` account, and never in a preview.

Proposed answers for the spec phase:
- Without `--records` the command pushes the stored records. `--records <path>` stays as an optional test input with its present
  rules, because the check by hand of T062 uses it. A command uses one source, never both. [U]
- The stored records are read after the store is opened, next to the saved `pushed` lists, for mapped accounts only. With no
  mapped account the command still reads no secret and opens no store. [U]
- When the stored records of one account cannot be read (`stored-invalid` or a store error), that account is left out of the
  run and gets a fixed line with the kind. The other accounts are pushed, and the exit code is 2. The account must not be pushed
  with an empty list, because it would then look `done`. [U]
- A mapped account without any stored record is not an error: nothing is created, and the import command reports why an account
  has no data. [U]
- `record <n>` in an `invalid` line is, for stored records, the position in the account's own list, from 0. [U]
- `src/push-command` may import `src/ingest/index.ts`, only for `storedRecords`. `src/actual-sync` still does not import ingest. [U]

## Before first use
For the user of the app, with a local test server, an invented budget, a test store and synthetic data only:
- The check by hand H1 to H10 of `src/push-command/SPEC.md` § Check by hand, if it is not done yet (table in the task file of T062).
- After an import from the aggregator's test bank into the test store (check by hand of T081): `pnpm finance:push --preview`, then
  `pnpm finance:push`, then the same again. Expected: a plan without changes in Actual; the entries in Actual's own app with the
  right date, amount and cleared status; then nothing created, updated or deleted. The spec phase gives the final steps.
