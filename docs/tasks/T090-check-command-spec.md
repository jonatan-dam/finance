---
id: T090
title: "Check command: run the balance check and show the result (spec)"
module: check-command
type: spec-only
risk: security
spec: src/check-command/SPEC.md#check-command
allow_deps: false
depends_on: [T089]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
Create `src/check-command/SPEC.md` and `src/check-command/CLAUDE.md` for the command with which the user of the app runs the balance
check of the stored records. It reads the config and the two store secrets, opens the store, calls `checkBalances` (T089) once and
prints one line per configured account, by default without amounts and dates. `src/reconcile/SPEC.md` § What runs the check gives
the requirements, and the first remaining follow-up task in its § Out of scope asks for this SPEC. The command is a composition
root like `src/import-command` and `src/push-command`. No code.

In scope:
- The function behind the command, with everything from the process injected: the order of a start, the arguments, the output
  lines, the messages, the exit codes and the failures. At most 12 acceptance criteria, with invariants and synthetic examples.
- `--show-amounts`, which also prints `from`, `to` and `difference` of the account and of each gap, and is refused when stdout is
  not a terminal.
- § Out of scope, with a `Follow-up task:` line for each later piece, in the order in which they must be built: the function; the
  entry file with the script `finance:check`; the transfers (`src/reconcile/SPEC.md` § What shows the pairs).
- Small matching changes in other specs and `CLAUDE.md` files, only where they list who may import a module or what is still to be
  built: `src/secret-refs` (SR1) and `src/reconcile`.

Not in this task:
- Code, and any change to the rules or the results of the balance check.
- The steps of the entry file, how the command is started and the check by hand. The task that builds the entry file specifies them.
- The line of the transfers and `--show-transfers`: they come after transfer matching is built.
- Comparing Actual's balance with the bank's balance (push command), and alerts (roadmap G5).
- Service or timer files for one machine.

## Acceptance criteria (copied from the approved SPEC section)
The full text is in `src/check-command/SPEC.md` § Acceptance criteria. This task has no code; the task that builds the function
meets the criteria.

- [ ] CK1 Exports, imports, no new dependency, and the list of SR1 with `src/check-command/start.ts`.
- [ ] CK2 Every other argument is refused with the usage line and 1, never repeated, before the config is read.
- [ ] CK3 `--show-amounts` without a terminal is refused with 1 before the config, the secrets and the store.
- [ ] CK4 Each refusal for the config, the secrets and the store gives 1 with its message; the first cause is reported.
- [ ] CK5 Without an account: one fixed line and 0, without secrets or a store.
- [ ] CK6 No row of the store changes; a missing store gives `unknown`; the check works beside an open write transaction.
- [ ] CK7 The default line for every kind, reason and code, one per account in config order.
- [ ] CK8 The days, differences and gap lines with `--show-amounts`, with exact amounts.
- [ ] CK9 Only the fixed forms, with no marker in them; no day or difference without the option.
- [ ] CK10 The exit code for every result.
- [ ] CK11 Never rejects, also when the outputs or the input throw; the store is always closed.
- [ ] CK12 The examples K1 to K12.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the SPEC and `CLAUDE.md` of `src/check-command` (CK1 to CK12, invariants, examples K1 to K12); the amendment of SR1 for
  `src/check-command/start.ts`; matching references in `src/reconcile/SPEC.md`. Commit: `T090: hand-off spec`.
- **Next step:** the spec gate. After the merge, add a task for the function (first `Follow-up task:` line in
  `src/check-command/SPEC.md` § Out of scope), then one for the entry file.
- **Failing checks:** none (`pnpm check:fast`: types and the 183 affected tests pass; `pnpm public:check` passes). `pnpm check` was
  not run by hand.
- **Files changed:** `src/check-command/SPEC.md`, `src/check-command/CLAUDE.md`, `src/secret-refs/SPEC.md`,
  `src/secret-refs/CLAUDE.md`, `src/reconcile/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Spec first, because the module has no SPEC yet. The function and the entry file are built by tasks of their own, as for the import
  command (T079 to T081), so that each stays within 12 criteria. [U]
- The risk is security: the command handles the store key, and its output is about financial data. [U]
- No new dependency, outside host or port. The command contacts no bank and no Actual server. [V] (read from
  `src/reconcile/SPEC.md` § What runs the check)
- The secrets are read from the secrets directory, as the other commands do (ADR 0012). Nothing changes in how they are stored. [V]
  (read from `src/import-command/SPEC.md`)

Already fixed by the approved SPEC of `src/reconcile`, to keep:
- One line per account with its id, the kind, the reason or code, and the counts `compared`, `newerNotCompared` and the number of
  gaps. An `unknown` account is always named as such.
- Exit codes: 0 when every account is `equal`, `unconfirmed` or `unknown`; 1 when the command was refused; 2 when an account is
  `mismatch` or `error`.
- The command can run at any time, also during an import, and changes no import data.

Decided in the spec phase, without an interview:
- Every proposed answer below is used, with the refinements that follow. [U]
- Amounts are printed with `toDecimalString` of `src/core` and the unit `kr`: exact text from the integer øre, without separators.
  The formatters of `src/planner-web` are internal to that module and are not used. [U]
- The option is checked in the order arguments, terminal, config, so a refusal for amounts never depends on the config. [U]
- All lines are made before the first is written, so an exception always gives 1 with nothing on stdout, and exit code 1 never
  comes with half a result. [U]
- Each gap has a line of its own after the line of its account, with `confirmed` or `not confirmed`; the default line has only the
  number of gaps, as the SPEC of `src/reconcile` says. [U]
- `accountLines` and `needsAttention` are internal functions with a fixed file, so that results such as `amount-out-of-range` can be
  tested without a store, as in the import command. [U]
- Stop signal, checked against the store: the reads leave nothing behind, and a new file or a migration is written in transactions,
  so the function needs no handling. [L] (read from the code of `src/store`, not tried)
- A check beside an open write transaction of another connection reads the data before it. [L] (not tried in this session; CK6 tests
  it)
- A wrong store path gives an empty store and exit code 0. It is named in § Open questions of the SPEC and not changed here, because
  that needs a change to `src/store`. [U]
- 12 criteria, so no split. The function and the entry file are already separate tasks. [U]
- No ADR, no new fact and no new config option. [V] (read from the specs)

Settled in the spec phase; these were the proposed answers:
- Whether stdout is a terminal. Proposed: an injected value, so that tests need no real terminal. The refusal comes before the config
  and the secrets are read. [U]
- Other arguments. Proposed: any unknown or repeated argument is refused without being repeated, because it could be a pasted
  secret. [U]
- A config without accounts. Proposed: the line `no account is configured` and exit code 0, without reading secrets or opening a
  store, as in the import command. [U]
- `openStore` creates a store file when there is none, and migrates an older one. Proposed: accept it as the other commands do and
  say so in the SPEC, with no change to `src/store`. Every account that can be checked is then `unknown`, never `equal`. [U]
- How an amount is printed. Proposed: with an existing formatter of the app if one fits; else the integer in øre, never through
  floating point. [U]
- A stop signal. Proposed: it needs no handling in the function, because the command only reads and sends nothing. The spec phase
  checks this against how the store is closed. [U]
- Which file imports `src/secret-refs`. Proposed: one fixed file of the module, named in the amendment of SR1, because the approved
  test of SR1 lists the files. The test-writer of the task that builds the function updates that list. [U]
