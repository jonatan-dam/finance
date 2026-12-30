---
id: T178
title: "Consent command: give on the SB1 route"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#the-commands-for-an-sb1-bank
allow_deps: false
depends_on: [T155, T156, T177]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build the third code task of `src/consent-command/SPEC.md` § Login on the SB1 route (T134): SL10 and SL11, and SL12 for this part. Afterwards `pnpm finance:consent give <bank>` connects a bank with the
adapter `sb1`: the user of the app logs in through their own browser, pastes the address they are sent back to, and links the accounts to those of the config. It builds on the login of T135, the stored
document of T155, the commands of T156 and the list of accounts of T177.

In scope:
- `give` for an SB1 bank, first login and renewal, as § The commands for an SB1 bank says: the start, the exchange, the saves, the linking, the cleaning up, the lines and the exit codes.
- The function that builds `Sb1ReaderOptions` from facts and config, by `src/adapters/sb1/SPEC.md` § Facts and options of the reader. The import command needs it later too.
- The rules, criteria and approved tests that the table § Existing rules and tests that change gives to "Give". The refusal of an SB1 bank by `give` (in SL13 and its tests) ends with this task.
- The property tests of § Invariants of this section with `give` in the sequences.

The spec phase settles these points first, in the same section:
- Step 5 of `give` with the approved `Sb1AccountList`: what the command says about accounts without an owner (credit cards and pension agreements) and without a key, which are only counted.
- An incomplete list: an account that is missing from it must not lose its link without a word.
- When the facts for the reader are read. A fact that is unknown should stop `give` at the start, before the user logs in, and not after the exchange.
- Whether the end of a login in `unlinked`, which `revoke` and `revoke --forget` drop without a line, belongs in the line about access that may last (open from T156).
- Two places where the text should follow the code of T155 (its task file): `refreshSb1Access` gives `conflict` at once, without a save, when the newest document is one of the other route; and the result
  when the save after `consent-expired` fails. Only the text changes, not the behaviour.

Not in this task:
- The import, the balance check, an alert and the runbook.
- A request that ends the access at the bank: none is known [?] (fact `sb1.personal_client.api.revocation`).
- Any change to what `give` does for an aggregator bank.
- Sending the field `state` in the exchange: a task of its own, only if the first login by hand is refused.
- Any value for a fact that is still unknown, and any call to the real API.

## Acceptance criteria (copied from the approved SPEC section)
The names Q1 to Q8, W1 to W17, R20, R21, F16 to F18 and the setups are those of § Synthetic examples of this section in `src/consent-command/SPEC.md`. The rules are in § The commands for an SB1 bank, § Options
of the reader and § Details of give (T178). The full text of each criterion is in § Acceptance criteria of this section.

- [ ] SL10 **Login.** W1 to W3, W9, W10, W12 and W15 give the stated requests, lines and documents. The rules of § Give and renew for the address, the three
      pastes and the questions hold. When the code is exchanged, `mayBeOpen` already holds the note, and when the list of accounts is asked for, `unlinked`
      already holds the refresh token and `mayBeOpen` its end. A refresh by another process during the linking of W2 gives no `conflict`, and the new login is
      used (W15). The exchange has the code of the paste and the configured `redirect_url`.
- [ ] SL11 **Login that does not succeed.** Each refusal in the table of **Start** gives 1, no request and no change; with two causes, the first one in the
      order of § Details of give is reported. W4 to W8, W11, W13, W14, W16 and W17 give the stated result. After a
      failed list of accounts, a failed save in step 4 or 6, and a stop at each question, `current` is unchanged, `unlinked` is null unless its own change
      failed, and the exit code is 2. A `revoke`, a `revoke --forget` or another `give` that is saved during the linking gives `not saved: conflict`, and what
      it saved stays.
- [ ] SL12 **Secrecy and wiring**, the part of T178. With markers as tokens, code, state, client id and secret, claim, account keys, match keys, names, number ends and texts from the bank, no line of the
      runs of W1 to W17, R20 and R21 holds one (the bank's address aside), and no file in the store directory holds one as UTF-8 after each of them. Names and number ends occur only in prompts. T178 adds
      `sb1ReaderOptions` to the index file and no other name, and the module imports only what § Imports and disk allows. Fixtures carry `"_synthetic": true` where they have a place for it.
- [ ] SL14 **Options of the reader (T178).** `sb1ReaderOptions` gives Q1 to Q8. For each of the first five facts, "unknown" and a missing fact give
      `fact-unknown` and a wrong unit gives `fact-invalid`, each with the full id. With two failing facts the first in the order of the table is reported. No
      error holds a part of a value. For any texts in the facts the function does not throw, and `createSb1Reader` accepts the options that it gives.
- [ ] SL15 **Give, details (T178).** For each error of the exchange the note is removed or stays as step 3 says. A stop signal before the exchange sends no
      request and leaves no note; one that comes during the exchange gives `not linked: stopped`, no `GET`, `unlinked` null and exit code 2. `http` that throws
      during the exchange, or during the request for the list, gives `unexpected error`, the line about access that may last on `err`, exit code 2 and
      `unlinked` null. `randomBytes` that throws for `state` gives `unexpected error` and 1, without a change. `y` does not save the overview of W10, and `yes`
      does. When another process has replaced `unlinked`, step 7 saves nothing. R20 and R21 give the stated lines and documents.
- [ ] SL16 **Refresh, two results (T178).** F16 to F18 give the stated result and document. This needs no change of the code.
- [ ] CC1 (as amended by T178) The index file exports exactly seven functions and six types: those of T155 and `sb1ReaderOptions`. `package.json` has no new dependency.
- [ ] CC2 (as amended by T178) holds for aggregator banks as before; an SB1 bank in the config is no longer refused as a bank on another route.
- [ ] The property tests of § Invariants of this section with the command `give` in the sequences, among them the four that T178 adds.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done: all seven steps of `docs/tasks/T178-plan.md` are built.
- **Done:** `T178: options of the reader from facts and config`, `T178: changes and lines for give on the SB1 route`, `T178: address and paste of give for both routes`,
  `T178: give for an SB1 bank` (plan steps 4 to 6 in one commit).
- **Next step:** code review and security review of the branch.
- **Failing checks:** `pnpm test`: 9 of 18303 tests fail, all in `src/actual-sync` (`create-client.download` and `create-client.offline-budget`), as before this task;
  probably only in the AI sandbox [L]. The other parts of `pnpm check` pass, each run on its own; `pnpm check` itself stops at these 9. All 1162 tests of `src/consent-command` pass.
- **Files changed:** in `src/consent-command/`: `approval.ts`, `give-sb1.ts` and `sb1-reader-options.ts` (new), `bank-run.ts`, `check-sb1.ts`, `give.ts`, `index.ts`,
  `limits.ts`, `linking.ts`, `output.ts`, `start-steps.ts`, `start.ts`, `stored-changes.ts`; `docs/STATUS.md`, this file. No test, helper, fixture or SPEC.
- **About the approved tests**, for the implementer (round 2 of the tests phase):
  - The rules for the address (SL10): new block "SL10 the address of the bank" in `sb1-give.failures.test.ts`. An address of 4096 characters is printed; one of 4097 gives
    `start failed: invalid-response`, 2, and no address, question, request or change, for a renewal and a first login.
  - Of the other rules in step 2 of § Give and renew no test can give `start failed`: an address that is not `https:`, or has a user or a password, is refused
    earlier as `fact sb1.personal_client.api.authorize_url: invalid` with 1 (tested there too), and `loginUrl` encodes the rest, so its text and its `URL.href` have the same length.
  - Errors of the exchange (SL15): `client-error` 302 and 399, for which the note stays. `state-mismatch`, `consent-expired` and `code-refused` for an empty code have no test through `give`:
    the rules for the paste come first, and the adapter gives `consent-expired` only for a refresh.
  - Also added for the list of accounts (SL11): `client-error` 302, and `network` as the HTTP client gives it for an answer that is too large.
- **Tests written:**
  - `sb1-reader-options.test.ts`: SL14 (Q1 to Q8).
  - `sb1-give.examples.test.ts`: SL10 (W1, W2, W9, W10, W12, W15, the address, the pastes, the questions, the saves).
  - `sb1-give.failures.test.ts`: SL10 (the length of the address), SL11 (the refusals and their order, W3 to W8, W11, W13, W14, W16, W17, stops, conflicts), SL15 (errors of
    the exchange, exceptions, R20, R21).
  - `sb1-give.secrets.test.ts`: SL12 (the runs with markers). `sb1-refresh.between.test.ts`: SL16 (F16 to F18).
  - Changed as the SPEC's table says: `consent-command.exports.test.ts` (CC1), `give.refusals.test.ts` (CC2: `bank-a` left the list),
    `sb1-commands.test.ts` (the block "SL13 give for an SB1 bank" is gone), and the helpers `consent-give.ts`, `consent-sb1.ts` and
    `consent-sb1-commands.ts`; new helper `consent-sb1-give.ts`, which has the examples as data.
  - `sb1-give.properties.test.ts`: § Invariants of this section with `give` in the sequences of two processes, among them the four that T178 adds,
    when any one request or save fails. `sb1-give.ends.properties.test.ts`: the same after a stop, an exception or a process that ends. What
    holds is checked in the new helper `tests/helpers/consent-sb1-sequences.ts`. `sb1-commands.properties.test.ts` stays as it is.
- **Proof (tests phase):** 294 tests in 10 files pass with the throwaway implementation. Shown to fail: 134 on the stubs, 23 on 11 deliberate faults. Not checked
  (names that existed before): 137. Slow (over 1 s): the two property tests, each with a time limit of its own.

## Decisions and assumptions (with labels)
- No missing fact holds up building: the tests use synthetic facts, invented tokens and a fake bank. While `sb1.personal_client.api.login_scope` is unknown, `sb1LoginOptions` refuses, so with the real
  facts no login can start and nothing is sent. [V] (read in § Options of the login)
- The row limit is unknown too. Recommended: `give` needs only the list of accounts, but `createSb1Reader` takes all options, so an unknown row limit is refused at the start like an unknown scope. [U]
- While it is unknown whether an account keeps its key, there is no suggestion when linking, and the user answers each question. [V] (read in § The commands for an SB1 bank)
- Recommended for an incomplete list: the user is told that accounts can be missing. When an account that has a link now is not on it, the renewal does not take that link away without saying so. [U]
- The new function stands beside `sb1LoginOptions` in this module, because both read facts and config, and the adapter may import neither facts nor this module. [U]
- `main.ts` does not change, because its HTTP client serves both adapters. [V] (read in § The commands for an SB1 bank)
- ADR 0024 is not changed. The refresh token is kept where T155 already keeps it, so no new place, key or file for secrets is made. [L]
- No new dependency, host or port is needed. [L]
- Spec phase: 9 criteria with the amended CC1 and CC2 and the property tests, so the task is not split. No new fact and no ADR is needed. [U]
- Spec phase: accounts without an owner get one line with their number; those without a key count in the line that already exists for accounts without an id. Neither changes the exit code. [U]
- Spec phase: a list with errors gives one line before the first question. A link that is lost then needs the full word `yes`, by the rule that exists already. The app does not take over the old link: the new
  login did not show that account, and its key may have changed. [U]
- Spec phase: all facts are read in step 4 of the start, those of the login first and then those of the reader. [U]
- Spec phase: the end of a login in `unlinked` is already in the line about access that may last, because step 4 of `give` saves it in `mayBeOpen` in the same change. So `revoke` and `revoke --forget` need no
  change; R20 and R21 test it. [V] (read in `src/consent-command/stored-changes.ts` and `output.ts`)
- Spec phase: both texts about `refreshSb1Access` now follow the code of T155. F16 to F18 are tests of what it does already. [V] (read in `src/consent-command/sb1-refresh.ts`)
- Spec phase: the approved examples W1 to W3 had a match key `m1` for one account and none for the other. The adapter cannot give that: it gives every account its account key, or none. W1 to W3 now have no
  match keys, and W9 has the case with suggestions. [V] (read in `src/adapters/sb1/SPEC.md` § Requests and answers)
- Spec phase: a stop signal that came during the exchange is read before the list of accounts is asked for, so no request is sent whose answer would not be used. [U]
- Spec phase: the row limit in a fact is a text of 1 to 9 digits, because its placeholder has the unit `text`. [U]
- Spec phase: `sb1-commands.test.ts` and `consent-command.exports.test.ts` join the approved tests that change, because they say that `give` refuses the bank and which names are exported. [V] (read in both)
- Tests phase: in the property tests the clock moves by at most 11 minutes at a time while a `give` that has asked a question is running. The note before
  the exchange has one day to spare, so a clock that jumps by days during an exchange is outside what the SPEC promises. [U]
- Tests phase: the fake bank of the property tests ends the earlier logins at a new one, or does not, because that is unknown (fact
  `sb1.personal_client.api.new_login_effect`). [U]
- Tests phase: a refresh token that is saved in step 4 of `give` after a `revoke` counts as "the next login" in the invariant about `revoke`: the login
  was then saved after it, and step 6 gives a conflict. [U]
- Plan phase: step 7 of `give` looks for the refresh token before expired entries are dropped, so that a login whose end passed during the linking does not
  leave its token in the store. [U] (a reading of the SPEC that its invariants require)
- Plan phase: the forms of the reader's options are written in this module too, because the adapter does not export its check and its list of exports is
  approved. A property test compares the two. [V] (read in `sb1-reader-options.test.ts`)
- Implement phase: `clearUnlinked` compares the token in the newest document before it drops expired entries, as the plan says. For a login whose end passes during the
  linking this was checked only by reading the code: no approved test looks at `unlinked` there. [U]
- Implement phase: `bank-run.ts` also makes the reader and has the reported form of `clearUnlinked`, and `start-steps.ts` has two small shared functions for the facts file
  and a failing fact. The plan does not name these; no other file is touched for them. [U]
- Implement phase: a login whose end is not after `now` when the list has come gives `nothing-to-link`, as § Linking says for a session. [U]

## Before first use
- Only by the user of the app, on the production machine and outside this repository, once the scope and the row limit are known facts: a first login, a renewal, and whether the accounts keep their keys
  after a refresh and after a new login. Only the rule is reported, never the data.
