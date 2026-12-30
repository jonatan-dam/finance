---
id: T186
title: "Import command: import the banks on the SB1 route"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#sb1-banks
allow_deps: false
depends_on: [T178, T180, T182, T184, T185]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Banks on the SB1 route of `src/import-command/SPEC.md`, as T185 approved it (IB1 to IB12, IX1 to IX15). Afterwards `pnpm finance:import` imports the banks with the adapter `sb1` in the same run as the
banks at the aggregator, and no account is `no-route` any more. It uses `createSb1Route` (T184), the reader, the parsers and `checkBank` of `src/adapters/sb1` (T177, T180), and `readSb1Consent`, `refreshSb1Access`,
`sb1LoginOptions` and `sb1ReaderOptions` of the consent command (T155, T178). An answer that is not complete is shown in the line of its account and gives exit code 2.

In scope:
- The steps of § One SB1 bank, the facts and secrets of § Which banks, facts and secrets, and the lines and exit codes of § Lines and exit codes of the SB1 route.
- The field `randomBytes` of `ImportCommandIo`, and its value in `main.ts`.
- Everything in § Approved text and tests that change: the text of the SPECs and of `src/import-command/CLAUDE.md` in the spec phase, the named tests in the tests phase, and no other approved test.
- The `Follow-up task:` lines for this task in `src/import-command/SPEC.md`, `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md`, and the notes in `src/ingest/SPEC.md` that say that the command is not built yet.

Not in this task:
- Any change to the route, the order of a run, the adapter, or the functions of the consent command.
- What the command does for a bank at the aggregator: its lines, exit codes, requests, facts and secrets stay as they are.
- The balance check on this route (T187), the runbook (T188) and credit cards.
- A new config option, argument, fact, dependency or schedule.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] IB1 **Wiring.** `ImportCommandIo` has exactly the fields of § Import command and `randomBytes`. `index.ts` exports no new name. The module and `main.ts` import only what the lists allow with the
      additions of § Imports for the SB1 route, and exactly the six names of `src/consent-command`.
- [ ] IB2 **What is read.** Each row of the table "Accounts at" holds. With SB1 banks only, the import works without `adapters.enable_banking` and without the six facts of `aggregatorOptions`, and each
      of the two run facts, when unknown, still gives 1 and its message. With aggregator accounts only, and an SB1 bank without an account whose facts, `adapters.sb1` and secret are missing, the
      result is that of N1. Without any account the result is that of IC3.
- [ ] IB3 **Import.** IX1, IX2 and IX5 give the named lines, requests and stored records. The refresh has the client id and secret of the bank's own secret and its stored refresh token, and each `GET` has
      the access token of that refresh. All accounts of a bank share one refresh while its token is valid. After the command the stored access has the refresh token of the answer and no
      claim, and the next refresh sends that one. With `adapters.sb1.max_retries` 1, a 503 for a `GET` is followed by `sleep(retry_backoff_ms)` and one more request; one for the `POST` is not.
- [ ] IB4 **Problems of step 2.** Without `adapters.sb1`; with each needed fact of the login and of the reader unknown, missing, and of a wrong form; and without the `bank_key` that the facts ask for:
      the bank has exactly the line of the table, its accounts get `skipped, bank-problem`, nothing is sent for it, its row of `bank_consents` does not change, an aggregator bank and an SB1
      bank without the problem are imported as usual, and the code is 2. A missing secret and an invalid stored document give no line then. With two causes only the first is told. IX3 and IX4
      give the named lines.
- [ ] IB5 **Problems of steps 3 and 4.** The result is the same for a missing secret, one that `createClient` refuses, a stored document that is not valid (`stored-invalid`), and one that the store cannot open
      (`storage`). With a wrong secret and a document that is not valid, both lines are written, the secret first. Two SB1 banks with the same missing secret each have their line.
- [ ] IB6 **Left out.** A profile that `checkBank` refuses and an overlap that is too short (IX7) each give their one line, also with an unknown fact and a missing secret beside it. The accounts get
      `skipped, bank-problem` after the lines of the run, in config order together with those of an aggregator bank that was left out. With the overlap equal to `<n>` the bank is imported.
- [ ] IB7 **Leftover.** After a problem of step 2, 3 or 4, without a stored access, and with one that has ended, a response left from an earlier run is imported and shown as `leftover`, and nothing is
      sent (IX11). With `profile` null this also holds while `sb1.personal_client.refresh_token_lifetime` is unknown. After a problem of step 1 the response stays unchanged, and the first
      command after the repair imports it.
- [ ] IB8 **Incomplete.** `accountLine` and `needsAttention` give the text and `true` for each reason alone and for all three, for `retried` and for `imported`; an empty list gives the line and result of a
      complete answer. IX6 gives the named lines and codes. With `pending_transactions` `yes, all of them`, a stored pending item that a complete answer lacks counts as an event; with
      another value, with "unknown" and without the fact it does not.
- [ ] IB9 **Codes and new login.** For each row of the table "Codes of the route" the line of the account, the exit code and the line about a new login are as named. Where a command cannot bring a code about
      at will, `accountLine` and `needsAttention` are tested with it. IX8 to IX10 give the named lines, once for both accounts. When the end that the run read passes after a refresh has
      moved it (fact `refresh_rolls_forward` `yes`), the later account is `skipped, consent-expired` and there is no line about a new login.
- [ ] IB10 **Stop and exceptions.** IX12 gives the named lines and requests. A stop signal before step 8 gives 1 and changes no row. An `http` that throws gives `unexpected` for both parts of the SB1
      accounts and 2. So does a `randomBytes` that throws; nothing is then sent for the bank, and its row does not change. `out` and `err` that throw change neither requests nor code. After each
      of these the store is closed.
- [ ] IB11 **Secrecy.** Every line has a form of § Output, § Messages or this section. With markers as client id and secret, access and refresh tokens, account keys, consent id, claim, `bank_key`, the addresses
      of the facts, and the amounts, names and texts of every answer, and in what `http` throws, no line holds one, and no file in the directory of the store holds a token as UTF-8.
- [ ] IB12 **Entry file, examples and invariants.** The `randomBytes` that `main.ts` passes gives 16 bytes for 16, and another value at the next call. IX13 to IX15 pass with a copy of the program. No test sends a
      request outside the machine. Every example passes as a test, property tests check the invariants below, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, tests and plan phases done. The plan is `docs/tasks/T186-plan.md` (7 steps, one open question with a recommended answer) and is ready for the plan gate.
- **Tests phase:** the tests gate said no once (T1, T3 and T4), and all three are repaired.
- **Repaired after the first tests gate** (last commit "T186: hand-off tests"):
  - T1: the new `run.sb1.two-banks.test.ts` has two SB1 banks with different client ids, secrets, tokens and accounts. IB3: each `POST` has the client and the refresh token of its own bank, and each `GET` the token of that refresh.
    IB4 and IB5: with a `bank_key`, secret or stored document of one bank that is wrong, the other SB1 bank and the aggregator bank are imported completely, with the bank without the problem first and last in the config.
    IB9: the lines about a new login of two banks. The two tests with a second SB1 bank moved here from `run.sb1.problems.test.ts`.
  - T1, the invariant: the first property test of `run.sb1.properties.test.ts` also compares a second SB1 bank: its lines, whole requests, stored data and stored access.
  - T3: the clocks there are also set back, or give one reading that is no valid date. The problems of the aggregator bank are now all of § One bank, and those of the SB1 bank include the overlap and a refused secret.
  - T4: the test of the daily limit counts for each account and each limit apart. Each of the six must be reached, and no command may be a refusal.
- **Done** (commits "T186: hand-off tests"). New test files in `src/import-command`:
  - `run.sb1.examples.test.ts`: IX1 to IX12 (IB12, and the examples that IB3 to IB10 name).
  - `run.sb1.import.test.ts`: IB2, IB3, and IB8 for whole commands with the fact on pending items.
  - `run.sb1.problems.test.ts`: IB4 to IB7. `run.sb1.two-banks.test.ts`: IB3, IB4, IB5 and IB9 with two SB1 banks.
  - `run.sb1.codes.test.ts`: IB9 and IB10. `output.sb1.test.ts`: IB8 and IB9 for `accountLine` and `needsAttention`.
  - `run.sb1.secrets.test.ts`: IB11.
  - `run.sb1.properties.test.ts`: § Invariants of the SB1 route (IB12). `entry.sb1.test.ts`: IX13 to IX15 (IB12).
  - `tests/helpers/import-command-sb1.ts`: the setup of the examples, and a fake bank that takes each refresh token once and only its last access token.
- Proof of the files changed in this round: 56 tests in 3 files pass with the throwaway implementation. Shown to fail: 56 on the stubs, 0 on 6 deliberate faults, 0 by the type check only. Not checked: 0.
- Proof of the whole branch against `main`: 321 tests in 17 files pass with the throwaway implementation. Shown to fail: 133 on the stubs, 92 on 16 deliberate faults, 0 by the type check only. Not checked (names that existed before): 96. Slow (over 1 s):
  five, each with a time limit of its own or in a file that had it before: IX15, IE11 with 1 MiB of lines, the two property tests of `run.properties.test.ts`, and the first one of `run.sb1.properties.test.ts`.
- From the session before, and one repair: the interface stub (`randomBytes`), and every row of the second table of § Approved text and tests that change:
  - `import-command.exports.test.ts`: IB1 (the fields, each required; the allowed imports with `src/adapters/sb1` and `node:crypto`; the six names of `src/consent-command`).
  - `run.refusals.test.ts`: IC3 as amended (accounts only at an SB1 bank, without a facts file: refused).
  - `run.examples.test.ts`: N7. `run.output.test.ts`: IC9 and IC10 as amended. `run.failures.test.ts`: IC11 with an SB1 bank without settings. `run.properties.test.ts`: `no-route` is gone.
  - `entry.start.test.ts`: IE3 as amended. `entry.stand-in.test.ts`: the fields of IE11, and `randomBytes` of IB12.
  - `tests/helpers/import-command.ts`: `command` passes `randomBytes` (`Over` can replace it) and knows the line forms of the SB1 route. After each command it checks that an aggregator bank's stored consent is unchanged,
    that an SB1 bank's changed only when `http` got a request for one (`isSb1Request`), and the rules for a line about a new login. `withBankA` still has no `adapters.sb1`, for N7.
  - The repair: in `run.output.test.ts` a helper of IC10 looked for the line of `acc-005` at a fixed place, which is wrong when `bank-a` comes first; it now takes the last line.
- **Next step:** the plan gate, then the implement phase, from step 1 of the plan.
- **Failing checks:** the new tests fail without the code, as they should: 133 of the 405 in `src/import-command` (run again in the plan phase). In the tests phase: `pnpm typecheck`, `pnpm fixtures:check` and `pnpm test:prove` pass; the last one also runs lint and all other tests, and found no failure that the
  base commit does not have. `pnpm format:check` passes too. `pnpm check` was not run as a whole.
- **Files changed:** in the plan phase `docs/tasks/T186-plan.md`, `docs/STATUS.md` and this file. In the tests phase `src/import-command/types.ts`, the test files above, `tests/helpers/import-command.ts`, `tests/helpers/import-command-sb1.ts`, `docs/STATUS.md`, this file. In the spec phase: the SPEC files of
  six modules and `src/import-command/CLAUDE.md`.

## Decisions and assumptions (with labels)
- It is one task, as § Out of scope of this section says: the entry file gets one field, and without it the program does not compile. The section has 12 criteria, the most that one task may have. [V] (read on 2026-12-30)
- The spec phase changes no rule and no criterion of the approved section. It brings the older text up to date, by the table in § Approved text and tests that change. [U]
- The texts say "built by T186" from the spec phase on, because they are merged together with the code. [U]
- The comment on `AccountImport` in `src/alerts/SPEC.md` and CP6 in `src/check-command/SPEC.md` stay as they are: both are still true, and the first is the same text as in `src/alerts/types.ts`. [U]
- The alert command reads the import progress of every configured account. An SB1 bank without a login has no consent, so rule 1 of the import alert gives no alert for it; the import command names it in every run. [U]
- With the facts of today the login scope and the row limit are unknown, so each SB1 bank with an account gets one line about a fact, and nothing is sent (IX3). The tests use a synthetic facts file, so this does not hold
  up the code. [V] (read in the SPEC on 2026-12-30)
- No request is sent outside the machine by a test. Every token, id, key and answer is invented. [U]
- The risk is security, because the command reads the client secret and has access tokens in memory. The rules for amounts hold too. [U]
- No new dependency, outside host or listening port is needed: the addresses are those of the facts that `src/adapters/sb1` already uses. [L]

Decided in the tests phase:
- `randomBytes` is optional in the interface stub only, because the type check must pass while `main.ts` does not give it yet, as with `dataDir` in T102. The type test compares `Required<ImportCommandIo>`, and a test that
  reads the source refuses an optional field, so the implementation makes it required. [U]
- `access-conflict`, `access-not-saved` and `access-storage` are tested with `accountLine` and `needsAttention` only, as IB9 allows. The other codes of the table also occur in whole commands. [U]
- A missing `adapters.sb1` or a fact that is not usable is shared by every SB1 bank, so no SB1 bank is then without the problem. For these the tests compare the aggregator bank only, and require that no SB1 bank gets a
  request. The `bank_key`, the secret, the stored document, the profile and its match window belong to one bank, and are tested beside an SB1 bank that works. [U]
- An event for a pending item that is gone is tested with `events 1` and any count of `updated`, because the SPEC promises only the event. [U]

Decided in the plan phase:
- After `stored-invalid` in step 4, the line with `revoke --forget` comes only when an account of the bank has `bank-problem` in its line, and not when all of them are, for example, `stopped`. The SPEC does not say it apart, and
  no test covers it. [U]

## Before first use
- By the user of the app, on the production machine and outside this repository, once the login scope and the row limit are known facts and a login was given: one import of an SB1 bank, and a second one at once. T188 puts
  the steps in the runbook.
