# Plan: T205 Docs: the order of the accounts in the SB1 runbook

Sources, read on 2027-01-01: the task file; `src/ingest/SPEC.md` § Numbers of other accounts, § Fetching an account, § Order of a run; `src/adapters/sb1/SPEC.md` § Cut lists;
`src/import-command/SPEC.md` § Banks on the SB1 route; `src/ingest/sb1-route.ts`, which does what the SPEC says.

"Runbook" is `docs/runbooks/sb1-personal-client.md`. Line numbers are those of 2027-01-01. Lines of at most 120 characters, short sentences, a SPEC named as `src/<module>/SPEC.md` § <section> as the runbook does now.
Texts in «» are what the searches look for: write them without the «», each on one line.

## Steps (at most 7)
1. Runbook, § The first import, the numbered list (81 to 88): a new item before "Run `pnpm finance:import`". Done when C1 gives what it must.
   - Advice: in `accounts` of the config, «put the account with the most transactions first among the accounts of its bank».
   - Reason: the app «compares a list only with the answers for accounts that came before it in the same run». Point to the text on `not-shown` below for when it helps.
   - «Moving an account in the list loses nothing»: stored data is found by account id. The order counts within one bank only.
   - The two items after it become 4 and 5. No text refers to them by number.
2. Runbook, § The first import, the paragraph on what `not-shown` means (100 to 102). Done when C2 gives what it must.
   - Keep that the app can ask once more for a longer period, and that an empty list without errors counts as whole.
   - Add the second way: a list «with all its items within three days in a row» is also whole when an earlier account of the bank got an answer with more items in the same run. It helps no other list.
   - The assumption: «the bank has one limit for all lists of a run, whatever the account [U]». If this is wrong, a list with all its items within three days in a row «can count as complete although it was cut».
3. Runbook, § The first import, the paragraph on an account with few items (104 to 106), and a new one on the rate limit after it. Done when C3 gives what it must.
   - Replace the first sentence. Some accounts «can still stay `not-shown`», when the longer period has no more items than the list. As a short list: the only account of a bank; one that no busier account of the bank comes before; one whose
     items are spread over more than three days in a row, whatever the order.
   - Keep what follows from it: exit code 2 at each such fetch, the alert "import stopped" that can follow although nothing is missing, with its link, and that this holds for `not-shown` only.
   - New paragraph: when the bank answers the extra request with 429 (too many requests), the account itself «keeps what arrived», with `not-shown`. The later accounts of the bank «are not asked for in that run» and show `rate-limited`.
     They are tried again after the pause, at a later sync time.
   - The paragraph on `adapters.sb1.max_retries` (108 to 109) stays as it is.
   - Promise no date or task for a better way.
4. Runbook, § Checks by hand, § After some days, the bullet on the comparison (218 to 221). Done when C4 gives what it must.
   - Keep the comparison of a busy account. Add: «Do the same for an account with few items» whose line had no `incomplete`. An item missing there can mean that the accounts have limits of their own [U].
   - What to do about a missing item (stop the schedule, report the rule only) holds for both, and so does the sentence that one month without a gap proves nothing.
5. Read the runbook as a whole against the sources, and run C1 to C6. Done when each gives what it must and `pnpm check` passes, apart from the known sandbox failures.
   - No text says or implies that a quiet account always stays `not-shown`, or that the order always helps.
   - Each command, option, file name, link and anchor in the new and changed text exists. No label is higher than in its source.
   - At `/end-session`: T205 out of "Next 3 tasks" in `docs/STATUS.md`. The check by hand under "Waiting on the owner" stays.

## Files to touch
- `docs/runbooks/sb1-personal-client.md`: the places of steps 1 to 4. The only file of `paths:`.
- The task file (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
In the order of the task file. No test covers a runbook: each is checked by a search and by the reading of step 5.
- [ ] 1 The advice on the order, with its reason: met by step 1, checked by C1. Read against § Numbers of other accounts, The order of the accounts.
- [ ] 2 Moving an account loses nothing, and the order counts within one bank only: met by step 1, checked by C1.
- [ ] 3 When it helps: met by step 2, checked by C2. Read against `src/adapters/sb1/SPEC.md` § Cut lists, Assessment ("Close").
- [ ] 4 Which accounts can still stay `not-shown`, and what follows: met by step 3, checked by C3.
- [ ] 5 A 429 to the extra request: met by step 3, checked by C3. Read against § Numbers of other accounts, The error of the extra request.
- [ ] 6 The assumption for all accounts, and what happens if it is wrong: met by step 2, checked by C2. Read against the same section, If the accounts do not have one limit.
- [ ] 7 The comparison for an account with few items: met by step 4, checked by C4.
- [ ] 8 Nothing says that a quiet account always stays `not-shown`; the heading and every name, link and anchor exist: met by steps 3 and 5, checked by C3 and C5.
- [ ] 9 No label raised, placeholders only: met by step 5, checked by C5 (the diff).
- [ ] 10 Only the allowed files, and `pnpm check`: met by step 5, checked by C6.

## Risks
- A reader could take the order as a repair for every list. Mitigation: step 2 says which lists it helps, and step 3 which accounts can stay `not-shown`. [V] (the SPEC, read on 2027-01-01)
- A reader could take `not-shown` as harmless. A busy account whose longer period has no more items than the list may really have been cut. Mitigation: the text keeps that transactions can be missing, and says "can follow although
  nothing is missing", never that nothing is missing. [U]
- With the advice more lists count as complete, and that rests on the assumption alone. Mitigation: steps 2 and 4 say what can go wrong and ask for the comparison by hand. [U]
- "Three days in a row" means that the last day is at most 2 days after the first. Days without an item in between count too. Mitigation: no other wording, such as "three days with items". [V] (the SPEC)
- "Show `rate-limited`" holds for a later account that is due and linked. One that is not due says `not-due`, and a start before the pause has ended says `paused`. Mitigation: the text speaks of accounts that would have been asked for. [V] (the SPEC)
- A search can pass while the text around it is wrong. Mitigation: the reading of step 5 and the two reviews. A fixed text that reads badly may change, when the search changes with it and Progress says so.
- In the AI sandbox only, the tests B11 and B14 fail (`docs/STATUS.md`, Known limits), and `format:check` can stop on a placeholder file of the sandbox. Add files by name, never with `git add -A`.

## Open questions
None

## Check commands
- `pnpm check:fast` and `pnpm public:check` after each step; `pnpm check` before `/end-session`. When it stops on a known sandbox failure, run its parts one by one and report each result.
- C1 to C6, from the root of the repository, each line by itself. "Nothing" means no output and exit code 1.

```sh
# C1: each of the three texts, all in the numbered list of § The first import
git grep -nF -e 'put the account with the most transactions first among the accounts of its bank' -e 'compares a list only with the answers for accounts that came before it in the same run' -e 'Moving an account in the list loses nothing' -- docs/runbooks/sb1-personal-client.md

# C2: each of the three texts, all in § The first import
git grep -nF -e 'with all its items within three days in a row' -e 'the bank has one limit for all lists of a run, whatever the account [U]' -e 'can count as complete although it was cut' -- docs/runbooks/sb1-personal-client.md

# C3: nothing; then each of the four texts, all in § The first import
git grep -nF -e 'An account with few items and none older' -e 'can have `not-shown` for long' -- docs/runbooks/sb1-personal-client.md
git grep -nF -e 'can still stay `not-shown`' -e 'can follow although nothing is missing' -e 'keeps what arrived' -e 'are not asked for in that run' -- docs/runbooks/sb1-personal-client.md

# C4: both texts, in § After some days
git grep -nF -e 'Compare one month of a busy account with the bank' -e 'Do the same for an account with few items' -- docs/runbooks/sb1-personal-client.md

# C5: one line; then every link, to follow by hand; then the labels and values in the changes
git grep -n '^## Before you start$' -- docs/runbooks/sb1-personal-client.md
git grep -noE '[]][(][^)]*[)]' -- docs/runbooks/sb1-personal-client.md
git diff main -- docs/runbooks/sb1-personal-client.md

# C6: only the runbook, docs/STATUS.md and the files of T205; then both pass, apart from the known sandbox failures
git diff --name-only main
pnpm public:check
pnpm check
```
