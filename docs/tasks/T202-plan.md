# Plan: T202 Docs: the SB1 runbook without the row limit

Sources, read on 2027-01-01: the task file; `src/adapters/sb1/SPEC.md` § Cut lists; `src/consent-command/SPEC.md` § Options of the login, § Options of the reader, § The commands for an SB1 bank, § Details of give;
`src/import-command/SPEC.md` § Banks on the SB1 route; `src/ingest/SPEC.md` § Incomplete answer; `src/alerts/SPEC.md` § Import that fails or stops; the fact `sb1.personal_client.api.login_scope`.

"Runbook" is `docs/runbooks/sb1-personal-client.md`. Line numbers are those of 2027-01-01. Lines of at most 120 characters, short sentences, a SPEC named as `src/<module>/SPEC.md` § <section> as the runbook does now.
Texts in «» are what the searches look for: write them without the «», each on one line.

## Steps (at most 7)
1. Runbook, status lines (3 to 4) and § Before you start (6 to 18). Done when C1 and C2 give what they must.
   - Status: the app can log in, import and check on this route. The checks by hand come before first use. Nothing about unknown facts.
   - Keep the heading «## Before you start». Remove the table and the text below it.
   - Facts: the login and the import read public facts from `data/facts.json`; the lists are in § Options of the login and § Options of the reader of the consent command's SPEC. «None of the needed facts is unknown» on 2027-01-01.
   - When a needed fact is unknown or has a wrong form: `give` refuses with «`fact <id>: <unknown or invalid>`» before it shows an address, with exit code 1. The import writes one line for the bank with the first such id, sends nothing for
     that bank, shows its accounts as «`skipped, bank-problem`» and ends with exit code 2; the other banks are imported. Say that this is about the facts that only this route needs.
   - «No setting replaces a fact»: it changes only in a facts task, with a dated public source.
   - Scope: «`sb1.personal_client.api.login_scope` is `none` [L]». The login takes no scope. This does not mean read-only: «the access is not read-only at the bank; only the app is». The tokens can also be used to transfer money, as § Facts
     says; the app never calls Transfer. So protect the secret and the store accordingly, and see § If a token or the client secret may have leaked.
2. Runbook, § Register and log in, step 5 (51 to 53). Done when C3 gives what it must.
   - After the list of fields: «`max_retries` of at least 2 is advised», with a pointer to § The first import for the reason. The other fields stay.
3. Runbook, § The first import, the last paragraph (84 to 88). Done when C4 gives what it must.
   - Reasons as a short list: `errors` (the bank reported errors), `not-shown` (the list was not shown to be whole), `skipped` (an item could not be read). `errors` and `not-shown` never come together.
   - Keep what holds for all three: what arrived is stored, «the imported day does not move», the exit code is 2, a later fetch tries again. Keep the sentence about the first complete answer on a later day and its pointer.
   - New paragraph on `not-shown`: it «does not say that an item is known to be missing». The app asks once more, for a longer period. When that answer has more items than the first list, the first list is whole. This rests on an assumption:
     «the bank has one limit for all lists of a run [U]». An empty list without errors counts as whole.
   - A quiet account, with few items and none older, «can have `not-shown` for long». Each such fetch gives exit code 2, and the alert "import stopped" «can follow although nothing is missing» (only when alerts are set up,
     [alert-mail.md](alert-mail.md)). Say that `not-shown` in the line tells this apart from another problem. Promise no date or task for a better way.
   - Reason for `adapters.sb1.max_retries` of at least 2: the extra request takes the place of a retry that was not needed, so 2 «leaves room for one retry and the extra request». With 1, one retry is enough to leave the list `not-shown`.
4. Runbook, § Checks by hand (148 to 211). Done when C5 gives what it must.
   - Introduction: «Send no request by hand with a token.» This replaces the same advice in the bullet on the row limit, and now holds for all checks.
   - § Before the login: remove the bullets on `api.login_scope` and on `api.row_limit`. The bullet on the agreement stays.
   - § After some days: new bullet, «Compare one month of a busy account with the bank», where the line of the account had no `incomplete`: is an item missing? After the first push the items can be seen in Actual; no command of the app lists
     them. A missing item means that the assumption about the limit does not hold [U]: stop the schedule, and report the rule only. One month without a gap does not prove the assumption.
5. Read the runbook as a whole against the sources, and run C1 to C7. Done when each gives what it must and `pnpm check` passes, apart from the known sandbox failures.
   - Each command, option, file name, link and anchor in the new and changed text exists.
   - No label is higher than in its source; no text says that the bank's limit is known.
   - At `/end-session`: take "the runbook may say otherwise until T202" out of `docs/STATUS.md`, and T202 out of "Next 3 tasks".

## Files to touch
- `docs/runbooks/sb1-personal-client.md`: the places of steps 1 to 4. The only file of `paths:`.
- The task file (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. No test covers a runbook: each is checked by a search and by the reading of step 5.
- [ ] 1 Status lines and § Before you start, heading kept: met by step 1, checked by C1.
- [ ] 2 What an unknown fact does to `give` and the import; no setting replaces it: met by step 1, checked by C2. Read against `src/consent-command/SPEC.md` § Details of give and `src/import-command/SPEC.md` § One SB1 bank.
- [ ] 3 The meaning of `none`, with the label of the facts file: met by step 1, checked by C2. Read against the notes of the fact.
- [ ] 4 The three reasons, and what `not-shown` means: met by step 3, checked by C4. Read against § What the parser gives.
- [ ] 5 What follows from `not-shown`: met by step 3, checked by C4. Read against `src/ingest/SPEC.md` § Incomplete answer, What follows.
- [ ] 6 `max_retries` of at least 2, with the reason: met by steps 2 and 3, checked by C3 and C4. Read against § Cut lists, Requests.
- [ ] 7 § Checks by hand: met by step 4, checked by C5.
- [ ] 8 No row limit left, and every name, link and anchor exists: met by steps 1 to 5, checked by C1 and C6.
- [ ] 9 No label raised, the limit is an assumption [U]: met by steps 3 to 5, checked by C4 and C6.
- [ ] 10 Placeholders only, only the allowed files, `pnpm check`: met by step 5, checked by C7.

## Risks
- A reader could take `none` for "safe". Mitigation: step 1 says in the same paragraph that the access is not read-only at the bank. [L] (the fact)
- A reader could get used to exit code 2 and miss a real fault. Mitigation: the text says that only the reason `not-shown` is meant, not `errors`, `skipped` or another line. [U]
- Two labels for one fact: `src/consent-command/SPEC.md` § Options of the login still shows `api.login_scope` with [?], while `data/facts.json` and the open questions of the same SPEC have [L]. The task names the facts file, so [L] is used.
  The SPEC is not changed here. [V] (read on 2027-01-01)
- The label in the runbook goes from [?] to [L]. That raises nothing: a facts task did it on 2026-12-31, and the runbook follows. [V]
- The facts that the run of every bank needs refuse the whole import with exit code 1, also on this route. So the text must not say that any unknown fact gives exit code 2. [V] (`src/import-command/SPEC.md` § Which banks, facts and secrets)
- A search can pass while the text around it is wrong. Mitigation: the reading of step 5 and the two reviews. A fixed text that reads badly may change, when the search changes with it and Progress says so.
- In the AI sandbox only, the tests B11 and B14 fail (`docs/STATUS.md`, Known limits), and `format:check` can stop on a placeholder file of the sandbox. Add files by name, never with `git add -A`.

## Open questions
None

## Check commands
- `pnpm check:fast` and `pnpm public:check` after each step; `pnpm check` before `/end-session`. When it stops on a known sandbox failure, run its parts one by one and report each result.
- C1 to C7, from the root of the repository, each line by itself. "Nothing" means no output and exit code 1.

```sh
# C1: nothing; then one line; then the link of the install guide, unchanged
git grep -niE 'row.?limit|two facts|starts no login' -- docs/runbooks/sb1-personal-client.md
git grep -n '^## Before you start$' -- docs/runbooks/sb1-personal-client.md
git grep -nF 'sb1-personal-client.md#before-you-start' -- docs/runbooks/install-linux.md

# C2: each of the six texts, all in § Before you start
git grep -nF -e 'None of the needed facts is unknown' -e 'fact <id>: <unknown or invalid>' -e 'skipped, bank-problem' -e 'No setting replaces a fact' -e 'login_scope` is `none` [L]' -e 'the access is not read-only at the bank; only the app is' -- docs/runbooks/sb1-personal-client.md

# C3: one line, in step 5 of § Register and log in
git grep -nF '`max_retries` of at least 2 is advised' -- docs/runbooks/sb1-personal-client.md

# C4: each of the six texts, all in § The first import; then the three reasons there
git grep -nF -e 'the imported day does not move' -e 'does not say that an item is known to be missing' -e 'the bank has one limit for all lists of a run [U]' -e 'can have `not-shown` for long' -e 'can follow although nothing is missing' -e 'leaves room for one retry and the extra request' -- docs/runbooks/sb1-personal-client.md
git grep -nE '`(errors|not-shown|skipped)`' -- docs/runbooks/sb1-personal-client.md

# C5: both texts below "## Checks by hand"; login_scope only in § Before you start
git grep -n -e '^##* ' -e 'Send no request by hand with a token' -e 'Compare one month of a busy account with the bank' -e 'login_scope' -- docs/runbooks/sb1-personal-client.md

# C6: every link, to follow by hand; then the labels in the changes
git grep -noE '[]][(][^)]*[)]' -- docs/runbooks/sb1-personal-client.md
git diff main -- docs/runbooks/sb1-personal-client.md

# C7: only the runbook, docs/STATUS.md and the files of T202; then both pass, apart from the known sandbox failures
git diff --name-only main
pnpm public:check
pnpm check
```
