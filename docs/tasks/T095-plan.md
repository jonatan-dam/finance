# Plan: T095 Check command: show the transfers between the user's own accounts

Source: `src/check-command/SPEC.md` § Order of a command, § Output (Transfers), § Messages, § Exit codes, CT1 to CT11, § Invariants and
the examples K18 to K25. The code changes are in three files that exist: `output.ts`, `start.ts` and `command.ts`. No new file,
dependency, config option, fact, outside host or listening port.

Approved tests, frozen: every `*.test.ts` in `src/check-command`, `tests/helpers/check-command.ts`, `tests/helpers/check-entry.ts`,
`tests/helpers/check-transfers.ts`, and the two files in `fixtures/check-command/`.

State at plan time [V] (local run, 2026-12-27): `pnpm typecheck` passes. In `src/check-command` 160 tests fail, because the line of
the transfers, the option or the new usage text is missing. Outside it only 9 tests fail: B11 and B14 of `src/actual-sync`, known to
fail in the AI sandbox only.

## Steps (at most 7)
1. Lines of the transfers: `src/check-command/output.ts`. Done when
   `pnpm exec vitest run src/check-command/output.test.ts src/check-command/output.transfers.test.ts` passes.
   - `transferLines(check, showTransfers)` with the signature of the SPEC: pure, a `switch` over `check.kind` without a `default`, as in
     `accountLines`, so that a new kind fails the type check. `TransferCheck` and `TransferRecord` come with `import type`.
   - `matched`: the line with the lengths of `pairs` and `ambiguous`. Only with `showTransfers` do the pairs follow, then the groups, in
     the order of the result. Sort nothing. The number of a group is its index plus 1.
   - A pair prints the amount of `to`. That of `from` is negative, so using it would print a sign. A record in a group prints its own
     amount. Both use `toDecimalString`; no arithmetic on an amount.
   - One small helper makes `<account> on <day>` from `accountId` and `bookingDate`. Nothing here reads a record's `id`.
   - Update the comment at the top of the file: what a line holds without `showTransfers`.
2. The two options: `src/check-command/output.ts` and `src/check-command/start.ts`. Done when `pnpm typecheck` and `pnpm lint` pass, with
   the tests of CT2 and CT3 that expect a refusal. The rest of those files waits for step 3.
   - `output.ts`: `USAGE` becomes `usage: [--show-amounts] [--show-transfers]`. `NEEDS_TERMINAL` becomes a function `needsTerminal(option)`.
     Its parameter has the type of the two fixed option names, not `string`, so that no other argument can get into a message.
   - `start.ts`: every argument must be one of the two names (a type guard), and none may occur twice. Otherwise `refuse(USAGE)`.
     Compare whole texts only: no `startsWith`, no trimming.
   - Then: when there is an argument and `io.stdoutIsTerminal` is false, refuse with `needsTerminal` of the first argument.
   - Only after both checks is `io.env` read, as now. `Start` gets `showTransfers` beside `showAmounts`.
3. Search for transfers in the command: `src/check-command/command.ts`. Done when `pnpm exec vitest run src/check-command` is green.
   - In `check`, after the awaited `checkBalances`, `await findTransfers(store.imports, config)`, once and in every case. Not in
     parallel with `checkBalances`, and still inside the `try` that keeps the store open.
   - The lines are those of all accounts, then `transferLines(transfers, showTransfers)`. All of them are made before the first is
     written. The code is 2 when `needsAttention` holds for an account or `transfers.kind` is `error`, else 0.
   - The branch without accounts does not change: it returns before a secret is read, so there is no line of the transfers.
   - Update the comment of `runCheckCommand` to the text in the SPEC. `index.ts`, `types.ts`, `limits.ts` and `main.ts` stay as they are.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 in the sandbox.
   - `pnpm check` stops at the first failing part, so in the sandbox it stops at `pnpm test`. Run the parts separately, and those that
     do not depend on each other at the same time, as § Check commands lists. Report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/check-command/output.ts`: `transferLines`, the usage text and the terminal message by option.
- `src/check-command/start.ts`: the two options and `showTransfers` in `Start`.
- `src/check-command/command.ts`: the call of `findTransfers`, its lines and the exit code.
- `docs/tasks/T095-check-command-transfers.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] CT1 Only `checkBalances`, `findTransfers` and types from `src/reconcile`; no new export: met by steps 1 to 3, checked by
      `src/check-command/check-command.exports.test.ts`.
- [ ] CT2 Refused arguments and the usage line: met by step 2, checked by `src/check-command/run.transfers.refusals.test.ts` and
      `src/check-command/run.refusals.test.ts`.
- [ ] CT3 Without a terminal, the message names the first option: met by step 2, checked by
      `src/check-command/run.transfers.refusals.test.ts`.
- [ ] CT4 No account in the config: met by steps 2 and 3, checked by `src/check-command/run.transfers.refusals.test.ts`.
- [ ] CT5 The one line for each kind and code: met by step 1, checked by `src/check-command/output.transfers.test.ts`.
- [ ] CT6 The lines of pairs and groups, and their amounts: met by step 1, checked by `src/check-command/output.transfers.test.ts`.
- [ ] CT7 The line comes once, after all accounts, for what `findTransfers` gives: met by step 3, checked by
      `src/check-command/run.transfers.test.ts`.
- [ ] CT8 The two options are independent: met by steps 1 to 3, checked by `src/check-command/run.transfers.test.ts`.
- [ ] CT9 Exit code 2 for `error` only: met by step 3, checked by `src/check-command/run.transfers.test.ts`.
- [ ] CT10 No marker, and no day or amount that was not asked for: met by steps 1 and 3, checked by
      `src/check-command/run.transfers.test.ts` and, after every command, by `tests/helpers/check-command.ts`.
- [ ] CT11 The entry file, and the examples K18 to K25: met by steps 1 to 3, checked by `src/check-command/entry.transfers.test.ts`,
      `src/check-command/run.examples.test.ts` and `pnpm fixtures:check`.
- [ ] CK3 to CK12 and CE1 to CE12 still hold: met by steps 1 to 3, checked by the other test files of `src/check-command`.
- [ ] § Invariants: met by steps 1 to 3, checked by `src/check-command/run.transfers.properties.test.ts` and
      `src/check-command/run.properties.test.ts`.

## Risks
- Privacy: a record's `id` can hold its text. Only `transferLines` sees records, and it uses three of their fields. CT10 tests it with
  markers; the reviews should also read it in `output.ts`.
- Privacy: an argument can be a pasted secret. Only the two fixed names can reach a message, by the type of `needsTerminal` and the
  check before it. CT2 tests it with a marker.
- Security, without a new test: the store key and the closing of the store. This task leaves `openConfiguredStore` and the `finally` in
  `command.ts` as they are. An `await` left out before `findTransfers` would let the store close during the search.
- An import that commits between the two calls can add records that only the transfers see. The SPEC accepts this [V] (read from
  § Effect on the store).
- `pnpm check:fast`, and so the Stop hook, fails until step 3 is done, because most tests need the whole command. Do steps 1 to 3 in one
  session.
- `pnpm test -- <path>` ran the whole suite instead of one path [V] (local run, 2026-12-27). Use `pnpm exec vitest run <path>`.

## Open questions
None

## Check commands
- The command that each step names, after that step; `pnpm check:fast` after step 3.
- Before `/end-session`, every part of `pnpm check`. Start these at the same time, each as a command of its own; the limits on workers
  keep the two test runs from overloading the machine. Together the two test runs are the whole of `pnpm test`:
  - `pnpm exec vitest run src/check-command --maxWorkers=4`
  - `pnpm exec vitest run --exclude "src/check-command/**" --maxWorkers=4`
  - `pnpm typecheck`
- Then, also at the same time: `pnpm lint`, `pnpm format:check`, `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`,
  `pnpm secrets:scan`, `pnpm public:check`.
- If a test of time or signals fails while other commands run, run its file once more alone and report both results.
