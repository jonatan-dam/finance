---
id: T080
title: "Import command: run one import over every configured bank"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#import-command
allow_deps: false
depends_on: [T079]
paths: []
created: 2026-12-26
source: roadmap G2
---
## Goal
Build the function behind the import command, as `src/import-command/SPEC.md` § Import command (T079) describes it. It loads the
config, facts and secrets, opens the store, reads each bank's consent and links with `readBankConsent`, builds one route per bank
with `createEnableBankingRoute`, and calls `runImport` once (`src/ingest/SPEC.md` § Schedule). It prints the outcome for each
account, without amounts or tokens, and gives an exit code. Everything from the process is injected (arguments, environment,
clock, HTTP client, output, stop signal), so the tests use a fake HTTP client, a real store in a temporary directory and
synthetic data.

Not in this task:
- The entry file, the script in `package.json` and how a scheduler starts the command (T081). Until then nothing starts it.
- A change to the behaviour of `src/ingest`, `src/consent-command`, `src/store` or the adapter.
- A route for the SB1 adapter.
- The push command, the balance check and alerts.

## Acceptance criteria (copied from the approved SPEC section)
From `src/import-command/SPEC.md` § Acceptance criteria, "Import command (T080)". Section names are those of that SPEC.

- [ ] IC1 `src/import-command/index.ts` exports exactly `runImportCommand` and the type `ImportCommandIo`. The module imports
      only what §Imports and disk allows, `start.ts` is its only file that imports `src/secret-refs`, and `package.json` has
      no new dependency. The test-writer adds `src/import-command/start.ts` to the list of importers in the approved test of
      SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`), its title included.
- [ ] IC2 Each of these gives 1 with its message of §Messages, nothing on `out`, no request and no changed row of the import
      data or `bank_consents`: an argument; an unset `FINANCE_CONFIG`; a config that is not valid; a config without
      `ingest.fetch`; a facts file that is missing; each of the eight facts of step 4 with the value "unknown", left out of
      the file, and with a value or unit of the wrong form in a file that `loadFacts` accepts; each of the two facts of
      §Input of the run with the value 0; an unset
      `FINANCE_SECRETS_DIR`; a missing store path and store key; a wrong store key; a `sync.max_fetches_per_day` above the
      fact; and more `sync.times` than the daily limit. With two causes, the first one in the order of §Order of a command is
      reported.
- [ ] IC3 With accounts only at a bank on another route, the command prints `skipped, no-route` for each and gives 2. Without
      any account it prints `no account is configured` and gives 0. Both hold with `FINANCE_SECRETS_DIR` unset, without
      `adapters.enable_banking` and with a `factsPath` that does not exist; no store file is made and no request is sent.
- [ ] IC4 The run uses the values of §Input of the run. The first request of an account without data has `date_from` =
      today − `first_fetch_days` and `date_to` = today in `sync.timezone`, and a later one starts `overlap_days` before the
      end of the last imported window. An account is due at a time of `sync.times` and not one minute before. With four
      `sync.times`, `sync.max_fetches_per_day` 4 and the fact at 4 the command runs; without `sync.max_fetches_per_day` the
      fact is the limit. After a rate limit without a time, the account is `paused` for the minutes of the fact. A raw
      response older than `raw_retention_days` is gone after a command.
- [ ] IC5 Every request is a `GET` under the base URL of the facts, for the `uid` of a linked account. With two banks that have
      different credentials, each request's token has the `kid` of its own bank. Two banks with the same `credentials_ref` are
      both imported. Retries, pages and time limits are those of `adapters.enable_banking`: with `max_retries` 1, a 503 is
      followed by `sleep(retry_backoff_ms)` and one more request.
- [ ] IC6 After N1, `storedRecords` has the records of the answers, and each balance is saved for the day. A second command at
      once sends no request and changes no record. The rows of `bank_consents` are unchanged by every command. A renewed
      consent (a new id and new uids for the same accounts) is used by the next command.
- [ ] IC7 For each of these, the bank's line of §Output is written, its accounts get `skipped, bank-problem`, no request is
      sent for it, another bank on the route is imported as usual, and the result is 2: a `dedup_fields` entry that
      `checkBank` refuses; a missing credentials file; credentials without a key; a stored consent that is not valid
      (`stored-invalid`); a stored consent that the store cannot open, because its row was changed (`storage`). With both wrong
      credentials and an invalid stored consent, both lines are written, the credentials first. When two banks name the same
      missing credentials file, each has its line, and the accounts of both get `bank-problem`.
- [ ] IC8 A response left over from an earlier run is imported, and shows as `leftover`, when the bank has a problem with its
      credentials or its stored consent. With a problem of `checkBank` it stays in the store unchanged, and the first command
      after the repair of the config imports it.
- [ ] IC9 Every line of `out` and `err` has a form of §Output or §Messages. The accounts of the run come first, in the order of
      banks and accounts in the config, each line written before the first request of the next account; then come the accounts
      without a route. When the command is neither refused nor ended by an exception, each configured account has exactly one
      line. With markers in amounts, descriptions, the `uid`s, the consent id, the session id, the credentials, the error
      texts of the answers, the arguments, the institution and every path but that of the config file, no line holds a marker.
- [ ] IC10 The exit code follows §Exit codes: 0 for each of `not-due`, `daily-limit`, `paused`, `busy` and a complete import,
      alone and together, also with events and with items left out; 2 for each other reason, for `error`, for one failed part
      of a fetch, for a failed import and for a failed leftover with `not-due`, each beside an account that was imported.
      `accountLine` and `needsAttention` are tested for every `SkipReason`, every kind of `FetchOutcome`, and every kind of
      both parts of `retried` and `imported`. A command is run for those that a fake clock, `http` or stored data can give.
- [ ] IC11 A stop signal that has come before step 8 gives 1 and no request. One during a request gives N9, and one during the
      last account changes neither the lines nor the code. The command resolves with 0, 1 or 2, and the store is closed (the
      process has no open file at the store's path), also when `out` and `err` throw on every line, when `http` rejects, when
      `now` or `stopped` throws at its first call (1, `unexpected error`), and after every refusal from step 7 on.
- [ ] IC12 The examples N1 to N12 pass as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

The property tests of SPEC § Invariants belong to this task too.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; `docs/tasks/T080-plan.md` is ready for the plan gate
- **Done in the plan phase:** the plan, with 5 steps and no open question. Commit: `T080: hand-off plan`. The lines below about the
  tests come from the tests phase.
- **Repaired after the proof of the runner failed (round 2):** the test of PE5 in the push command that sends the signals
  again and again failed by chance under load. It has nothing to do with the import command, and the push command is right.
  Under load on a few cores 13 of 60 runs failed: 12 because the clean-up was done before a second round of signals, 1
  because a signal came after the clean-up, which § Entry file, step 3 of that SPEC accepts. In
  `src/push-command/push-command.entry-signals.test.ts` the command now stands still (SIGSTOP) while the test looks for the
  budget copy and sends, and an attempt with only one round is checked in full but does not count, so the test tries again.
  E7 has the same repair. What the tests expect is unchanged. After it 56 of 56 runs passed under the same load.
- **Repaired after the tests gate said no (round 1):** IC10 had no whole command with a failed leftover and `not-due` beside
  an account that was imported. `run.output.test.ts` now has it: "2: a failed leftover with not-due, beside a complete
  import". Only the leftover gives the 2 there.
- **Done:** interface stubs (`index.ts`, `types.ts`), one synthetic fixture, one helper file and the tests below. Commit:
  `T080: hand-off tests`.
  - `src/import-command/import-command.exports.test.ts`: IC1 (exports, types, imports).
  - `src/secret-refs/secret-refs.boundaries.test.ts`: IC1 (`start.ts` added to the importers of SR1, and to the title).
  - `src/import-command/run.examples.test.ts`: IC12 (N1 to N12), and N9 for IC11.
  - `src/import-command/run.refusals.test.ts`: IC2 (each refusal, pairs of causes, each of the eight facts) and IC3.
  - `src/import-command/run.input.test.ts`: IC4 and IC5.
  - `src/import-command/run.banks.test.ts`: IC6, IC7 and IC8.
  - `src/import-command/run.output.test.ts`: IC9 (order, markers) and IC10 (whole commands).
  - `src/import-command/output.test.ts`: IC10 (`accountLine` and `needsAttention` for every kind).
  - `src/import-command/run.failures.test.ts`: IC11.
  - `src/import-command/run.properties.test.ts`: § Invariants.
  - `tests/helpers/import-command.ts`: after every command it checks the code, that the store is closed, the form of every
    line, the markers, one line per account, the unchanged consents, and that code 1 means no request and no changed row.
- **Proof:** over the whole branch (`pnpm test:prove --base <merge base with main>`), 209 tests in 10 files pass with the
  throwaway implementation. Shown to fail: 198 on the stubs, 4 on 19 deliberate faults, 2 by the type check only. Not
  checked (names that existed before): 5. Slow (over 1 s): the two property tests (2.8 s and 2.1 s), each with a time limit
  of its own.
- **Proof of rounds 2 and 3:** the runner compares with the hand-off of round 1, so its proof covers only the two files
  changed since. Run twice with the same result: `Proof: 32 tests in 2 files pass with the throwaway implementation. Shown
  to fail: 25 on the stubs, 3 on 3 deliberate faults, 0 by the type check only. Not checked (names that existed before): 4.`
  Slow (over 1 s): PE6 (1.3 s, not changed, with a time limit of its own). The list of faults holds only those that these
  two files must notice: a failed leftover ignored, a second stop signal not caught, SIGHUP not caught. The other 18 faults
  were part of the proof over the whole branch, which was not repeated: none of its other files changed.
- **Next step:** the plan gate, then the implement phase, from step 1 of the plan.
- **Failing checks:** with the stubs, 162 tests of `src/import-command` and the importer test of SR1 fail, as they must until the
  function is built. B11 and B14 fail inside the AI sandbox only. In the plan phase the type check passed, and so did lint for
  `src/import-command` and `tests/helpers`. The other parts of `pnpm check` last passed in the tests phase; since then only
  documents have changed.
- **Not tested, because `ImportCommandIo` cannot bring it about:** the store key overwritten with zeros, an exception from
  closing the store, `unexpected error` with exit code 2, and a whole command with `busy` (`output.test.ts` covers its line
  and code). The review of the code must look at the first three.
- **Files changed:** in the plan phase `docs/tasks/T080-plan.md`, `docs/STATUS.md` and this file. In the tests phase
  `src/push-command/push-command.entry-signals.test.ts`, the files above, `src/import-command/index.ts`, `src/import-command/types.ts`,
  `fixtures/import-command/setup.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase only takes over the criteria that the SPEC of T079 gives to this task. It changes the SPEC only where a gap
  shows. [U]
- The risk is security: the store key, the signing key and the consent links pass through this function. [U]
- No new dependency; every part that the command joins is merged (T066, T068, T069, T072, T073). [V] (read from the code)
- The boundary test of `src/secret-refs` (SR1) lists its importers by file name. The test-writer updates it for the one file of
  this module, as the SPEC amendment of T079 says; the implementer changes no test. [L]

Decided in the spec phase, without an interview:
- The rules and examples of the SPEC were compared with the merged code of the parts that the command joins. Three gaps were
  found and filled; no criterion was removed or loosened, and there are still 12, so the task is not split. [V] (read from the
  code)
- Gap 1: "each secret is read once per command" did not fit two banks with the same `credentials_ref`, which is a normal config
  when both use one app at the aggregator. Now the credentials are read once per bank, and a problem gives each bank its own
  line. No secret is kept for a later bank. IC5 and IC7 test it. [U]
- Gap 2: IC7 tested only the kind `stored-invalid` of a stored consent that cannot be read. It now also has `storage`: a row
  that was changed, so that the store cannot open it. [U]
- Gap 3: a fact with the value "unknown" is `unknown` whatever its unit, as `aggregatorOptions` and `asInteger` do it. [V] (read
  from the code)
- For the plan: the lint rule on imports refuses `../adapters/enable-banking/index.js`, although the module rules allow it.
  `src/ingest` and `src/consent-command` turn it off on that line only, with a reason; this module does the same. [V] (read
  from the code)
- No new fact, config option, dependency or ADR. [V]

Decided in the tests phase:
- `src/import-command/output.ts` has no stub, because this phase may write stubs in `index.ts` and `types.ts` only. Its test
  loads the file when it runs, so the type checker does not compare the two signatures with the SPEC; the plan and the review
  must. [V] (follows from the rules of the phase)
- The half of IC1 about `package.json` has no test of its own: no change in `src/` could make it fail. The dependencies are
  pinned by B15, as for the consent command (CC1). [L]
- The approved test of PE5 and E7 belongs to another task, but it is repaired here: its chance failure stopped the proof of
  this task, and the push command and its SPEC need no change. The tests gate looks at the change. [U]

Decided in the plan phase:
- A bank with a problem in its credentials or its stored consent gets an adapter that always rejects. The SPEC names the real
  adapter for every route, but without credentials there is no signer to make it with. No line, request or exit code depends
  on it. [U]
- The start repeats parts of the start of the consent command, because the SPEC leaves one shared file out of scope. [V]
- The busy timeout and the largest scenario document have the same values as in the consent command. [U]
