---
id: T093
title: "Check command: run the balance check and print the result"
module: check-command
type: feature
risk: security
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T089, T090]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
Build the function behind the check command, as `src/check-command/SPEC.md` § Check command (T090) describes it. `runCheckCommand`
reads the config and the two store secrets, opens the store, calls `checkBalances` (T089) once and prints one line per configured
account, by default without amounts and dates. With `--show-amounts` in a terminal it also prints the days and the differences. It
gives an exit code. Everything from the process is injected, so the tests use a real store in a temporary directory and synthetic
data. This is the first follow-up task in § Out of scope there (CK1 to CK12).

Not in this task:
- The entry file, the script `finance:check` and how the command is started (T094). Until then nothing starts the function.
- The line of the transfers and `--show-transfers` (T095).
- Any change to the behaviour of `src/reconcile`, `src/store`, `src/config` or `src/secret-refs`.
- Comparing Actual's balance with the bank's balance (push command), and alerts (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC section is approved (T090) and has 12 criteria. The spec phase only takes them over, and changes the SPEC only where a gap
  shows against the merged code of the parts that the command joins. [U]
- The risk is security: the function handles the store key, and its output is about financial data. [U]
- No new dependency, outside host, listening port, fact or config option. [V] (read from the SPEC)
- The approved test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`) lists its importers by file name. The test-writer adds
  `src/check-command/start.ts`, title included, as CK1 says; the implementer changes no test. [V] (read from the SPEC)
- The start repeats parts of the start of the import command. One shared file is left out, as in the earlier commands. [U]
