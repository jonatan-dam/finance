# Plan: T186 Import command: import the banks on the SB1 route

Source: `src/import-command/SPEC.md` § Banks on the SB1 route (IB1 to IB12, IX1 to IX15) and its approved tests, which are frozen. The code goes into `src/import-command` only. The route, the run, the adapter and the consent
command do not change, and what the command does for an aggregator bank stays as it is. The SPECs and `src/import-command/CLAUDE.md` were brought up to date in the spec phase.

## Steps (at most 7)
1. The new field: `src/import-command/types.ts`, `src/import-command/main.ts`. Done when `pnpm typecheck` is clean, and `entry.stand-in.test.ts` and the test on the fields in `import-command.exports.test.ts` pass.
   - `randomBytes` becomes required, with the one-line comment of the SPEC; the text about the stub goes.
   - `main.ts` imports `randomBytes` from `node:crypto` and passes `(count) => randomBytes(count)`, as `src/consent-command/main.ts` does. Nothing else in it changes.
2. The lines and the exit code: `src/import-command/output.ts`. Done when `output.sb1.test.ts` and `output.test.ts` pass.
   - `transactionsText` adds ` incomplete` and the reasons, in the order of the outcome, only when the list is there and not empty. `needsAttention` is true for such a list in `retried` or `imported`.
   - `callLine` also takes `Sb1LogEntry`, and `setupLine` also the kinds of `Sb1SetupError`.
   - New, word for word from the two tables of § Lines and exit codes of the SB1 route: the overlap, `adapters.sb1 is not set`, `bank_key is not set`, a fact of a bank (built on `factLine`), and the two forms about a new login. Each
     takes ids, a number or a kind, never an error or a value of a fact.
   - `withoutRouteLine` loses its reason, because only `bank-problem` is left; give it a name that fits § Accounts that are not in the run. Change its use in `command.ts` in step 4, and keep `no-route` compiling until then.
   - The comment on `accountLine` becomes that of the SPEC.
3. The start: `src/import-command/start.ts`. Done when `pnpm typecheck` is clean, and `run.refusals.test.ts` and `run.input.test.ts` fail in no test that passed before.
   - `readFacts` calls `aggregatorOptions` only when an aggregator bank has an account; else `options` is null. The order stays: the file, those options, the two run facts. The guard that throws without
     `adapters.enable_banking` stays, inside that branch.
   - `Ready` also gets the `FactIndex`, for the facts that are used in step 7 of a command, and `readClient`, made like `readSigner` with `createClient` of `src/adapters/sb1`. One generic reader serves both, as in
     `src/consent-command/start-steps.ts`. Both read the secret again at every call and give only the kind of an error.
4. All banks in the run, and the problems of an SB1 bank: `src/import-command/bank-setup.ts` (new), `src/import-command/sb1-bank.ts` (new), `src/import-command/banks.ts`, `src/import-command/command.ts`. Done when `no-route` is gone
   from the source, N7 in `run.examples.test.ts` passes, and in `run.sb1.problems.test.ts` the tests of IB4 and those of IB6 without an imported SB1 bank pass.
   - `bank-setup.ts` holds the types that both kinds of bank share (`BankSetup`, a bank with its accounts, a prepared bank), so that `banks.ts` and `sb1-bank.ts` do not import each other. `BankSetup.io` also gets
     `randomBytes`, and `http` stays the wrapped one of `command.ts`, which sets `begun`.
   - `banks.ts`: the banks that have an account, both adapters, in config order. An aggregator bank takes the steps it has now. `options` is null only when there is no such bank; a guard throws otherwise.
   - `sb1-bank.ts`, step 1 of § One SB1 bank: work out the login options first, without a line (`adapters.sb1`, then `sb1LoginOptions`), because `checkBank` needs `refreshTokenDays`. Without options pass 1, a named constant with
     the reason of the SPEC. Then `checkBank`, then `createSb1Route` with `consentId` null, no links, and an `access` and a reader that only reject. An error of either gives its one line, and the bank is left out.
   - Step 2: the problem found above, else `sb1ReaderOptions`. One line, and steps 3 and 4 are not done.
   - Steps 3 and 4: `readClient`, then `readSb1Consent` in every case. Each problem has its line.
   - After a problem of step 2, 3 or 4 the bank goes to the run with the route of step 1 as it is, `consent` null and no account linked. That route cannot send anything and can still import a leftover.
   - `pendingComplete`: the fact is found with `allFacts` (not `getFact`, which throws), has the unit `text`, and its `asText` value starts with `yes, all`. Check the unit apart, because `asText` also takes `account_number`.
   - `command.ts`: "nothing to import" is only `accounts.length === 0`; the branch with `no-route` goes. The accounts that are not in the run are those without an outcome, in config order.
5. The real route: `src/import-command/sb1-bank.ts`. Done when `run.sb1.import.test.ts`, `run.sb1.secrets.test.ts` and `entry.sb1.test.ts` pass, and the test on the six names in `import-command.exports.test.ts`.
   - Without a problem, a second `createSb1Route` with the consent id and the links of step 4, a reader of `createSb1Reader`, and an `access` that calls `refreshSb1Access` for this bank with a login of `createSb1Login`. `ImportBank`
     has the consent of the same read, and `linked` follows from its links.
   - `now`, `sleep` and `randomBytes` go in as functions that call `io`, and `log` writes `callLine`. Each bank has its own client, login, reader and route.
   - The access token is touched by the route only. `access` passes the result on and notes only that it was `ok`, for step 6.
6. The line about a new login: `src/import-command/sb1-bank.ts`, `src/import-command/bank-setup.ts`, `src/import-command/banks.ts`, `src/import-command/command.ts`. Done when `pnpm test src/import-command` passes completely.
   - A prepared SB1 bank gets a function from the outcomes of its accounts to a line or null; an aggregator bank has none. In order: `access-stored-invalid` for a part, or `no-consent` after `stored-invalid` in step 4, gives the form with
     `revoke --forget`; else `consent-expired` for a part, `no-consent` without a problem of the bank, or `skipped, consent-expired` while this command got no access token for the bank, gives the form with `give`; else null.
   - `command.ts` writes them in config order after `stopped by a signal` and before the lines of the accounts that are not in the run. A refusal or an exception never gets there.
7. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff` since the last commit "T186: hand-off tests" shows no test, helper, fixture or SPEC, and in `src` only the files below.

## Files to touch
- `src/import-command/types.ts`: `randomBytes` is required.
- `src/import-command/main.ts`: passes `randomBytes`.
- `src/import-command/output.ts`: the new lines, incomplete answers in the line and in the exit code.
- `src/import-command/start.ts`: the facts of the aggregator only when needed; the facts and the client reader for step 7.
- `src/import-command/bank-setup.ts`: new; the shared types.
- `src/import-command/sb1-bank.ts`: new; § One SB1 bank and the choice of the line about a new login.
- `src/import-command/banks.ts`: the banks of both adapters.
- `src/import-command/command.ts`: no `no-route`; the lines about a new login.
- `docs/tasks/T186-import-command-sb1-banks.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] IB1 Wiring: met by steps 1 and 5, checked by `import-command.exports.test.ts` and `pnpm typecheck`.
- [ ] IB2 What is read: met by steps 3 to 5, checked by `run.sb1.import.test.ts` and `run.refusals.test.ts`.
- [ ] IB3 Import: met by step 5, checked by `run.sb1.import.test.ts`, `run.sb1.examples.test.ts` and `run.sb1.two-banks.test.ts`.
- [ ] IB4 Problems of step 2: met by step 4, checked by `run.sb1.problems.test.ts`, `run.sb1.examples.test.ts` and `run.sb1.two-banks.test.ts`.
- [ ] IB5 Problems of steps 3 and 4: met by steps 4 and 6, checked by `run.sb1.problems.test.ts` and `run.sb1.two-banks.test.ts`.
- [ ] IB6 Left out: met by steps 4 and 5, checked by `run.sb1.problems.test.ts` and `run.sb1.examples.test.ts`.
- [ ] IB7 Leftover: met by steps 4 to 6, checked by `run.sb1.problems.test.ts` and `run.sb1.examples.test.ts`.
- [ ] IB8 Incomplete: met by steps 2, 4 (`pendingComplete`) and 5, checked by `output.sb1.test.ts`, `run.sb1.import.test.ts` and `run.sb1.examples.test.ts`.
- [ ] IB9 Codes and new login: met by steps 2 and 6, checked by `output.sb1.test.ts`, `run.sb1.codes.test.ts`, `run.sb1.examples.test.ts` and `run.sb1.two-banks.test.ts`.
- [ ] IB10 Stop and exceptions: met by steps 5 and 6, checked by `run.sb1.codes.test.ts`, `run.sb1.examples.test.ts` and `run.failures.test.ts`.
- [ ] IB11 Secrecy: met by steps 2, 4 and 5, checked by `run.sb1.secrets.test.ts`, and by the forms that the test helper checks after every command.
- [ ] IB12 Entry file, examples and invariants: met by steps 1, 5 and 6, checked by `entry.stand-in.test.ts`, `entry.sb1.test.ts`, `run.sb1.examples.test.ts`, `run.sb1.properties.test.ts` and `pnpm fixtures:check`.

## Risks
- Security: a request or a refresh for a bank with a problem could cost its refresh token. Such a bank keeps the route of step 1, whose `access` and reader only reject, and no login or reader is made for it.
- Security: a client secret, token or key in a line. Lines are built in `output.ts` only, from ids, numbers and kinds; no `catch` in the new code looks at what was thrown.
- Security: two banks that share a client or a route. Each is made anew per bank; `run.sb1.two-banks.test.ts` checks it.
- The test on the six names of `src/consent-command` counts types too. So no type of that module may be imported (`Sb1Consent`, `Sb1AccessDeps`): infer it from a function, or write the shape. [V] (`namesFrom` in
  `import-command.exports.test.ts`, read on 2026-12-30)
- The 1 for `refreshTokenDays` looks like a default for a fact. It never is one: the bank then has a problem of step 2, and nothing in an import reads `consent_days`. [V] (§ One SB1 bank, read on 2026-12-30)
- The code 1 promises that no row changed. A refresh saves a claim before its request, but only inside the run, after which nothing refuses; the preparation of the banks writes nothing. [V] (`runImport` and
  `refreshSb1Access`, read on 2026-12-30)
- Before this change 133 of the 405 tests in `src/import-command` fail, on the stubs, and `pnpm typecheck` is clean. [V] (run on 2026-12-30)
- In the AI sandbox B11 and B14 in `src/actual-sync` fail for reasons of the sandbox, and PE5 of the push command can fail by chance under load. [L] (`docs/STATUS.md`) Only those may fail; run PE5 again alone.
- `pnpm format:check` can stop on placeholder files of the sandbox. [L] (noted in the plan of T184) Run Biome on `src`, `docs` and `tests` then, and the other parts of `pnpm check` one by one, because it stops at its first failure.

## Open questions
- The stored document of an SB1 bank is not valid (step 4), but none of its accounts gets `bank-problem` in its line, for example because a stop signal came first and all of them are `stopped`. Is the line with `revoke --forget` written?
  Recommended, and built that way: no. The table "Codes of the route" ties it to the line of an account, the problem itself has its own line on stderr already, and the next command writes both. [U]
  - No test covers this, and either answer keeps every criterion and invariant.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
- pnpm test src/import-command/run.sb1 and the files named in a step while building; pnpm test src/import-command for the module (about 30 s). Without `--`, which ran the whole suite in T182.
- The parts of `pnpm check` that only read (typecheck, lint, format, fixtures, secrets, public) can run at the same time in one call. Run the test suites after them and not beside them: some tests depend on time.
