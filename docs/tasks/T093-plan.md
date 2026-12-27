# Plan: T093 Check command: run the balance check and print the result

Source: `src/check-command/SPEC.md` § Check command, CK1 to CK12, § Invariants and the examples K1 to K12. Approved tests, frozen:
the six test files in `src/check-command`, `src/secret-refs/secret-refs.boundaries.test.ts`, `tests/helpers/check-command.ts` and
`fixtures/check-command/examples.json`.

State at plan time [V] (local run, 2026-12-27): `pnpm typecheck` passes. Of the tests in `src/check-command` and `src/secret-refs`,
139 fail and the 38 of `output.test.ts` are skipped, because `output.ts` does not exist yet. All of them wait for the function; one
is the test of SR1. `src/check-command/types.ts` is complete.

The model is `src/import-command` (`command.ts`, `start.ts`, `output.ts`, `limits.ts`), with the same split into files. Nothing is
imported from it.

## Steps (at most 7)
1. Lines and exit code of one account: new file `src/check-command/output.ts`. Done when
   `pnpm exec vitest run src/check-command/output.test.ts` passes.
   - `accountLines(check, showAmounts)` and `needsAttention(check)`, with the signatures of the SPEC. Both are pure and use a
     `switch` over `result.kind` without a `default`, so that a new kind fails the type check.
   - One helper makes `from <day> to <day>, difference <amount> kr` for the account and for a gap. The amount is
     `toDecimalString` of `src/core`; no arithmetic on it.
   - The fixed texts of § Output and § Messages, the prefix `finance check: ` and `storeLine(kind)`. It takes the kind, never the
     error. No other file builds a line.
   - `safeWriter(write, prefix)`: a writer that ignores an exception from the injected function.
   - From `src/reconcile` use `import type` only.
2. Start: new files `src/check-command/limits.ts` and `src/check-command/start.ts`. Done when `pnpm typecheck` passes and
   `pnpm exec vitest run src/secret-refs` is green.
   - `limits.ts`: `STORE_BUSY_TIMEOUT_MS` 1000, `MAX_SCENARIO_BYTES` 262144 and `STORE_KEY_BYTES` 32, the values of the other
     commands, with a comment that they are technical constants.
   - A failure is a list of lines without the prefix; the caller writes them.
   - `readStart(io)`, steps 1 to 3 of § Order of a command: the arguments (none, or exactly one that equals `--show-amounts`), then
     the terminal, then `configPathFromEnv` and `loadConfig`. It gives the config and `showAmounts`. The message about arguments
     is fixed and never holds an argument. Read `io.env` only after the first two checks. Split `formatConfigIssues` at line
     breaks.
   - `openConfiguredStore(io, config)`, steps 5 and 6: `openSecrets`, the path, the key, then `openStore`. The key lives in this
     function only, and `key.value.fill(0)` stands in a `finally` around the awaited `openStore`, so that it also runs when
     `openStore` rejects. Nothing that can fail comes between the opened store and the return.
3. The command: new file `src/check-command/command.ts`; `src/check-command/index.ts` then holds only the two exports, without the
   stub and its `eslint-disable` line. Done when `pnpm exec vitest run src/check-command src/secret-refs` is green.
   - `runCheckCommand` is an `async` function. It makes the two writers first; they read `io.out` and `io.err` only when a line is
     written. Everything else is inside one `try`. Its `catch` has no variable, writes `unexpected error` and gives 1.
   - A refusal writes each of its lines with `err` and gives 1.
   - Step 4 of the SPEC lies between the two functions of `start.ts`: with no account, one line and 0, before any secret is read.
   - With the store open: `try`, `await checkBalances(store.imports, config)` once, make all lines and the code, `finally` close
     the store. The close has its own `try` that ignores an exception. The `await` must be inside the `try`, otherwise the store is
     closed during the check.
   - Write the lines only after that, in the order of the results. The code is 2 when `needsAttention` is true for any account,
     else 0.
4. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 of `src/actual-sync` when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/check-command/output.ts`: new, every line and `needsAttention`.
- `src/check-command/limits.ts`: new, three technical constants.
- `src/check-command/start.ts`: new, arguments, terminal, config, secrets and store.
- `src/check-command/command.ts`: new, `runCheckCommand`.
- `src/check-command/index.ts`: exports in place of the stub.
- `docs/tasks/T093-check-command-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/check-command/types.ts`, `SPEC.md` and `CLAUDE.md` of the module (done in earlier phases), `src/reconcile/`,
`src/store/`, `src/config/`, `src/secret-refs/`, `package.json`, and every test file.

## Acceptance criteria
- [ ] CK1 Exports, imports, and `start.ts` alone reads secrets: met by steps 1 to 3, checked by
      `src/check-command/check-command.exports.test.ts` and `src/secret-refs/secret-refs.boundaries.test.ts`; no new dependency:
      `git diff` in step 4 and B15 (`src/actual-sync/create-client.dependency.test.ts`).
- [ ] CK2 Refused arguments: met by steps 2 and 3, checked by `src/check-command/run.refusals.test.ts`.
- [ ] CK3 `--show-amounts` needs a terminal: met by steps 2 and 3, checked by `src/check-command/run.refusals.test.ts`.
- [ ] CK4 Every refusal, and the first of two causes: met by steps 2 and 3, checked by `src/check-command/run.refusals.test.ts`.
- [ ] CK5 No account in the config: met by step 3, checked by `src/check-command/run.refusals.test.ts`.
- [ ] CK6 No row changes, a missing store file, and an open write transaction: met by steps 2 and 3, checked by
      `src/check-command/run.results.test.ts`.
- [ ] CK7 Lines without amounts: met by steps 1 and 3, checked by `src/check-command/output.test.ts` and
      `src/check-command/run.results.test.ts`.
- [ ] CK8 Lines with amounts: met by steps 1 and 3, checked by `src/check-command/output.test.ts` and
      `src/check-command/run.results.test.ts`.
- [ ] CK9 Only the forms of the SPEC, and no marker in a line: met by steps 1 to 3, checked by
      `src/check-command/run.results.test.ts` and, after every command, by `tests/helpers/check-command.ts`.
- [ ] CK10 `needsAttention` and exit code 2: met by steps 1 and 3, checked by `src/check-command/output.test.ts` and
      `src/check-command/run.results.test.ts`.
- [ ] CK11 Never rejects, outputs that throw, and the store closed: met by steps 1 and 3, checked by
      `src/check-command/run.results.test.ts` and `tests/helpers/check-command.ts`.
- [ ] CK12 Examples K1 to K12: met by step 3, checked by `src/check-command/run.examples.test.ts` and `pnpm fixtures:check`.
- [ ] § Invariants: met by steps 1 to 3, checked by `src/check-command/run.properties.test.ts`.

## Risks
- Security, without a test: the key overwritten with zeros, and an exception from closing the store. `io` cannot bring them about
  (task file, Decisions [U]). Both reviews must read them in `start.ts` and `command.ts`.
- Privacy: an amount, a day or a text from outside in a line. Only `output.ts` builds lines, and it gets results, kinds and fixed
  texts, never an error object, an argument or `io`. The exceptions are the texts of `formatConfigIssues` and `formatSecretError`,
  as § Messages says.
- An exception after the first line on `out` would break "code 1 writes nothing on `out`". All lines and the code are ready before
  the first line is written, and the writers ignore exceptions.
- `start.ts` repeats parts of the start of the import command, and `limits.ts` its three constants. Accepted, as the task file
  decided [U]. A shared file would need a module of its own.
- Reading beside an open write transaction rests on how SQLite locks its file [L]. CK6 tests it with both connections in one
  process; two processes are not tried.
- `pnpm check:fast`, and so the Stop hook, fails until step 3 is done, because the approved tests need the whole function. Do steps
  1 to 3 in one session.

## Open questions
None

## Check commands
- The command that each step names, after that step.
- `pnpm check:fast` after step 3.
- `pnpm check` before `/end-session`.
