---
id: T074
title: "Consent command: give a first consent"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#give
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Build `runConsentCommand` with `give <bank>` for a bank that has no consent yet (`src/consent-command/SPEC.md` § Start of a
command, § Give and renew, § Linking, § Ending sessions, § Output, § Messages and § Exit codes). The user of the app
approves at the bank, pastes the address of the page they were sent to, and links the delivered accounts to configured
accounts. Every session that may be open is in the store before the next step (ADR 0020). It builds on T073. The behaviour
was approved in T070 and is not reopened, except for errors found in the spec phase.

Not in this task:
- What only a renewal needs: suggestions from earlier links, the extra confirmation of a dropped or changed link, the
  check of the new session after the old one was ended, and two commands for one bank at the same time (CC7, CC8, CC11,
  CC12 and the examples G2, G3, G4 and G7). Follow-up task.
- `status`, `revoke`, the entry file, the hidden prompt in a real terminal and the check by hand. Follow-up task.
- A request to the aggregator from a test.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] CC1 (T074's part) `src/consent-command/index.ts` exports exactly `runConsentCommand`, `readBankConsent`,
      `aggregatorOptions` and the types `ConsentCommandIo` and `BankConsent`. The module imports only what §Imports and disk
      allows, and `package.json` has no new dependency.
- [ ] CC2 Each refusal of §Start gives 1 with its message, sends no request and changes no row: every wrong form of the
      arguments, `give` with `interactive` false, a config that is missing or not valid, a bank that is unknown or on another
      route, an error of `checkBank`, a bank without accounts, a `redirect_url` with a parameter `state`, `code` or `error`, a
      facts file that cannot be read, each fact of `aggregatorOptions` and `psd2.consent.max_days` unknown or with a wrong
      form, `consent_days` above the fact, each missing secret, wrong credentials, a wrong store key, a stored document that
      is not valid, and a stop signal that has come by step 8. With two causes, the first one in the order of §Start is
      reported. No message holds a marker from the arguments, the facts or the secrets.
- [ ] CC4 A first `give` behaves as in G1: the bodies of `POST /auth` and `POST /sessions` are those of the adapter SPEC, with
      the end from `consent_days`, and the stored document is as shown. Each `state` is the base64url text of its 32 random
      bytes, 43 characters long, and each id is the hex text of its 16. Two runs on two empty stores with different random
      bytes use different `state` values and ids.
- [ ] CC5 Each rule of step 3 is checked with a wrong text, and the next paste is asked for with `hidden: true`. After the
      third unusable text no `POST /sessions` is sent. `not-approved` ends the attempt at once. A redirect URL that itself
      has a query string works. An address from the aggregator that breaks step 2 is not printed, and the exit code is 2. An
      error of `POST /auth` gives `start failed` with its kind and exit code 2.
- [ ] CC6 Linking follows §Linking: skipping, several accounts, another currency, an account without a name or number, no
      question when every configured account is linked, an answer that is not in the list, `n` at the overview, zero links, an
      account with the uid of an earlier one, a session without an account in NOK, and a session whose end has passed. The
      prompts have the lines of the table in §Linking. Names and number ends occur only in prompts.
- [ ] CC9 For each error of the exchange, `mayBeOpen` is as in step 5: empty after a 400, 429 and a session error code, and
      kept after a 500, a time-out, a body that is not JSON and an answer without a session id. A kept entry is no longer
      shown and is dropped by the next change once its time has passed.
- [ ] CC10 A failed save in step 6 leads to `DELETE /sessions/{id}` at once (G5), and so does a failed save in step 8, null
      from `ask` at each question, and a stop signal at any point from the start of the exchange to the last answer of the
      linking. In each case the earlier consent is unchanged and the exit code is 2. A stop signal after the paste and before
      the exchange sends no `POST /sessions`, gives 2 and leaves `mayBeOpen` empty.
- [ ] CC14 With distinctive markers in the session ids, code, state, uids, match keys, names, number ends, credentials, secrets
      and paths, no line of `out` or `err` holds a marker (the bank's address aside), every line matches a form of §Output
      or §Messages, and no file in the store directory holds a marker as UTF-8. The only path in a line is that of the config
      file, in the lines of `formatConfigIssues`.
- [ ] CC21 (T074's part) The examples G1, G5, G6 and G8 to G12 pass as tests, and every fixture carries `"_synthetic": true`
      where it has a place for it.
- [ ] CC24 What is not built yet is refused. Each valid form of `status` and `revoke` gives 1 with
      `this command is not built yet`, also without a config. `give` for a bank whose `current` is not null, usable or
      expired, gives 1 with its message, sends no request and changes no row. With `current` null and entries in `toEnd` and
      `mayBeOpen`, `give` goes on.
- [ ] CC25 A change drops the expired entries, and after a `revision-conflict` it is made again on the newest document. After
      the third one it gives `not saved: conflict`. When, during the linking, another process has saved a `current` or has
      removed the new session from `toEnd`, step 8 gives `not saved: conflict`, the document keeps the other `current` or
      null, the new session is ended when it is still in `toEnd`, and the exit code is 2. A new session with an id that the
      document already holds gives `not saved: stored-invalid`, a `DELETE` for it at once, and exit code 2.
- [ ] CC26 `runConsentCommand` never rejects. An exception from `out` or `err` changes neither the exit code nor the stored
      document. An exception from `randomBytes` for `state`, or bytes of another length, gives 1. An exception from `http`
      during the exchange gives 2, keeps the entry in `mayBeOpen` and says that a session may be open. An exception from `ask`
      during the linking gives 2 and ends the new session. The last three write `unexpected error`.

The invariants of SPEC § Invariants, "The command", become property tests for sequences of `give`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done, unattended; round 1 of the spec gate is repaired; waits for round 2.
- **Done:** `src/consent-command/SPEC.md` has the details for T074, marked "(T074)", in the sections of `give`, with CC24 to
  CC26 and the examples G9 to G12. After round 1 of the spec gate, SR1 in `src/secret-refs/SPEC.md` has its approved limit
  again, with the files of T073 named (see Decisions).
- **Next step:** the spec gate, then the tests phase. The test-writer also changes two approved tests:
  `src/consent-command/consent-command.exports.test.ts` (CC1) and `src/secret-refs/secret-refs.boundaries.test.ts` (SR1).
- **Failing checks:** none known; no code or test changed, and `pnpm check` was not run.
- **Files changed:** `src/consent-command/SPEC.md`, `src/secret-refs/SPEC.md`, `src/secret-refs/CLAUDE.md`, this file,
  `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The criteria are CC2, CC4, CC5, CC6, CC9, CC10, CC14 and CC24 to CC26, the rest of CC1, and CC21 for G1, G5, G6 and G8 to
  G12. These are 12, two of them in part, so the task is not split. [U]

Decided in the spec session, unattended:
- Until the renewal is built, `give` refuses a bank whose `current` is not null, also when it has expired. Going on would
  need the parts of a renewal that this task leaves out. [U]
- Until they are built, `status` and `revoke` are refused with their own message, not the usage message, because the form was
  right. Nobody can start the command before the entry file exists. [U]
- Step 10 is not built. A `give` that ends a session left over from an earlier try does not check the new one until the
  renewal is built. The text of step 10 now says "any session", because the unknown effect [?] is the same for a session
  left over. [U]
- The rule of step 8 against a consent that another process saved is built now, with one test for each cause (CC25). Without
  it this task could overwrite a session. CC12, with two whole commands, stays with the renewal. [U]

Errors and gaps found in the approved text, and what was chosen:
- CC10 said "a stop signal at any point after the exchange". That cannot hold for a signal after the consent was saved. It
  now ends at the last answer of the linking; after that the result decides the exit code. [U]
- CC14 forbade every path in a line, but the config refusals name the config file, as in the push command. That is now the
  one exception. [V]
- CC4 compared two runs, and the second one would be a renewal. It now uses two empty stores. [V]
- A stop between the note of step 4 and the exchange left a note for a session that cannot exist. The note is now removed. [U]
- A `redirect_url` with its own `state`, `code` or `error` would make every paste unusable after the approval at the bank. It
  is refused at the start instead. [U]
- Two accounts with the same uid in one answer would make the document invalid. The later one is left out and counted. [U]
- A pasted address with a user name or password is `wrong-address`: the comparison of the origin does not see them. [U]
- The texts of the prompts are fixed, so that tests can check them. They show the ids of the configured accounts only. [U]
- When all accounts are skipped, the overview is not shown and the session is ended. [U]

After round 1 of the spec gate:
- SR1 (`src/secret-refs/SPEC.md`) is not loosened. The first draft of this task accepted any non-test file of
  `src/consent-command`; the approved limit is back: only files that T074 builds import `src/secret-refs`, and the files of T073
  do not. Added for the test: the five files of T073 are named, and at least one other file of the folder must import it. The
  names of T074's new files are left to the plan. [U]

Decided when the task was created:
- Risk is `security`: the task handles session ids, one-time codes, the signing key and requests to the aggregator. [L]
- `allow_deps: false`: only the repository's own modules are needed. [L]
- The facts `enable_banking.api.redirect_parameters` and `.session_end_effect` have label [V], but two details stay unknown
  [?]: whether `state` is there after a refusal, and whether ending an old session can end a newer one. The SPEC already
  covers both: `other-attempt`, and step 10 of `give`.
