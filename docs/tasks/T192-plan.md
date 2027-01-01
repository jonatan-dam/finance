# Plan: T192 Alert command: find, send and remember the alerts

Source: `src/alert-command/SPEC.md` § Alert command, AC1 to AC12, § Invariants and X1 to X16. Approved tests, frozen: the seven test files
in `src/alert-command`, `src/secret-refs/secret-refs.boundaries.test.ts`, `tests/helpers/alert-command.ts` and
`fixtures/alert-command/examples.json`.

State at plan time [V] (local run, 2027-01-01): `pnpm typecheck` passes. `pnpm exec vitest run src/alert-command src/secret-refs` gives 205
failures, all because the function does not exist yet, the test of SR1 included. `src/alert-command/types.ts` is complete.

The model is `src/check-command` (`start.ts`, `command.ts`, `limits.ts`, `output.ts`). Nothing is imported from it.

## Steps (at most 7)
1. Lines and constants: new files `src/alert-command/output.ts` and `src/alert-command/limits.ts`. Done when `pnpm typecheck` passes.
   - `output.ts` holds every fixed text of § Output and § Messages, the prefix `finance alert: ` and `safeWriter(write, prefix)`, which
     ignores an exception from the injected function. No other file builds a line.
   - Functions for lines take only a configured id and a code from a closed union (`"storage" | "stored-invalid"`,
     `MailFailure | "unexpected"`, `"storage" | "revision-conflict"`), never an error, a key or `io`. `storeLine` takes the kind.
   - `limits.ts`: `STORE_BUSY_TIMEOUT_MS` 1_000, `MAX_SCENARIO_BYTES` 262_144 and `STORE_KEY_BYTES` 32, as in the other commands, with a
     comment that they are technical constants.
   - The test of AC1 searches the code without comments, texts included, for words such as `process`, `global` and `crypto`.
2. Start: new file `src/alert-command/start.ts`, steps 1 to 5 of § Order of a command. Done when `pnpm typecheck` passes and
   `pnpm exec vitest run src/secret-refs` is green.
   - A failure is a list of lines without the prefix (`MoneyResult<T, readonly string[]>`, a type import from `src/core`, which AC1 wants
     as types only). The caller writes them.
   - First part: `io.args` must be empty, then `configPathFromEnv(io.env)` and `loadConfig`, then `alerts.mail_server` must be there. It
     gives `config` and `server`. `io.env` is not read before the arguments are right. Split `formatConfigIssues` at line breaks.
   - Second part: `openSecrets`, then path, key, mail password (`text`), then `openStore`. It gives the store and the password.
   - Once the key has been read, everything after it stands in a `try` whose `finally` does `key.value.fill(0)`, so that a refused
     password and an `openStore` that rejects are covered too. `openStore` is awaited inside that `try`. Nothing that can fail comes
     between the opened store and the return.
   - This is the only file that imports `src/secret-refs`.
3. Reading: new file `src/alert-command/read.ts`, steps 7 to 10. Done when `pnpm typecheck` passes.
   - One internal function takes `config`, `store` (`consents` and `imports`), `io` and the writer `err`. It returns the consents, the
     accounts for `importAlerts`, the balance checks, the gap (or null when `data/` was not loaded) and whether a part could not be read.
   - Strictly one call after the other, in config order, with `await` in a loop and no `Promise.all`. Each line goes to `err` at once.
   - Consents: `readBankConsent(consents, bank.id, [])` in its own `try`; a call that rejects gives `storage`. Keep a map from bank id to
     the consent, null, or `"unreadable"`. `consentAlerts` gets the readable ones only, null included; `consentEnd` of an account is
     looked up by `account.bank`.
   - Imports: `storedImportProgress` in its own `try`. `stored-invalid` becomes the progress `{ kind: "stored-invalid" }`, without a line
     and without code 2. Any other error and a rejection give the line, and the account is left out.
   - Balances: `checkBalances(imports, config)` once; its errors are alerts, not lines.
   - Tax card: `loadData(io.dataDir)` without a `try`, because a `dataDir` that throws must give `unexpected error` (AC11). A result that
     is not `ok` gives the fixed line; its issues are never read, they hold paths. Otherwise `taxCardGap(data.value, config.tax)`.
4. The run: new file `src/alert-command/run.ts` with `AlertRun` and `runAlerts` as in the SPEC, steps 6 and 11 to 14. Done when
   `pnpm exec vitest run src/alert-command/run.properties.test.ts` is green.
   - It makes its own two safe writers from `io.out` and `io.err`, since the tests call it directly.
   - Step 6 first: `sentAlerts.get()` in its own `try`; an error or a rejection gives the line and 2, and nothing else is read.
   - Clock: `io.now()` once. A guard around `now()` and `consentAlerts`, and one around `importAlerts`, give the message of the clock and
     1. `balanceAlerts` and `taxCardAlerts` stand outside it, so their exceptions stay `unexpected error`. Call the rules in the order of
     the SPEC; without the gap, `taxCardAlerts` is left out. `planAlerts` gets the results in that order and the keys of step 6.
   - Send, only when `plan.message` is not null: one `try` around both the making of the arguments and the awaited `send`, so that a call
     that throws and one that rejects both give `unexpected`. Pass `run.server`, `config.alerts.to`, `run.password`, the same `Date`, and
     `connect` and `randomBytes` of `io` inside the `try`.
   - Save: `keysIfSent` only after `sent`, else `keysIfNotSent`. Compare with `list.keys` by length and by element (both are sorted without
     repeats); when they are equal, `save` is not called. Otherwise one `save(list.revision, keys)` in its own `try`; `revision-conflict`
     keeps its name, anything else is `storage`.
   - Then one line on `out`, and 2 when any part could not be read, sent or saved, else 0. Nothing after step 12 can leave by an
     exception, so 1 always means that nothing was sent.
   - Use `import type` for `sendAlertMail`, `Store` and the config types.
5. The command: new file `src/alert-command/command.ts`; `src/alert-command/index.ts` then holds only the two exports, without the stub.
   Done when `pnpm exec vitest run src/alert-command src/secret-refs` is green.
   - `runAlertCommand` is `async`. Everything but the making of the writer stands in one `try`; its `catch` has no variable, writes
     `unexpected error` and gives 1. A refusal writes each of its lines and gives 1.
   - With the store open: `try`, `return await runAlerts({ config, server, password, store, send: sendAlertMail, io })`, `finally` close the
     store in a `try` of its own that ignores an exception. Without the `await` the store would be closed during the run.
   - Pass `io` itself, not a copy: a copy would read `dataDir` too early.
6. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the AI sandbox.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, `CLAUDE.md` or `package.json`.
   - Read `start.ts`, `run.ts` and `command.ts` once more for what no test covers (§ Risks, first point).

## Files to touch
- `src/alert-command/output.ts`: new, every line and the safe writer.
- `src/alert-command/limits.ts`: new, three technical constants.
- `src/alert-command/start.ts`: new, arguments, config, mail server, secrets and store.
- `src/alert-command/read.ts`: new, consents, imports, balances and tax card.
- `src/alert-command/run.ts`: new, `AlertRun` and `runAlerts`.
- `src/alert-command/command.ts`: new, `runAlertCommand`.
- `src/alert-command/index.ts`: exports in place of the stub.
- `docs/tasks/T192-alert-command-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/alert-command/types.ts`, every other module, `package.json`, and every test file.

## Acceptance criteria
- [ ] AC1 Exports, imports, no process, timer, `fetch` or clock, `start.ts` alone reads secrets: met by steps 1 to 5, checked by
      `src/alert-command/alert-command.exports.test.ts` and `src/secret-refs/secret-refs.boundaries.test.ts`; no new dependency: `git diff`
      in step 6.
- [ ] AC2 Refused arguments: met by steps 2 and 5, checked by `src/alert-command/run.refusals.test.ts`.
- [ ] AC3 Every refusal, and the first of two causes: met by steps 2 and 5, checked by `src/alert-command/run.refusals.test.ts`.
- [ ] AC4 All rules in one message, each setting, each bank's own consent: met by steps 3 and 4, checked by
      `src/alert-command/run.alerts.test.ts`.
- [ ] AC5 A consent or an import progress that cannot be read: met by steps 3 and 4, checked by `src/alert-command/run.alerts.test.ts`.
- [ ] AC6 `data/` that cannot be loaded, and an unknown gap: met by steps 3 and 4, checked by `src/alert-command/run.alerts.test.ts`.
- [ ] AC7 The list of sent keys cannot be read: met by step 4, checked by `src/alert-command/run.sending.test.ts`.
- [ ] AC8 The clock: met by step 4, checked by `src/alert-command/run.sending.test.ts`.
- [ ] AC9 Sending: met by steps 4 and 5, checked by `src/alert-command/run.sending.test.ts`.
- [ ] AC10 What is saved: met by step 4, checked by `src/alert-command/run.sending.test.ts`.
- [ ] AC11 Never rejects, only the lines of the SPEC, no marker, outputs that throw, the store closed: met by steps 1, 4 and 5, checked by
      `src/alert-command/run.output.test.ts` and, after every command, by `tests/helpers/alert-command.ts`.
- [ ] AC12 No other row changes, no store file, no bank, X1 to X16: met by steps 2 to 5, checked by `src/alert-command/run.output.test.ts`,
      `src/alert-command/run.examples.test.ts` and `pnpm fixtures:check`.
- [ ] § Invariants: met by steps 3 and 4, checked by `src/alert-command/run.properties.test.ts`.

## Risks
- Security, without a test: the store key overwritten with zeros on every path, and an exception from closing the store that is ignored.
  Both reviews must read them in `start.ts` and `command.ts` (the SPEC leaves the first to the review).
- Privacy: a key, a consent id, an address, an amount or a text from outside in a line. Only `output.ts` builds lines, from fixed texts,
  configured ids and closed codes. The exceptions are `formatConfigIssues` and `formatSecretError`, as § Messages says.
- Alerts lost: saving a new key although nothing was sent, or treating an unreadable list as empty. Step 4 picks `keysIfSent` only after
  `sent` and ends at step 6; AC7, AC10 and the property tests check it.
- The guard for the clock also catches any other refusal by `consentAlerts` and `importAlerts`. Their other inputs are checked before, by
  `loadConfig`, `readBankConsent` and `storedImportProgress`, so only the time should be left to refuse [L]. The text of the exception
  is not looked at, as § Failures says. Exit code 1 would be the same.
- `start.ts` and `limits.ts` repeat parts of the other commands. Accepted, as for the commands before [U]; a shared file would need a module
  of its own.
- The tests need the whole function, so `pnpm check:fast`, and with it the Stop hook, fails until step 5 is done. Do steps 1 to 5 in one
  session.
- ADR 0025 is still proposed. This task starts nothing and contacts no host: no entry file calls the function until T193.

## Open questions
None

## Check commands
- The command that each step names, after that step; `pnpm check:fast` after step 5.
- `pnpm check` before `/end-session`. In the AI sandbox it stops at `pnpm test` because of B11 and B14; then run the other parts one by one
  (`pnpm lint`, `pnpm format:check`, `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`, `pnpm secrets:scan`, `pnpm public:check`) and
  report each result. `pnpm format:check` can stop on a placeholder file of the sandbox; then run
  `pnpm exec biome ci src/alert-command`.
