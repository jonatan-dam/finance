---
id: T156
title: "Consent command: status and revoke for the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#the-commands-for-an-sb1-bank
allow_deps: false
depends_on: [T134, T155]
paths: []
created: 2026-12-29
source: roadmap G10
---
## Goal
Build the second code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL7 to SL9, and SL12 for this part. Afterwards `pnpm finance:consent status` shows an SB1 bank between the others, `status --check`
asks the bank with one refresh whether the access still works, and `revoke` and `revoke --forget` take the access out of the store and say until when it may last at the bank. It builds on the stored document and
`refreshSb1Access` of T155.

In scope:
- `status`, `status --check`, `revoke` and `revoke --forget` for an SB1 bank, as § The commands for an SB1 bank says: the start, the requests, the lines, the exit codes and the stored document.
- The refusal, or the line of `status`, when what is stored is for the other route, for banks of both routes.
- The new lines on `out` and `err` that these commands need (**Output** there).
- The existing rules, criteria and approved tests that the table § Existing rules and tests that change gives to "Status and revoke", with the helpers and entry tests named there. No other approved test changes.
- The property tests of § Invariants of this section that are about these commands.

Not in this task:
- `give` for an SB1 bank: it needs the adapter's list of accounts, which is still a draft. Until then `give` refuses such a bank as it does today.
- Any change to what these commands do for an aggregator bank with a document of its own route.
- A request that ends the access at the bank: none is known [?] (fact `sb1.personal_client.api.revocation`).
- The import, an alert, and the runbook.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
The names T1 to T17, R6 to R19, `A`, `D` and the setups are those of § Synthetic examples of this section in `src/consent-command/SPEC.md`. Points that the rules left open are settled there in § Details of status and
revoke (T156).

- [ ] SL7 **Status.** T1, T2 and T8 to T10 give the stated lines and exit codes. `status` sends no request and changes no row, also without `adapters.sb1`,
      the facts file and the credentials.
- [ ] SL8 **Status with check.** T3 to T7 give the stated lines, exit codes and documents. A failure of an SB1 bank before or during its request does not stop
      the check of the next bank. After a stop signal no further SB1 bank is refreshed. A bank without `current`, or with a refresh token that is null, gets no
      request, and its credentials are not read.
- [ ] SL9 **Revoke and forget.** R6 to R11 give the stated lines, exit codes and documents, and send no request, also when the facts file and the credentials
      are missing. When the change of `revoke` fails, `readSb1Consent` still gives the consent, and the exit code is 2.
- [ ] SL12 **Secrecy and wiring**, the part of T156. With markers as tokens, client id and secret, claim, account keys, match keys and texts from the bank, no
      line of the runs of T1 to T17 and R6 to R19 holds one, and no file in the store directory holds one as UTF-8 after each of them. T156 adds no name to
      the module's index file, and the module imports only what § Imports and disk allows. Every one of these examples passes as a test, and fixtures carry
      `"_synthetic": true` where they have a place for it.
- [ ] SL13 **Status and revoke, details (T156).** T11 to T17 and R12 to R19 give the stated lines, requests, documents and exit codes. The other-route line
      of T9 comes with `status --check` too, without a request and without reading `credentials_ref`. `config-missing`, `facts-unreadable`,
      `fact-unknown <id>`, `fact-invalid <id>`, `bank-key-missing`, the kind of a secret's error and `invalid-credentials` each give their `check failed`
      line, and with several causes only the first in the order of step 5. `give` refuses an SB1 bank in the config with the message of step 3 of § Start, no
      request and no change. When `http` throws during the refresh, the result is `unexpected error` and 2, and the claim is still stored. When
      `randomBytes` throws and the run has sent and saved nothing, it is `unexpected error` and 1, and the document is unchanged.
- [ ] CC15 to CC18, CC29 and CC30 (as amended by T156) hold for aggregator banks with a document of their own route as before.
- [ ] The property tests of § Invariants of this section that are about `status`, `status --check`, `revoke` and `revoke --forget`: these commands join the
      sequences of refreshes, and the test still saves what a `give` would.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase in progress. The helpers and the approved tests that had to change are done; no new test for SL7 to SL9, SL12 or SL13 exists yet, and `pnpm test:prove` was not run.
- **Done:** `T156: tests: config without an SB1 bank for the consent tests`:
  - `tests/helpers/consent-give.ts`: `world` takes the SB1 banks out of the config before the edits of a test (`withoutSb1Banks`); `withBankA(...accountIds)` puts `bank-a` in, without `adapters.sb1`. The new lines are in
    `SB1_OUT_FORMS` and `SB1_ERR_RUN_FORMS`, and the other-route line is a refusal form too. The checks of every run know a `StoredAccess`: its tokens, claim, account keys and match keys may be on no line.
  - `tests/helpers/consent-entry.ts`: `configure` takes the SB1 banks out as well.
  - `status.test.ts` (CC15): the case "on another route" is gone, a stored `bank-t` takes its place. `revoke.forget.test.ts` (CC18) and `give.refusals.test.ts` (CC2) put `bank-a` in the config where they need it.
    `other.refusals.test.ts` (CC29): the refusal of `revoke bank-a` is gone, because T156 accepts it.
- **Next step:** a fresh session of the tests phase, in this order:
  1. A helper for the SB1 commands on `world`, `run`, `saveAsOther` and `failSaves` of `consent-give.ts` and `docWith`, `newAnswer`, `refusal`, `revokedAccess` and `PLAIN` of `consent-sb1.ts`: `withBankA("acc-001", "acc-002")`,
     `adapters.sb1`, the ten facts of `fixtures/consent-command/sb1.json` next to those of the aggregator, the secret `bank-a` (two lines: client id, client secret), and the clock at `2026-03-11T10:00:00Z`. The fake bank fits in `agg.on.other`:
     the token request arrives there as `POST /token`.
  2. T1 to T17 and R6 to R19 as tests, each once with the texts of the SPEC and once with markers (lines, and files of the store directory) (SL7, SL8, SL9, SL12, SL13).
  3. The rest of SL8, SL9 and SL13: each `check failed` cause and their order, the next bank after a failure, the stop signal, exceptions of `http` and `randomBytes`, `give bank-a`, and a test that the runs reach every form of the two new lists.
  4. CC15 to CC18, CC29 and CC30 as amended: `no bank uses the aggregator` only without a bank on either route, and the start steps of `revoke` for an SB1 bank.
  5. The property tests of § Invariants of this section with the four commands in the sequences; `sb1.properties.test.ts` has the turn taker and the fake bank.
  6. The proof (`pnpm test:prove`), `pnpm typecheck` and `pnpm fixtures:check`.
- **Failing checks:** `pnpm test`: 9 tests outside this module fail: 7 in `src/actual-sync/create-client.offline-budget.test.ts`, which also fails when run alone, and 2 in `create-client.download.test.ts` there. A limit of the
  sandbox on the budget file is a possible cause [U]; not compared with `main`. All tests of `src/consent-command`, `src/check-command`, `src/loan-command` and `src/import-command` pass, and so do `pnpm typecheck` and the lint of the changed files.
- **Files changed:** `tests/helpers/consent-give.ts`, `tests/helpers/consent-entry.ts`, `src/consent-command/status.test.ts`, `src/consent-command/revoke.forget.test.ts`, `src/consent-command/other.refusals.test.ts`,
  `src/consent-command/give.refusals.test.ts`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The section is approved and gives this task SL7 to SL9 and SL12, so it has 4 criteria. [V] (read in `src/consent-command/SPEC.md`)
- It comes after T155, because `status --check` refreshes with the functions of that task. Only this command also refreshes after the counted end. [V] (read there)
- The earlier recommendation, to take `bank-a` out of the shared config in `tests/helpers/consent-give.ts`, does not work: the tests of the check and loan commands use `writeConfig` of that file and need `bank-a` or
  `acc-001`. [V] (read in `tests/helpers/check-command.ts` and `loan-command.ts`) The SPEC now says that `world` and `configure`, which only the consent tests use, take it out. [U]
- `give.refusals.test.ts` joins the approved tests that this task may change, only in the config of three cases that need an SB1 bank. Without it these cases would fail, or pass for a bank that is not in the config. [V] (read in
  that file)
- As long as `give` refuses an SB1 bank, no real store holds a document of this route, so the tests write one through the store. [L]
- `main.ts` does not change. [V] (read in § The commands for an SB1 bank)
- Spec phase: one criterion is added, SL13, for what the approved rules left open. With the amended CC15 to CC18, CC29 and CC30 and the property tests that is 12, so the task is not split. No new fact or ADR is needed. [U]
- The message for a bank that is refused in step 3 keeps its text for every command, although `revoke` now refuses only an id that is not in the config. A text per command would change approved tests for little gain. [U]
- A change that finds a valid document of the other route gives `not saved: conflict` for both routes, not `stored-invalid`: the document is valid, and the other-route line follows. [U]
- `status --check` for an SB1 bank without a request changes nothing, so expired entries stay until the next change. For an aggregator bank they are dropped, as now. [U]
- The refresh after the counted end uses an internal function; `refreshSb1Access` keeps its signature and its rule, so an import can never refresh after that end. [U]
- With an aggregator bank in the config, an unknown fact of the aggregator still refuses `status --check` as a whole, also for the SB1 banks. The approved section says that an SB1 bank adds no step. [U]
- A `revoke` after the counted end writes no line about access that may last, because the app knows no later end. Recorded as an open question in the SPEC. [U]
- Tests phase: the new lines are in lists of forms of their own, so the approved test that reaches every form of the older lists stays as it is. [U]

## Before first use
- These checks can only be done after `give` works for an SB1 bank, with the user's own access and outside this repository: whether `status --check` still says that the access is active after the counted end (T4 of the
  section), and how the access is ended at the bank after a `revoke`. The runbook task writes them down.
