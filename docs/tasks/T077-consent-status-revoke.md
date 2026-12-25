---
id: T077
title: "Consent command: status and revoke"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#consent-command
allow_deps: false
paths: []
created: 2026-12-25
---
## Goal
Build `status`, `status --check`, `revoke <bank>` and `revoke --forget <bank>` (`src/consent-command/SPEC.md` § Status, § Revoke,
§ Ending sessions, § Start of a command). The user of the app can see what is stored for each bank, ask the aggregator whether a
consent still works, stop using a consent and end its session, and remove what is stored for a bank. It builds on T073 to T075.
The behaviour was approved in T070 and is not reopened, except for errors and gaps found in the spec phase.

Two follow-ups of T075 belong here, because the same files change:
1. **SPEC change, fix and test.** At a renewal, a known match key that moves to another configured account counts as a changed
   link and needs `yes`, also when the other match key is null. Today it is saved with `y` and without a `changed:` line.
2. **Test only.** `current` is set to null at the last answer of a renewal, while the new session is in `toEnd`. This gives
   `conflict`; the code already does so.

Not in this task:
- The entry file `main.ts`, the hidden prompt in a real terminal (`terminal.ts`), the script `finance:consent` and the check by
  hand (CC19, CC20). They are T078, the last task of the consent command. Until then nothing starts the command.
- A known match key that is in the answer but gets skipped, while its configured account is linked to an account without a
  match key. The app could tell that this is another account, but it is saved with `y` [V] (seen in a local run, 2026-12-25).
  Follow-up, not decided.
- Ending the sessions of a bank that is no longer configured on this route: there are no credentials for it. It is only shown.
- A change to the store, the config, the adapter, `data/` or an ADR.
- A request to the aggregator from a test.

## Acceptance criteria (copied from the approved SPEC section; additions are marked, and explained under Decisions)
- [ ] CC8 A renewal that drops a link, or links an account to one with another `matchKey`, is saved only after `yes`; `y`
      asks again. The overview then has the `changed:` lines of §Linking in config order. When no link changes, `y` saves and
      `yes` asks again. An earlier link of an account that is no longer configured for the bank needs no extra confirmation,
      and neither does a link where one of the two match keys is null. **Added:** unless a match key of the earlier consent has
      moved to another configured account (G16). Then each account of which the app knows that it is linked to another one
      than before has its `changed:` line. A key that only an account outside the config had does not count as moved.
- [ ] CC15 `status` prints the lines of §Status for each case in S1 to S4, sends no request, reads no `credentials_ref` and
      changes no byte of the store file. Without a bank on this route it prints `no bank uses the aggregator` and gives 0.
      **Added:** a document that cannot be read, of a configured bank or another one, gives its line and exit code 2, and all
      other banks are still shown. A stored id that is not configured is shown unless its document is empty.
- [ ] CC16 `status --check` asks once per usable consent, prints active or not active, and ends what is in `toEnd`. A bank with
      wrong credentials or a failing request gives `check failed` and exit code 2, and the next bank is still checked.
      `current` never changes. **Added:** the ending comes before the check, and is done for every bank on this route, also
      without a usable consent. A bank that needs no request has its `credentials_ref` not read. After a stop signal no
      further bank is checked, all banks are still shown, and the exit code is 2 when a bank that needs a request was left out.
- [ ] CC17 `revoke` behaves as in R1 to R3. When the aggregator cannot be reached, `readBankConsent` gives null at once, the
      session stays in `toEnd`, and a second `revoke` ends it and gives 0. **Added:** with nothing stored it prints
      `nothing is stored`, changes no row and gives 0. When the change of step 2 fails, no request is sent, the consent is
      still in use and shown, and the exit code is 2. An expired consent is revoked without a request. A stop signal after the
      start changes nothing.
- [ ] CC18 `revoke --forget` empties the document without a request, also for an invalid document, for a bank that is no
      longer in the config, and when the facts and `credentials_ref` are missing. An id that is neither configured nor stored
      gives 1. A `give` that was started before the forget cannot save its consent afterwards when there was one before.
      **Added:** the count and the time cover the sessions of `current`, `toEnd` and `mayBeOpen` that have not expired. The row
      stays and its revision rises.
- [ ] CC21 (T077's part) The examples S1 to S4 and R1 to R3, and those that the spec phase adds, pass as tests, and every
      fixture carries `"_synthetic": true` where it has a place for it.
- [ ] CC24 (amended) No valid form of the arguments is refused as not built: `this command is not built yet` is gone from the
      code, the SPEC and the lists of forms in the tests. `give` for a bank whose `current` is not null, usable or expired, is not
      refused. With `current` null and entries in `toEnd` and `mayBeOpen`, `give` goes on.
- [ ] CC25 (test added, behaviour as today) When, at the last answer of a renewal, another process sets `current` to null while
      the new session is in `toEnd`, step 8 gives `not saved: conflict`. `current` stays null, the new session is ended, the
      new session is not checked (step 10), and the exit code is 2. The other parts of CC25 stay as they are.
- [ ] CC29 (new) Each refusal of §Start gives 1 with its message, sends no request and changes no row, for `status`,
      `status --check`, `revoke` and `revoke --forget`, each with the steps that apply to it. With two causes, the first one in
      the order of §Start is reported. None of these commands needs a terminal or asks a question.
- [ ] CC30 (new) The rules of CC14 and CC26 hold for the new commands: no line holds a marker, every line has a form of §Output or
      §Messages, an exception from `out` or `err` changes nothing, and any other exception gives `unexpected error` with 1 before
      the first request or change and 2 after it. No status lines follow an exception.

The property tests of SPEC § Invariants, "The command", now also cover sequences with the four new commands.

## Progress / hand-off (written by /end-session)
- **Phase and state:** not started
- **Done:** nothing yet
- **Next step:** spec phase: put the decisions below in `src/consent-command/SPEC.md`
- **Failing checks:** none known
- **Files changed:** none

## Decisions and assumptions (with labels)
The questions that the approved text leaves open are answered here, so that no session has to ask. The spec phase writes them
into the SPEC.

A match key that moves (follow-up 1):
- Seen in a local run on 2026-12-25 [V]: the earlier consent has acc-003 with `m1` and acc-004 with null. In the renewal, `m1` is
  linked to acc-004 and an account without a key to acc-003. The overview has no `changed:` line, and `y` saves. The cause is
  `changedLines` in `src/consent-command/linking.ts`: it compares the two keys of one configured account only.
- The rule per configured account that had a link and has one now. It is linked to another account than before when:
  1. both match keys are not null and differ (as today); or
  2. it has no match key now, and its earlier one is now linked to another configured account; or
  3. it had no match key, and the one it has now was that of another account in the earlier consent, which is still configured
     for the bank. [L]
- So the case above gives two lines, for acc-003 (rule 2) and acc-004 (rule 3), with the existing text
  `changed: <account id> is linked to another account than before`, and the last line `yes saves, n starts again: `. [L]
- An account without an earlier link never gets a `changed:` line, also when a known key moves to it. The account that lost the
  key has one then, so `yes` is needed anyway. [L]
- An earlier link of an account that is no longer configured for the bank still needs no `yes` (CC8). So under rule 3 its key does
  not count. [V] (given with the task)
- When two accounts have the same match key, in the answer or in the earlier consent, rules 2 and 3 apply as written. The app
  can then ask for a `yes` that was not needed. That costs one word; a wrong import history cannot be repaired. [U]
- In all other cases with a null key the app cannot tell, and asks for no `yes`, as today. The approved test of that rule in
  `give.renew.linking.test.ts` stays right. [V] (read from the test)

`current` is null at the last answer (follow-up 2):
- Seen in a local run on 2026-12-25 [V]: `not saved: conflict`, a `DELETE` for both sessions in `toEnd`, no `GET`, exit code 2. The
  document that the other process saves is the one that step 2 of `revoke` makes: `current` null and its session in `toEnd`.
- The line `the consent that imports use was not changed` keeps its text: this run did not change it. [U]

What "empty" means, for all four commands:
- `current` is null, and `toEnd` and `mayBeOpen` have no entry. An entry that has expired still counts as stored, because it is
  still there until the next change drops it. [U]

`status`:
- The start has the steps 1, 2, 5, 6 and 8, and with `--check` also step 4, without the bank in step 3 and the document in step 7.
  Step 5 reads only `store.path_ref` and `store.key_ref`. [V] (read from § Start)
- "Changes no byte" is about a store that exists with the current schema. Opening can still create or migrate the file, as for
  `give`. [V] (§ Start, details of T074)
- Without a bank on this route, `no bank uses the aggregator` comes first and the stored ids after it. `--check` then does the
  same as `status` and reads no facts, because `adapters.enable_banking` may be missing in that config. [L]
- An unreadable document of a bank on this route gives only the line on `err`. One of another id gives
  `<bank>: stored, but not in the config` on `out` too, because `--forget` is what the user can do about it. Each gives exit code 2. [L]
- When `bankIds()` fails, the command writes `store: <kind>` after the lines of the configured banks, and gives 2. [U]

`status --check`:
- Per bank on this route, in config order: § Ending sessions, then `sessionStatus` when the consent is usable, then the lines of
  § Status from the document as it is stored then, and last the `checked, …` line. After the last bank come the stored ids that are
  not configured. So the count of sessions still to be ended is right at the end of the command. The approved text names the
  check first and does not say where the lines come; the spec phase changes it. [U]
- The ending comes first for the same reason as in step 10 of `give`: whether ending an old session can end the one in use is
  unknown [?] (fact `enable_banking.api.session_end_effect`), and the check then finds it.
- `<time>` in `checked, active until <time>` is the end in the aggregator's answer, not the stored one. The stored document does
  not change, also when they differ. [L]
- `active: false` and `consent-expired` give `checked, not active`, with exit code 0 when nothing else failed. Any other error gives
  `check failed: <kind>` and 2. [V] (step 10 of § Give and renew, § Exit codes)
- The credentials are read at most once per bank, just before its first request, which can be a `DELETE`. When they cannot be used,
  the bank gets one line `check failed: <kind>`, with the kind of the secret's error or `invalid-credentials`, and no request. Its
  status lines still follow. [L]
- `stopped()` is read before each bank, not between the requests of one bank. When it is true and a bank is left that needs a
  request, the command writes `stopped by a signal` once and gives 2. The lines of the banks that are left still follow. [U]

`revoke`:
- It asks for no confirmation: the user can give the consent again. [U]
- The change of step 2 is made on the newest document whenever the document read at the start is not empty, also when `current` was
  already null. So a consent that another command saves in between does not stay in use. [L]
- The session of an expired consent goes to `toEnd` too, and § Ending sessions drops it without a request, as at a renewal (T075). [L]
- After a failed change of step 2 only the ending is left out. The status lines still follow, so that the user sees that the
  consent is still in use. [U]
- With only entries in `mayBeOpen` left the exit code is 0: the app cannot end those sessions, and the line about them is shown. [V]
  (§ Exit codes: `toEnd` is empty)
- `stopped()` is not read after § Start: what has begun is finished, as step 9 of `give` is. [L]

`revoke --forget`:
- The start has the steps 1, 2, 3, 5 (path and key only), 6, 7 and 8. In step 3 an id that is not a bank on this route is refused
  when it does not have the form of an id; whether it is stored is known only in step 7. Both use the message for the bank in
  § Messages. When `bankIds()` fails there, the refusal is `store: <kind>`. [L]
- In step 7 a `stored-invalid` document is not refused, but one that cannot be opened (`storage`) is, with exit code 1. The store
  gives no revision for it, so it cannot be replaced. Known limit; it needs a change to the store. [V] (`src/store/SPEC.md`
  § Consents, "Calls")
- With an empty document it prints `nothing is stored`, saves nothing and gives 0. [U]
- The change replaces the newest document, valid or not, with the tries and errors of "Change". A failure gives `not saved: <kind>`
  and 2. The count is taken from the document that was replaced. [L]
- For a `stored-invalid` document the count is not known. The command writes `the stored consent cannot be read: stored-invalid` on
  `err`, then `removed from the store`, and gives 0. [U]
- It prints no status lines after `removed from the store` and the count. [V] (read from § Output)
- Removing stored data this way was approved in T070 and in ADR 0020 ("Forgetting a bank's document keeps its row and revision"). It
  is no new decision. [V]

Exceptions:
- In the new commands, "a later one gives 2" counts from the first request given to `http` or the first change that was saved. After
  an exception in `status --check` no further bank is checked, and in `revoke` the ending is not tried again: the session stays in
  the store. [L]

Approved text, criteria and tests that change, with the reason:
- CC24 loses the refusal of `status` and `revoke`, because this task builds what was refused. The same goes for the bullet "Until they
  are built" in § Arguments and the row in § Messages. [V]
- CC8 and § Linking get the rule above. CC8 gets stricter; nothing that needed `yes` stops needing it. [V]
- § Status and CC16: the order of ending, check and lines, as above.
- § Invariants, "The command": after a plain `status`, sessions left over from an earlier try can still be open; and the exception
  for `--forget` covers the second rule too. [L]
- § Out of scope and the heading of CC15 to CC20 are split into T077 and T078, and § Purpose gets the new number of tasks. [V]
- The spec phase adds one example for each new rule. Proposed: G16 (the match key that moves), S5 (`status --check` with a session
  left over), S6 (two banks, the first without its credentials secret), R4 (`revoke` with nothing stored) and R5 (`--forget` for a document
  that is not valid). [U]
- `give.refusals.test.ts`: the block "CC24 what is not built yet" loses the list of refused forms.
- `give.properties.test.ts`: `linkChanged` follows the new rule, and the sequences get the new commands.
- `tests/helpers/consent-give.ts`: a run can have any command, the config can have a second bank on this route, and the lists of
  forms get the new lines and lose the refusal. No other check of the file gets weaker.
- The test of SR1 (`src/secret-refs/secret-refs.boundaries.test.ts`) does not change: it allows any file of this module except those
  of T073. [V]

Decided when the task was created:
- There are 10 criteria, so the task is not split. [L]
- Risk is `security`: the task handles session ids, credentials and requests to the aggregator, and removes stored data. [L]
- `allow_deps: false`: only the repository's own modules are needed. `sessionStatus`, `revokeSession` and `bankIds` exist. [V]
- The public API does not change, so the export test of CC1 stays as it is. [V]
- No fact in `data/` changes, and ADR 0020 is followed, not changed. [V]
