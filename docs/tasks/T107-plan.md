# Plan: T107 Check command: show how far each account is imported

Source: `src/check-command/SPEC.md` § Check command (the internal functions), § Order of a command (steps 1, 2, 4, 7 and 9), § Output
(Imports), § Messages, § Exit codes, § Failures, § Imports and disk, CP1 to CP12, § Invariants and the examples K36 to K45. Code changes in
three files that exist, `output.ts`, `start.ts` and `command.ts`, and one new internal file, `import-progress.ts`. No new export,
dependency, config option, fact, outside host or listening port.

Approved tests, frozen: every `*.test.ts` in `src/check-command`, `src/push-command/push-command.chain.test.ts`, the helpers
`tests/helpers/check-*.ts` and the files in `fixtures/check-command/`.

State at plan time [V] (local run, 2026-12-27): `pnpm typecheck` passes. In the whole of `pnpm test` 164 tests fail: 155 in
`src/check-command`, as they must before the code exists, and 9 in `src/actual-sync/create-client.download.test.ts` (B14) and
`src/actual-sync/create-client.offline-budget.test.ts` (B11). The plans of T095 and T102 name B11 and B14 as failing in the AI sandbox
only [L].

## Steps (at most 7)
1. The line of an import and the messages: `src/check-command/output.ts`. Done when
   `pnpm exec vitest run src/check-command/output` passes.
   - `AccountImportCheck` and `importLine(check)` with the signatures of the SPEC. `StoredImportProgress` comes with `import type`.
   - Pure, a `switch` over `result.kind` without a `default`, as in `transferLines`, so that a new kind fails the type check. The days
     are printed as they are. `triedOnOtherDay` is not read.
   - `ShowOption` gets `"--show-imports"`, and `USAGE` becomes the text of § Messages.
   - Update the comment at the top of the file: without the three options, no line on `out` holds an amount or a day.
2. Reading the progress of one account: `src/check-command/import-progress.ts` (new). Done when
   `pnpm exec vitest run src/check-command/import-progress.test.ts` passes.
   - `checkImport(imports, accountId)` calls `storedImportProgress` once, awaited inside a `try`, so that a throw and a rejection both
     end in the `catch`.
   - `stored-invalid` stays `stored-invalid`. Every other error, `not-found` included, and any exception give `storage`. The `catch` binds
     no exception, so nothing of it can be passed on.
   - `src/reconcile/read.ts` has the same rule, but it is internal to that module: do not import it.
3. The option: `src/check-command/start.ts`. Done when
   `pnpm exec vitest run src/check-command/run.imports.refusals.test.ts -t "CP2|CP4"` and
   `pnpm exec vitest run src/check-command/run.refusals.test.ts src/check-command/run.transfers.refusals.test.ts` pass.
   - `isShowOption` also accepts exactly `--show-imports`, and `Start` gets `showImports`. The order of the checks and the message for the
     first option in `args` stay as they are.
   - CP3 passes only after step 4: its tests also run each list of options in a terminal.
4. The imports in the command: `src/check-command/command.ts`. Done when
   `pnpm exec vitest run src/check-command src/push-command/push-command.chain.test.ts --maxWorkers=6` is green.
   - In `check`, after `findTransfers` has ended, and only with `showImports`: `checkImport(store.imports, id)` for each of
     `config.accounts`, one after the other in config order. A loop with `await`, not `Promise.all`. Without the option it is never called.
   - The lines: those of the accounts, then `importLine` for each import, then those of the transfers.
   - The code is also 2 when a result has the kind `error`. No other kind and no day is looked at.
   - It stays inside the `try` with the open store. The branch without an account does not change.
   - No consent, clock, route or `alerts.import_max_age_days` is read.
5. Full check: no further files. Done when every part of `pnpm check` passes, except the 9 tests of `src/actual-sync` in the sandbox.
   - Run the parts as § Check commands lists, and report each result. In the sandbox `pnpm check` itself stops at `pnpm test`.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, `index.ts`, `main.ts` or `package.json`.

## Files to touch
- `src/check-command/output.ts`: `AccountImportCheck`, `importLine`, the third option and the usage text.
- `src/check-command/import-progress.ts` (new): `checkImport`.
- `src/check-command/start.ts`: accepts the option and gives `showImports`.
- `src/check-command/command.ts`: reads the imports, their lines and their part of the exit code.
- `docs/tasks/T107-check-command-show-imports.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] CP1 Only `storedImportProgress` and types from `src/ingest`, no new export or dependency: met by steps 1 and 2, checked by
      `src/check-command/check-command.exports.test.ts` and the `git diff` of step 5.
- [ ] CP2 The usage line and the refused arguments: met by steps 1 and 3, checked by `src/check-command/run.imports.refusals.test.ts`,
      `src/check-command/run.refusals.test.ts` and `src/check-command/run.transfers.refusals.test.ts`.
- [ ] CP3 Refused without a terminal: met by steps 1, 3 and 4, checked by `src/check-command/run.imports.refusals.test.ts`.
- [ ] CP4 No account in the config: met by step 3, checked by `src/check-command/run.imports.refusals.test.ts`.
- [ ] CP5 `importLine`: met by step 1, checked by `src/check-command/output.imports.test.ts`.
- [ ] CP6 One line for each account, in its place: met by steps 2 and 4, checked by `src/check-command/run.imports.test.ts`.
- [ ] CP7 `checkImport` and its errors: met by steps 2 and 4, checked by `src/check-command/import-progress.test.ts` and
      `src/check-command/run.imports.test.ts`.
- [ ] CP8 The exit code: met by step 4, checked by `src/check-command/run.imports.test.ts`.
- [ ] CP9 The three options are independent: met by step 4, checked by `src/check-command/run.imports.test.ts`.
- [ ] CP10 Nothing else of the stored state is shown: met by steps 1 and 4, checked by `src/check-command/run.imports.test.ts` and, after
      every command, by `tests/helpers/check-command.ts`.
- [ ] CP11 The entry file: met by steps 1 to 4, checked by `src/check-command/entry.imports.test.ts`.
- [ ] CP12 The examples K36 to K45, and K10: met by steps 1 to 4, checked by `src/check-command/run.examples.test.ts`,
      `src/check-command/entry.start.test.ts` and `pnpm fixtures:check`.
- [ ] The criteria of T090, T094, T095 and T102 still hold: met by steps 1 to 4, checked by the other test files of `src/check-command` and
      by `src/push-command/push-command.chain.test.ts`.
- [ ] § Invariants that name the imports: met by steps 1 to 4, checked by `src/check-command/run.imports.properties.test.ts`.

## Risks
- No test sees that the progress is read after the balances and the transfers, and for one account at a time (§ Order of a command, step 7).
  The review must check it in `command.ts` against step 4.
- Privacy: other parts of the import state could reach a line. `storedImportProgress` gives out only the kind, one day and
  `triedOnOtherDay` [V] (read from `src/ingest/import-progress.ts`), and only `importLine` builds the line. CP10 tests it with markers.
- Privacy: days in a log. The option goes through the same terminal check as the two others, before the config is read. CP3 and CP11 test it.
- Security: the code that reads the store key and closes the store does not change. With the option the store stays open for one more read
  for each account.
- An exit code of 2 that appears only with the option can surprise. The SPEC decides it (§ Exit codes), and the line then says `error`.
- `pnpm check:fast`, and so the Stop hook, fails until step 4 is done. Do steps 1 to 4 in one session.

## Open questions
None

## Check commands
- The command that each step names, after that step; `pnpm check:fast` after step 4.
- Before `/end-session`, every part of `pnpm check`. Start these three at the same time, each as a command of its own; the limits on
  workers keep the two test runs from overloading the machine. Together the two test runs are the whole of `pnpm test`:
  - `pnpm exec vitest run src/check-command src/push-command --maxWorkers=4`
  - `pnpm exec vitest run --exclude "src/check-command/**" --exclude "src/push-command/**" --maxWorkers=4`
  - `pnpm typecheck`
- Then, also at the same time: `pnpm lint`, `pnpm format:check`, `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`,
  `pnpm secrets:scan`, `pnpm public:check`.
- For one module use `pnpm exec vitest run <path>`: `pnpm test -- <path>` ran all test files here [V] (local run, 2026-12-27).
- If a test of time or signals fails while other commands run, run its file once more alone and report both results.
