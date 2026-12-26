# Plan: T080 Import command: run one import over every configured bank

Source: `src/import-command/SPEC.md` § Import command; ADR 0019. The approved tests are frozen: every `*.test.ts` in
`src/import-command/`, `src/secret-refs/secret-refs.boundaries.test.ts`, `tests/helpers/import-command.ts` and
`fixtures/import-command/setup.json`.

State at plan time [V] (local run, 2026-12-26): 162 of 207 tests in `src/import-command` fail and 39 are skipped, because the
function is a stub and `output.ts` does not exist. The SR1 test in `src/secret-refs` fails until `start.ts` exists. Every part that
the command joins is merged and needs no change.

## Steps (at most 7)
1. Lines and constants: new `output.ts`, new `limits.ts`. Done when `output.test.ts` passes.
   - `accountLine(outcome, bankProblem)` and `needsAttention(outcome)` with exactly the signatures of the SPEC: the test loads the
     file at run time, so the type checker does not compare them. `bank-problem` replaces `no-consent` only, no other reason.
   - `needsAttention` is false only for a fetch that is `skipped` with `not-due`, `daily-limit`, `paused` or `busy`, or `attempted`
     with `ok` twice, and only when neither `retried` nor `imported` has a `failed` part. Counts never matter.
   - Every other line of § Output and § Messages is built here too, so no other file writes text. The lines about a problem take
     a kind and never an error object: `client-error` and `unknown-field` hold text that must not be shown.
   - `safeWriter(write, prefix)`: adds the prefix `finance import: ` for `err`, and ignores an exception of `io.out` or `io.err`.
   - `limits.ts`: busy timeout 1000 ms, `maxScenarioBytes` 262144 and the key length of 32 bytes, as in the consent command. They
     are technical constants, not facts.
2. Start of the command: new `start.ts`, new `command.ts`, `index.ts`. Done when the tests "IC3 nothing to import" in
   `run.refusals.test.ts` and the SR1 test of `src/secret-refs` pass.
   - `start.ts` is the only file that imports `src/secret-refs`, types included. A step gives its value or the lines of its message.
   - First part, steps 1 and 2: arguments, `configPathFromEnv`, `loadConfig`, then `ingest.fetch`. `formatConfigIssues` is split
     into one `err` call per line.
   - Step 3 lies between the two parts, in `command.ts`: with no account at a bank on the route, write the lines and end. Nothing
     of the facts, the secrets or the store may be touched before it.
   - Second part, steps 4 to 6: `loadFacts`, `aggregatorOptions`, `enable_banking.background_fetches_per_day`, then
     `enable_banking.rate_limit_pause`, `openSecrets`, store path, store key, `openStore`.
   - The two facts: look the id up in `allFacts` (`getFact` throws), then `asInteger`. Missing or `unknown-value` is `unknown`; any
     other error, another unit than the one of the SPEC, or a value below 1 is `invalid`. `asInteger` also accepts the other
     integer units, so compare `fact.unit` itself.
   - The store key is filled with zeros in a `finally` around `openStore`, and it does not leave that function.
   - The second part returns the store, the adapter options, the two numbers and `readSigner(bank)`, which reads the bank's
     `credentials_ref` as text at every call and gives a `Signer` or the kind of the error.
   - `index.ts` becomes re-exports only: `runImportCommand` from `command.ts` and the type `ImportCommandIo`.
3. One bank and the run: new `banks.ts`, `command.ts`. Done when all tests of `src/import-command` pass, the property tests too.
   - `banks.ts` does § One bank for each bank on the route that has an account, in config order: `checkBank`, `readSigner`,
     `readBankConsent`, `createEnableBankingRoute`. It writes each problem when it is found, and returns the `ImportBank` list, the
     ids of the accounts whose bank had a problem in step 2 or 3, and the ids of the banks that were left out.
   - After wrong credentials the consent is still read, so that both lines come. After either problem: `consent` null, links `[]`
     and every account `linked: false`.
   - A bank with a problem may have no signer, so it gets an adapter object whose `fetchAccounts` always rejects. No request can
     then leave for it, even if a later change broke the rule about the consent.
   - The adapter's `log` writes the `call` line; `http`, `now` and `sleep` come from `io`, called as `io.http(req)` and so on.
   - `command.ts`, steps 8 to 10: read `stopped()` exactly once, then `runImport` once with a `report` that writes the account's
     line at once. Tests count the calls of `stopped`, and nothing before `runImport` reads `now()`.
   - An error value of `runImport` is a refusal (1). Else, when an outcome is `stopped`, write `stopped by a signal`, once and
     before the lines of the accounts without a route. Those follow the order of `accounts` in the config, not of the banks.
   - Exit code 2 when an outcome needs attention or an account has no route; else 0. Take it from the returned outcomes.
4. Exceptions and closing: `command.ts`. Done when `run.failures.test.ts` passes, and the three points under "Not tested" in Risks have
   been read through in the code.
   - One `begun` flag, set just before a request is given to `io.http` and just before an account's line is written.
   - One outer `catch` that reads nothing of the exception: `unexpected error`, then 2 when `begun`, else 1.
   - The store is closed in a `finally` that covers everything after `openStore`, and an exception from `close()` is ignored.
   - `adapters.enable_banking` is optional in the type, although `loadConfig` requires it with a bank on the route [V] (read from
     `src/config/rules.ts`). When it is missing after step 3, throw: it must never look like "nothing to import".
5. Full check: the files above. Done when `pnpm check` passes, except the sandbox-only failures in Risks.
   - Format only the changed files: `pnpm exec biome format --write <files>`.
   - `git diff --name-only` for the session shows no test, helper, fixture, SPEC, `data/`, `package.json` or other module.

## Files to touch
- `src/import-command/output.ts` (new): every line, `accountLine`, `needsAttention`, the safe writer
- `src/import-command/limits.ts` (new): three technical constants
- `src/import-command/start.ts` (new): steps 1, 2 and 4 to 6 of § Order of a command, and all reading of secrets
- `src/import-command/banks.ts` (new): § One bank
- `src/import-command/command.ts` (new): `runImportCommand`, the order of the steps, exit code, exceptions, closing
- `src/import-command/index.ts`: the stub becomes re-exports

`types.ts` stays as it is.

## Acceptance criteria
- [ ] IC1 Exports, imports, no new dependency: met by steps 2 and 3, checked by `import-command.exports.test.ts` and
      `src/secret-refs/secret-refs.boundaries.test.ts`; `git diff` shows `package.json` unchanged (step 5)
- [ ] IC2 Refusals and their order: met by steps 2 and 3, checked by `run.refusals.test.ts`
- [ ] IC3 Nothing to import: met by step 2, checked by `run.refusals.test.ts`
- [ ] IC4 Input of the run: met by steps 2 and 3, checked by `run.input.test.ts`
- [ ] IC5 The requests: met by step 3, checked by `run.input.test.ts`
- [ ] IC6 What is stored, a renewed consent: met by step 3, checked by `run.banks.test.ts`
- [ ] IC7 A problem of one bank: met by step 3, checked by `run.banks.test.ts`
- [ ] IC8 A leftover response: met by step 3, checked by `run.banks.test.ts`
- [ ] IC9 Forms and order of the lines, no marker: met by steps 1 and 3, checked by `run.output.test.ts`
- [ ] IC10 Exit codes: met by steps 1 and 3, checked by `output.test.ts` and `run.output.test.ts`
- [ ] IC11 Stop signals, exceptions, closing: met by steps 3 and 4, checked by `run.failures.test.ts`; N9 by `run.examples.test.ts`
- [ ] IC12 N1 to N12: met by step 3, checked by `run.examples.test.ts`; the marker of fixtures: `pnpm fixtures:check`
- [ ] SPEC § Invariants: met by steps 3 and 4, checked by `run.properties.test.ts`

## Risks
- Not tested, because `ImportCommandIo` cannot bring it about: the store key filled with zeros, an exception from closing the store,
  and `unexpected error` with exit code 2. Step 4 reads them through, and both reviews must look at them. [V] (task file)
- A secret or text of a bank on a line: only `output.ts` builds lines, from ids of the config, counts, kinds and codes. The one
  exception is the text of `formatConfigIssues` and `formatSecretError`, which the SPEC allows.
- The SPEC says that each route gets the adapter of `createEnableBankingAdapter`, but a bank with wrong credentials has no signer to
  make it with. The rejecting adapter of step 3 fills this gap, and no line, request or exit code depends on it. [V] (read from
  `src/ingest`: without a consent `fetchAccount` is not called)
- An exception of one bank would end the whole command. `readBankConsent` rejects only for a bank id of the wrong form, and the
  config and the store use the same pattern; `createEnableBankingRoute` throws only for repeated links, which the check on read
  refuses. [V] (read from the code)
- The start repeats parts of `src/consent-command/start-steps.ts`. That is intended: sharing them is out of scope in the SPEC, and the
  index of that module exports only the two functions that are used here.
- The lint rule on imports refuses `../adapters/enable-banking/index.js`. Turn it off on that line only, with the reason that
  `types.ts` gives. [V]
- B11 and B14 (9 tests in `src/actual-sync`) fail inside the AI sandbox only [V] (`docs/STATUS.md`). Any other failure counts.

## Open questions
None

## Check commands
- During a step: `pnpm test src/import-command/<file>`; the module: `pnpm test src/import-command src/secret-refs`. Without `--`: with
  it the whole suite ran at plan time (about 20 s)
- pnpm check:fast after each step; pnpm check before /end-session. After steps 1 and 2 the tests of the later steps still fail
