---
id: T185
title: "Import command: banks on the SB1 route (spec)"
module: import-command
type: spec-only
risk: security
spec: src/import-command/SPEC.md#sb1-banks
allow_deps: false
depends_on: [T178, T182, T183]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Specify in `src/import-command/SPEC.md` how `pnpm finance:import` imports the banks with the adapter `sb1` in the same run as the banks at the aggregator. Today their accounts get `skipped, no-route`. The follow-up
line "Import command: banks on the SB1 route" in `src/adapters/sb1/SPEC.md` § Out of scope asks for it, and § Notes for the import command in `src/ingest/SPEC.md` says what the route needs. The new part gets the
anchor `sb1-banks`. No code.

In scope:
- The steps for one SB1 bank, in the form of § One bank: the profile (`checkBank`), the settings `adapters.sb1`, the facts (`sb1LoginOptions`, `sb1ReaderOptions`, the rules of the parser), the client from
  `credentials_ref`, the consent and links (`readSb1Consent`), the access function (`refreshSb1Access`) and `createSb1Route`.
- Which failure is a problem of that bank only and which refuses the whole command. A fact, setting or secret that only SB1 banks need must not stop a bank at the aggregator. With the facts of today, where the login
  scope and the row limit are unknown, the spec says which line an SB1 bank gives.
- A response left from an earlier run is still imported when the access, the secret or a fact is missing, and nothing is sent then.
- `overlap-too-short`: the line that names the settings, and what the accounts of the bank get.
- The line of an account whose answer was not complete, for the leftover and for the import, with the reasons as kind names; the codes of the SB1 route; and when a line names `give`. The exit code of each.
- How the HTTP client of the SB1 adapter gets into `ImportCommandIo` and `main.ts`, since the adapters have separate clients, and the log line of a request on this route.
- The longest time after a stop signal with an account on this route, and whether `TimeoutStopSec=` of the import in `src/deployment/SPEC.md` still fits. If it does not, a `Follow-up task:` line names the change.
- A config with banks on one route only, on both, and on none, and which facts and secrets are read in each case.
- The approved text and tests that become wrong, each named with its file: § Accounts without a route, IC3, IE3, N7, the lists of allowed imports and names in the SPEC and in `src/import-command/CLAUDE.md`, and
  the check by hand H9 in `src/check-command/SPEC.md`.
- At most 12 acceptance criteria for each code task, with invariants and synthetic examples. When one task is not enough, the command and the entry file are two parts with an anchor each.
- § Config options, § Out of scope with a `Follow-up task:` line for the code, and the lines in `src/adapters/sb1/SPEC.md` and `src/consent-command/SPEC.md` that name this spec as still to be written.

Not in this task:
- Code and tests.
- Any change to the route, the order of a run, the adapter or the functions of the consent command.
- What the command does for a bank at the aggregator: its lines, exit codes and requests stay as they are.
- The balance check on this route, credit cards and the runbook, which keep their own follow-up lines.
- A new config option, argument, dependency, outside host or schedule. The address of the bank's API is the one of the fact `sb1.personal_client.api.base_url`, which `src/adapters/sb1/SPEC.md` already uses.

## Acceptance criteria (copied from the approved SPEC section)
From `src/import-command/SPEC.md` § Banks on the SB1 route, for the code task. The tables, examples IX1 to IX15 and the changed texts and tests that they name are there.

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
- **Phase and state:** spec phase done; repaired after round 1 of the spec gate, waits for round 2.
- **Repaired:** the gate named three places that were missing from § Approved text and tests that change. The list of names in `src/consent-command/SPEC.md` § Imports and disk and the open question on
  `never tried` in `src/check-command/SPEC.md` are amended and in the table; IC9 is in the table with a pointer at the rule. A new search, with more wordings, also found: § Input of the run, § Input from
  outside and the comment on `accountLine` (import command); § Out of scope of the check command and of the alerts; two notes in `src/ingest/SPEC.md`; one more rule in `src/import-command/CLAUDE.md`.
  No behaviour and no criterion changed.
- **Done:** `src/import-command/SPEC.md` § Banks on the SB1 route (anchor `sb1-banks`), IB1 to IB12 and IX1 to IX15, with the table of approved text and tests that change. Pointers at the rules that
  change, and in the specs that named this task. No code. Commit: `T185: hand-off spec`.
- **Next step:** round 2 of the spec gate; after the merge a new task for the code, "Import command: import the banks on the SB1 route".
- **Failing checks:** none. `pnpm check:fast` (no test is affected), `pnpm public:check` and `pnpm secrets:scan` pass. `pnpm format:check` stops only at `.mcp.json`, a file that the AI sandbox puts there
  and that is not in the repository. The full `pnpm check` was not run in this session.
- **Files changed:** `src/import-command/SPEC.md`, `src/import-command/CLAUDE.md`, `src/ingest/SPEC.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`, `src/check-command/SPEC.md`,
  `src/deployment/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- It is a spec task of its own, because it touches the command, its entry file, its output and approved results; the code then follows from an approved section. The follow-up line names one task, so this splits it. [U]
- It builds on the types and errors that T183 approves, not on the code of T184. It can run while T184 is being built. [U]
- Recommended: an SB1 bank with an unknown fact is a problem of that bank, with a line that names the fact id, and its accounts are `bank-problem`. This differs from the aggregator's facts, whose absence refuses the
  command, and keeps a bank on one route from stopping the other. [U]
- Recommended: an answer that is not complete gives exit code 2, because transactions can be missing. [U] (from § Notes for the import command)
- No accepted ADR has to change: ADR 0024 already says how the access is stored and refreshed. If the spec phase finds otherwise, it stops with an `OWNER:` line. [L]
- The risk is security, because the command reads the client secret and gives out access tokens within the process. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- One code task with 12 criteria, not two parts: the entry file gets one field (`randomBytes`), and the program does not compile without it, so that part cannot be merged on its own. [U]
- `io.http` serves both routes, as in the consent command: the two `createHttpClient` functions have the same code, and the type of the aggregator's one takes every SB1 request. The refresh needs random bytes, which
  is the only new field. [V] (read in the code)
- `no-route` goes away: the config allows only two adapters, and both then have a route. [V] (read in the code)
- A problem with a setting, fact, secret or stored access keeps the bank in the run without a consent, so a leftover is imported and nothing is sent. Only a wrong profile and a too short overlap leave the bank out. [U]
- After a problem with a setting or fact neither the secret nor the stored access is read, because nothing could use them. [U]
- `checkBank` needs the lifetime of the refresh token, also for a leftover. Without the fact the command passes 1 as a stand-in: it fills only `consent_days`, which nothing in an import reads, and nothing is sent. [U]
- A line about a new login names `give`, or `revoke --forget` first, at most once per SB1 bank. It is not given when a refresh in this command worked and only the end that the run read has passed. [U]
- An incomplete answer is shown after the counts, as `incomplete` and the reasons, with exit code 2. [U]
- The longest time after a stop signal is 124 s with the example config, less than the 1632 s of the other route, so `TimeoutStopSec=30min` stays and no follow-up is needed. [L] (worked out from the specs)
- The text that becomes wrong stays until the code task, with a pointer, because it describes the command as it is now. H9 of the check command is amended now, because its new wording holds before and after. [U]
- After round 1 of the spec gate: text of other modules is amended now where one wording holds before and after the code (§ Imports and disk of the consent command, the open question on `never tried`, two notes in the
  ingest SPEC). The rest stays in the table for the code task. [U]
- A fact that the aggregator needs still refuses the whole command, also for SB1 banks: the task keeps the aggregator's behaviour as it is. [U]
- No new fact, config option or ADR. [U]

## Before first use
- By the user of the app, outside this repository, once the login scope and the row limit are known facts and a login was given: one import of an SB1 bank and a second one at once. The runbook gets the steps.
