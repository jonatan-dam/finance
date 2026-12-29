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
- **Phase and state:** tests phase done; ready for the tests gate, round 2.
- **Repaired after round 1 (T1, SL12):** no test searched for the claim. Now `runSb1` in `tests/helpers/consent-sb1-commands.ts` collects every claim that is in a stored document before the run, at each request and after the run, and
  requires that no line and no file of the store directory holds one, after every run of the T156 tests. That covers the claim of the other process in T11 and the claims that the runs make themselves. Each of T1 to T17 and R6 to R19 also
  counts the claims found: one for each refresh, one in T11 and none in the others, so the search cannot be empty by accident. A fault that writes the claim unsealed in the store file fails on this check. The property test has a fake
  bank of its own, so there only the claims before and after each run are searched for.
- **Proof:** 316 tests in 7 files pass with the throwaway implementation. Shown to fail: 121 on the stubs, 32 on 6 deliberate faults, 0 by the type check only. Not checked (names that existed before): 163. (All of the task, against `main`.)
- **Proof:** 74 tests in 1 files pass with the throwaway implementation. Shown to fail: 71 on the stubs, 3 on 4 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0. (This round only, the runner's base.)
- **Tests:**
  - `src/consent-command/sb1-commands.examples.test.ts`: T1 to T17 and R6 to R19, each with the texts of the SPEC and again with markers; no line and no file of the store holds a marker or a claim (SL7, SL8, SL9, SL12, SL13); T1, T2, T8 to T10 and R6 to
    R11 without `adapters.sb1`, the facts file and the credentials (SL7, SL9); the log line of a refresh.
  - `src/consent-command/sb1-commands.test.ts`: each reason for `check failed` and their order, other results of the refresh, documents that change in between, exceptions, `give bank-a` (SL13); the next bank after a failure, the stop
    signal, banks that need no request (SL8); `revoke` and `revoke --forget` beyond the examples, and the import after a failed `revoke` (SL9); `no bank uses the aggregator` (CC15) and the refusals of `revoke` (CC29).
  - `src/consent-command/sb1-commands.properties.test.ts`: § Invariants of this section, with the four commands and refreshes of two processes that take turns, and one failing request or save.
  - The approved tests of CC15 to CC18, CC29 and CC30 cover the aggregator banks as before; those that had to change are below.
- **Done:** this session, a second `T156: hand-off tests`: the search for claims, and `allDocs` of `tests/helpers/consent-give.ts` is exported. The first `T156: hand-off tests`: the three test files, the helper `tests/helpers/consent-sb1-commands.ts`, and `sb1FactList` in `tests/helpers/consent-sb1.ts`. Before that `T156: tests: config without an SB1 bank for the consent tests`:
  - `tests/helpers/consent-give.ts`: `world` takes the SB1 banks out of the config before the edits of a test (`withoutSb1Banks`); `withBankA(...accountIds)` puts `bank-a` in, without `adapters.sb1`. The new lines are in
    `SB1_OUT_FORMS` and `SB1_ERR_RUN_FORMS`, and the other-route line is a refusal form too. The checks of every run know a `StoredAccess`: its tokens, claim, account keys and match keys may be on no line.
  - `tests/helpers/consent-entry.ts`: `configure` takes the SB1 banks out as well.
  - `status.test.ts` (CC15): the case "on another route" is gone, a stored `bank-t` takes its place. `revoke.forget.test.ts` (CC18) and `give.refusals.test.ts` (CC2) put `bank-a` in the config where they need it.
    `other.refusals.test.ts` (CC29): the refusal of `revoke bank-a` is gone, because T156 accepts it.
- **Next step:** the tests gate, then the plan phase.
- SPEC-QUESTION: when the document is of the other route or cannot be read after the refresh of `status --check`, is a `check failed` line of that refresh written too, or only the line about the document? Recommended: both, because step 7
  is about the lines of `status`. The tests require the line about the document once, nothing on `out` for the bank, and exit code 2, so they accept both readings.
- **Failing checks:** `pnpm typecheck`, `pnpm lint`, `pnpm fixtures:check` and `pnpm test:prove` pass. `pnpm format:check` stops in this session on a placeholder file of the sandbox that is not in the repository; it names no file of this task.
  `pnpm test` was not run on its own this session. The session before saw 9 failures outside this module, in `src/actual-sync/create-client.offline-budget.test.ts` and `create-client.download.test.ts`; a limit of the sandbox is a
  possible cause [U], and they were not looked into.
- **Files changed:** `src/consent-command/sb1-commands.examples.test.ts`, `src/consent-command/sb1-commands.test.ts`, `src/consent-command/sb1-commands.properties.test.ts`, `tests/helpers/consent-sb1-commands.ts`,
  `tests/helpers/consent-sb1.ts`, `tests/helpers/consent-give.ts`, `tests/helpers/consent-entry.ts`, `src/consent-command/status.test.ts`, `src/consent-command/revoke.forget.test.ts`, `src/consent-command/other.refusals.test.ts`,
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
