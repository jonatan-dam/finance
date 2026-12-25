---
id: T075
title: "Consent command: renew a consent"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#give
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Let `give <bank>` renew a consent (`src/consent-command/SPEC.md` § Give and renew, § Linking, § Ending sessions). The user of
the app gets the earlier links as suggestions, must confirm a link that is dropped or changed with the word `yes`, and
imports go on with the earlier consent until the new one is linked and saved. The task also builds step 10 of `give`: the
check of the new session after an old one was ended. It builds on T073 and T074. The behaviour was approved in T070 and is
not reopened, except for errors found in the spec phase.

Not in this task:
- `status`, `revoke`, the entry file, the hidden prompt in a real terminal and the check by hand. Follow-up task. They keep
  their refusal `this command is not built yet`.
- Another order of a renewal, for a bank where ending the old session also ends the new one [?] (ADR 0020). Step 10 only
  reports that case.
- A change to the store, the config, the adapter, `data/` or an ADR.
- A request to the aggregator from a test.

## Acceptance criteria (copied from the approved SPEC section; changes are listed under Decisions)
- [ ] CC7 A renewal behaves as in G2: the suggestion follows `matchKey`, also when the accounts come in another order. There
      is no suggestion in each case that §Linking names. Until step 8 `readBankConsent` gives the earlier consent, and after
      it the new id, the new uids and the same account ids.
- [ ] CC8 A renewal that drops a link, or links an account to one with another `matchKey`, is saved only after `yes`; `y`
      asks again. An earlier link of an account that is no longer configured for the bank needs no extra confirmation.
- [ ] CC11 When ending the old session fails, the new consent is in use, the old session is in `toEnd`, and the exit code is 2.
      The next `give` tries again (G4). A session error code counts as ended, and an entry whose end has passed is dropped
      without a request. Step 10 is done only after an old session was ended with a request, and an inactive new session
      is reported with exit code 2.
- [ ] CC12 With two `give` runs for one bank at the same time through two open stores, exactly one becomes `current`, the
      other gives `conflict`, and no session but the current one is open at the aggregator afterwards. A `give` whose new
      session another command has ended and removed from `toEnd` during the linking gives `conflict` too.
- [ ] CC21 (T075's part) The examples G2, G3, G4 and G7 pass as tests, and every fixture carries `"_synthetic": true` where it
      has a place for it.
- [ ] CC24 (amended) Each valid form of `status` and `revoke` still gives 1 with `this command is not built yet`, also without
      a config. `give` for a bank whose `current` is not null, usable or expired, is no longer refused.
- [ ] CC27 (new) A renewal of a consent that is still usable says once, before the bank's address, that approving can end the
      consent in use. A first `give`, and one for an expired consent, do not say it.
- [ ] CC28 (new) The answers that T074 built without a SPEC line are in the SPEC and have tests: a failed `DELETE` in step 6 also
      gives `ending a session failed: <kind>`; an exception from `http` during `POST /auth` gives 2 with `unexpected error`; an
      account in another currency with the uid of an earlier one is counted only as without an id.

The property tests of SPEC § Invariants, "The command", now also cover sequences with renewals.

## Progress / hand-off (written by /end-session)
- **Phase and state:** not started
- **Done:** nothing yet
- **Next step:** spec phase: put the decisions below in `src/consent-command/SPEC.md`
- **Failing checks:** none known
- **Files changed:** none

## Decisions and assumptions (with labels)
The questions that the approved text leaves open are answered here, so that no session has to ask. The spec phase writes them
into the SPEC.

Telling the user (SPEC § Open questions left this to this task):
- Yes, the user is told. At a bank that allows only one session, a new approval ends the earlier one at once [V] (fact
  `enable_banking.api.session_end_effect`), and which banks do so is not stated. Without the line, a user who stops halfway
  finds out only when an import fails. [U]
- The line goes to `out`, after `POST /auth` succeeded and directly before `open this address in a browser …`:
  `<bank>: approving can end the consent in use at once; finish the renewal to keep imports going`. It is written when the
  `validUntil` of the `current` read at the start is after the `now` of step 4 of § Start. [U]
- The line `the consent that imports use was not changed` keeps its text: it is about what is stored. [U]

Suggestions:
- "The earlier `current`" is the one read in step 7 of § Start, also when it has expired. [U]
- "Two delivered accounts have the same `matchKey`" is judged after accounts with a repeated uid are left out, and before those
  in another currency are. So one account that is delivered twice keeps its suggestion. [U]
- There is also no suggestion when two earlier links have that `matchKey`, or when the configured account is no longer
  configured for the bank. [U]
- After `n` at the overview, the questions start again with the same suggestions. [U]
- With a suggestion, the last line of the question is `a number links, s skips, empty links <account id>: `. Without one the
  line is as in T074, and an empty answer asks again. [U]

A link that changes:
- The overview itself asks for `yes`; there is no extra prompt after it. This follows G7, where `y` at the overview asks again. [V]
- After the line `not linked: …`, the overview has one line for each such account, in config order:
  `changed: <account id> is not linked any more` or `changed: <account id> is linked to another account than before`. Its last
  line is then `yes saves, n starts again: `. [U]
- `yes` matches exactly after trimming, in lower case. When no link changes, only `y` saves, as today. [U]
- When one of the two match keys is null, the app cannot tell whether the account changed, and asks for no `yes`. This is the
  approved rule ("both not null"). The overview still shows the link. [V]

Step 10:
- "Ended with a request" means that `revokeSession` gave `ok` or `consent-expired` for at least one entry in step 9 of this run,
  the session of the earlier consent or one left over from an earlier try. One request that failed next to it changes nothing. [U]
- It is one `sessionStatus` call, before the summary, also after a stop signal. `active: false` and `consent-expired` give
  `the new consent is not active; give it again`. Any other error gives `check failed: <kind>`. Each gives exit code 2. [L]
- It never changes the stored document. An exception in it gives 2 with `unexpected error`. [L]
- G4 leaves out one request: in the third `give`, `DELETE` S-1 and `DELETE` S-2 succeed, so `GET` S-3 follows. The spec phase adds
  it, and puts that `give` on 2026-05-21, because S-1 would be dropped without a request once its end has passed. [V] (read
  from the rules)

Step 8 and an expired consent:
- The rule is as in § Give and renew: `conflict` when the newest `current.id` differs from the one read at the start (null when
  there was none), or when the new session is no longer in `toEnd`. [V]
- The session of an expired `current` goes to `toEnd` too, and step 9 drops it without a request. So there is no step 10 then,
  unless another session was ended. [L]

Two runs at the same time (CC12):
- The run that wins also ends the session of the other one, because it stands in `toEnd`. That is intended. The small window
  in § Open questions, in which a session is ended while it becomes `current`, stays accepted. The tests interleave the runs at
  questions, not inside that window. [L]

Approved criteria and tests that change, with the reason:
- CC24 loses the refusal of a bank that has a consent, because this task builds what was refused. The same goes for that part of
  step 7 of § Start, the row in § Messages, and the "What T074 builds" detail about step 10. [V]
- `give.refusals.test.ts`: the refusal of a stored consent goes, also in the list of causes, and "give goes on" now ends with a
  `GET` for the new session, by step 10.
- `give.sessions.test.ts`: the test that ends three sessions left over also gets that `GET`.
- `give.output.test.ts`: the new forms of lines, and that the runs reach them.
- `give.properties.test.ts`: a stored `current` no longer means "nothing changes" and exit code 1. Exit code 1 then needs another
  cause in the generator, for example a stop signal before the start.
- `tests/helpers/consent-give.ts`: the fake aggregator answers `GET /sessions/{id}`, and the lists of forms get the new lines and the
  log line of `session-status`. No other check of these files gets weaker.

Follow-ups of T074 that belong here, because the same files change:
- `leaks` in `tests/helpers/consent-give.ts` finds short synthetic secrets in the random name of the temporary directory, so one
  refusal test fails by chance in about 1 of 100 runs [V]. The tests phase takes the known config path out of a line before the
  search; the rest of the line is still searched. (The test that the config path is the only path in a line stays.)
- The generator of the property test also gives a session whose end has passed when the linking starts.
- The spec phase also writes down two rules that T074 built: a document that cannot be read is reported once per run, and an
  exception from `close()` is ignored. They need no new test. [U]

Decided when the task was created:
- There are 8 criteria, so the task is not split. [L]
- Risk is `security`: the task handles session ids, one-time codes and requests to the aggregator. [L]
- `allow_deps: false`: only the repository's own modules are needed. `sessionStatus` of the adapter exists. [V]
- No new file imports `src/secret-refs`, so its rule SR1 and the test of it do not change. [L]
- No fact in `data/` changes. Whether ending an old session can end a newer one stays unknown [?]; step 10 covers it. [V]
- ADR 0020 is not changed: this task follows it. [V]
