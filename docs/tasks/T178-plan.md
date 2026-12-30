# Plan: T178 Consent command: give on the SB1 route

Source: `src/consent-command/SPEC.md` § The commands for an SB1 bank, § Options of the reader and § Details of give (T178), with SL10 to SL12, SL14 to SL16, and CC1 and
CC2 as amended. "Step 1" to "step 7" of `give` below are the numbers of § The commands for an SB1 bank; the numbered steps of this plan are called "plan step".
Approved tests, frozen: every `*.test.ts` in `src/consent-command/`, the helpers in `tests/helpers/` and `fixtures/consent-command/sb1.json`.

State at plan time [V] (local run, 2026-12-30): in `src/consent-command`, 134 tests fail and 1028 pass. All failures are in six new files: `sb1-reader-options` (21 of 21),
`sb1-give.examples` (24 of 24), `sb1-give.failures` (70 of 73), `sb1-give.secrets` (17 of 18) and the two `sb1-give*.properties` files (1 of 1 each).
`pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. Options of the reader: `sb1-reader-options.ts` (new), `index.ts`. Done when `sb1-reader-options.test.ts` and `consent-command.exports.test.ts` pass.
   - `sb1ReaderOptions(facts, config)` reads the five facts with `readFact` in the order of the SPEC's table, and returns the first error. `account_id_stable` is
     read last: true only for `yes`, and never an error. The three numbers come from the config.
   - The adapter does not export its check of the options, so the forms are written here, as `sb1-options.ts` does for the addresses. They must be those of
     `src/adapters/sb1/reader-options.ts`: the origin, the `accept` value, the start of a request, one `?`, dot segments (also percent-encoded), each placeholder
     once in the query, and no parameter `rowLimit`, also when its name is percent-encoded.
   - The row limit is matched with `^[1-9][0-9]{0,8}$` before it becomes a number.
   - `index.ts`: the stub and its imports go, and one line re-exports the function.
2. Changes and lines: `stored-changes.ts`, `output.ts`, `linking.ts` (types only). Done when `pnpm typecheck` passes and the 1028 tests still pass.
   - `removePossibleSession` and `addPossibleSession` take either kind of document (one generic parameter). The new entry stays the last one: a property test reads it there.
   - `AccessEdit` may also give `"conflict"`, as `Edit` can; `changeOnRoute` handles it already.
   - New pure edits for `give`: save the login (step 4: `unlinked` replaced, one entry of the note out, the end in), and use the login (step 6).
     Step 6 gives `"conflict"` when `unlinked` does not hold this refresh token, or when the links differ from those of the start: the same entries in the same order,
     each with account id, account key and match key; null equals only null. Else it takes one entry of the new login out of `mayBeOpen`, adds the end of the newest
     `current` by the rule of `accessEnds`, sets the new `current`, and clears `unlinked` and `refreshing`.
   - New `clearUnlinked(refreshToken)` on `BankDocument`, for step 7, made with `changeDocument`. When the newest document is of the other route or does not hold this
     token, nothing is saved and it is a success, so no line is written. Three revision conflicts stay an error `conflict`, which is reported.
   - `clearUnlinked` looks for the token in the newest document **before** expired entries are dropped. Else a login whose end passed during the linking would keep its
     refresh token in the store. The save then drops the expired entries as every change does.
   - `output.ts`: `adapters.sb1 is not set`, `bank_key is not set`, the step `listing the accounts` in `failedLine` with the errors of the reader and the login, the third
     reason in `leftOutLine`, and the line about a list with errors. `errorText` still gives only a kind, a status or a fact id.
   - `linking.ts`: the account type allows a currency that is null. No rule changes; the account key goes in as `uid` and comes out as `accountKey`.
3. Address and paste for both routes: `approval.ts` (new), `give.ts`. Done when every `give.*.test.ts` passes unchanged.
   - Moved out of `give.ts` without a change of behaviour: `ask` with its two readings of the stop signal, the check of the address, the line about an earlier consent,
     the printed address, and the three pastes. It takes the address as a text and gives the code or null.
   - `give.ts` keeps its own `startAuthorization` and everything from step 4 of § Give and renew on.
4. Start, and a login up to the paste: `start-steps.ts`, `start.ts`, `bank-run.ts`, `check-sb1.ts`, `give.ts`, `give-sb1.ts` (new). Done when "SL11 the refusals of the start",
   W7, W14, "SL10 the address of the bank" (all but the login that goes on) and "a refusal at the bank and a third unusable paste" pass.
   - `startGive` looks among the banks of both routes, as `startRevoke` does. For an SB1 bank, in this order: an account, `adapters.sb1`, the parameters of
     `redirect_url`; the facts file once, `sb1LoginOptions` (with `bank-key-missing`), `sb1ReaderOptions`, then `now()` once; the store path and key, the client; the store;
     the document with `accessOf`; the stop signal. For an aggregator bank nothing changes.
   - `GiveReady` becomes a union on `route`, like `RevokeReady`. `give` in `give.ts` sends each to its own function; `command.ts` stays as it is.
   - `openWithSigner` gets a counterpart that reads the client; both share one function for the refusal of the credentials.
   - `bank-run.ts`: a function that makes the login on `io.http`, beside `createAdapter`, with `begun` set before each request and `callLine` as log. `check-sb1.ts` uses it
     too: there `begun` is already true at the request, so nothing changes.
   - `give-sb1.ts`: `state` from `randomText`, `loginUrl`, the approval of plan step 3, and the summary: load, the lines of `status`, `notChangedLine` when the login is not
     used, and exit code 0 only when it is used and the document could be read.
5. Note, exchange and save of the login (steps 2 to 4): `give-sb1.ts`, `limits.ts`. Done when W4, W5, W16, "SL15 each error of the exchange", "a note that cannot be saved"
   and "of http during the exchange" pass.
   - Order of the note: stop signal, `now()` once, the change, stop signal. After a stop here the note is removed. Its end is `now` + (`refreshTokenDays` + 1) days; the extra
     day is a named technical constant, and the number of days comes from the options.
   - `exchangeCode` gets the code of the paste, `state` twice and `adapters.sb1.redirect_url`. The note is removed after `code-refused`, `state-mismatch`,
     `rate-limited` and `client-error` 400 to 499 only. `consent-expired` is reported as `invalid-response` and the note stays. No line about access is written on `err` here.
   - The progress of the run holds: the instant that this run has in `mayBeOpen` (the note, then the end of the login, then null), whether the login is saved in
     `unlinked`, whether it is used, and whether step 7 has begun. The exception rule reads only this.
   - Right after the change of step 4 the stop signal is read once: `not linked: stopped`, and step 7 follows.
6. List, links, use and clean up (steps 5 to 7), and exceptions: `give-sb1.ts`. Done when every test in `src/consent-command` passes, the property tests too.
   - The reader is made from the options of the start, on the same `http` as the login. `listAccounts` is called once with the access token, which goes nowhere else.
   - The four lines come in the SPEC's order, before `nothing-to-link` and the first question. `askForLinks` gets the links of the earlier access with the account key as `uid`.
   - Step 6: `randomText` for the id, then one change. Step 7 runs whenever step 4 was saved and step 6 was not.
   - An exception: `unexpected error`; exit code 1 when `begun` is false. Else the line about access that may last on `err` when the run still has an instant in `mayBeOpen`, then
     step 7 once when the login is saved, not used and step 7 has not begun, and exit code 2. A second exception there is not reported.
7. Full check: comments at the head of the changed files. Done when every part of `pnpm check` passes, except what only the AI sandbox makes fail (see Risks).
   - `git diff 4255495 --stat` shows no test, helper, fixture, SPEC, `types.ts`, `main.ts`, `package.json` or adapter, and nothing outside `src/consent-command`
     but the task file, this plan and `docs/STATUS.md`.

## Files to touch
All in `src/consent-command/`:
- `sb1-reader-options.ts` (new): the options of the reader from facts and config.
- `index.ts`: the stub becomes a re-export.
- `stored-changes.ts`: edits for either kind of document, those of steps 4 and 6, and the change of step 7.
- `output.ts`: the new lines, and the errors of the exchange and of the list.
- `linking.ts`: the type of an account only.
- `approval.ts` (new): the address and the pastes, for both routes.
- `give.ts`: uses `approval.ts`, and sends an SB1 bank to `give-sb1.ts`.
- `start-steps.ts`, `start.ts`: the start of `give` for an SB1 bank.
- `bank-run.ts`, `check-sb1.ts`: one function that makes the login.
- `limits.ts`: the extra day of the note.
- `give-sb1.ts` (new): `give` for an SB1 bank.

Also the task file (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] SL10 Login: met by plan steps 3 to 6, checked by `sb1-give.examples.test.ts` and "SL10 the address of the bank" in `sb1-give.failures.test.ts`.
- [ ] SL11 Login that does not succeed: met by plan steps 2 and 4 to 6, checked by the "SL11" parts of `sb1-give.failures.test.ts`.
- [ ] SL12 Secrecy and wiring, the part of T178: met by plan steps 1, 2 and 4 to 6, checked by `sb1-give.secrets.test.ts`, `consent-command.exports.test.ts` and
      `pnpm fixtures:check`.
- [ ] SL14 Options of the reader: met by plan step 1, checked by `sb1-reader-options.test.ts`.
- [ ] SL15 Give, details: met by plan steps 2 and 4 to 6, checked by the "SL15" parts of `sb1-give.failures.test.ts` (R20 and R21 too), and W10 in
      `sb1-give.examples.test.ts`.
- [ ] SL16 Refresh, two results: no code; stays met, checked by `sb1-refresh.between.test.ts` (passes now).
- [ ] CC1 as amended: met by plan step 1, checked by `consent-command.exports.test.ts` and an unchanged `package.json`.
- [ ] CC2 as amended: met by plan step 4, checked by `give.refusals.test.ts` and `sb1-give.failures.test.ts`.
- [ ] The property tests with `give` in the sequences: met by plan steps 2, 5 and 6, checked by `sb1-give.properties.test.ts` and `sb1-give.ends.properties.test.ts`.

## Risks
- Security, a login that the app forgets: every login must have its end in `mayBeOpen` or `current` before the next request. The order of saves in plan steps 5 and 6 is
  fixed, and the property "no login without a word" tests it when a request or a save fails, and after a stop, an exception or the end of a process.
- Security, a token in a line or a file: the access token stays a local value of the linking, and the refresh token goes only into the sealed document and the comparisons. No
  line gets an error, a grant, an account or an exception as a whole. The runs with markers check every line and stored file.
- Security, a refresh token left behind: see `clearUnlinked` in plan step 2. The approved test of a login whose end passes during the linking checks only `current`,
  so the implementer looks at `unlinked` there by hand; the invariants require that it no longer holds the token. [U] (a reading of the SPEC)
- `give` for an aggregator bank uses the moved code of plan step 3 and the changed types of plan step 2. Its approved tests must pass after each step. If one fails, repair the
  step, never the test.
- The forms of the reader's options are in two places, so they can drift apart. A property test makes a real reader from every result; if the adapter becomes stricter, it can
  fail. Exporting the check from the adapter would change an approved list of exports, so it is not done here. [V] (read in `sb1-reader-options.test.ts` and the adapter's index file)
- With the real facts `give` refuses an SB1 bank at the start, because `sb1.personal_client.api.login_scope` and `.row_limit` are "unknown". This does not hold up
  building: all tests use synthetic facts. [V] (read in `data/facts.json`, 2026-12-30)
- 9 tests in `src/actual-sync/create-client.download.test.ts` and `create-client.offline-budget.test.ts` fail in the AI sandbox at plan time [V]. This task does not touch that
  module, and the plan of T156 names nine failures there too. That the sandbox is the cause is [L].

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`.
- For this module alone: `pnpm exec vitest run src/consent-command`. At plan time `pnpm test -- src/consent-command` ran all 624 test files. [V] (local run)
