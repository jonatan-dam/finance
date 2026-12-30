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
- **Phase and state:** implement phase done; all 7 steps of `docs/tasks/T186-plan.md` are built. No approved test, helper, fixture or SPEC was changed in this phase.
- **Done:** commits "T186: pass random bytes to the import command" (step 1) and "T186: import the banks on the SB1 route" (steps 2 to 6). The SB1 banks are prepared in the new `sb1-bank.ts`; `banks.ts` handles the
  banks of both adapters in config order, and `no-route` is gone from the source.
- **Next step:** the reviews (`/review-task`, `/security-pass`) and the merge gate. Places to look at first: a bank with a problem keeps a route whose `access` and reader only reject, and `loginLine` in `sb1-bank.ts` chooses the
  line about a new login.
- **Failing checks:** `pnpm check` was not run as one command, because it stops at the known sandbox failures; its parts were run one by one, with the main test suite in two shards. All 405 tests in `src/import-command` pass, and so do the type check, lint,
  format, tool tests, golden tests, fixtures, secrets and public check. In the main suite 9 tests fail, all of B11 and B14 in `src/actual-sync`: the failures that `docs/STATUS.md` names as seen in the AI sandbox only. This branch does not touch that
  module. Not checked: that they pass outside the sandbox with this branch; CI shows it.
- **Files changed:** `src/import-command/types.ts`, `main.ts`, `output.ts`, `start.ts`, `banks.ts`, `command.ts`, `bank-setup.ts` (new) and `sb1-bank.ts` (new), all in that folder; `docs/STATUS.md` and this file.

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

Decided in the implement phase:
- Steps 2 to 6 of the plan are one commit and not five, because the files depend on each other: `options` that can be null and the removed `no-route` line do not compile without the new `banks.ts` and `command.ts`. The
  checks named in those steps were run together afterwards. [U]
- `BankSetup` also carries `ingest.fetch`, which the start has already checked, for the overlap of the route. [U]

## Before first use
- By the user of the app, on the production machine and outside this repository, once the login scope and the row limit are known facts and a login was given: one import of an SB1 bank, and a second one at once. T188 puts
  the steps in the runbook.
