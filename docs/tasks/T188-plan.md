# Plan: T188 Docs: the runbook for the SB1 personal client

Text only. The SPECs are the source; the runbook repeats what the user of the app needs and points at the section for the rest. RB below is `docs/runbooks/sb1-personal-client.md`.

## Steps (at most 7)
1. Start of RB, facts and secret: RB. Done when the status line says that the app has the route, and the parts "Before you start" and "The secret" exist.
   - Status line: the app can log in, import and check on this route, but starts no login while two facts are unknown.
   - "Before you start": `sb1.personal_client.api.login_scope` [?] and `sb1.personal_client.api.row_limit` [?]. While either is unknown `give` refuses with `fact <id>: unknown` before it shows an address, and the import gives
     one line with the first unknown id and sends nothing (exit code 2). This is meant: no scope that only reads is documented, and a cut list could not be noticed. No setting replaces a fact; it changes only in a facts task with a
     dated source.
   - Go through § Facts and § Unknowns line by line against `data/facts.json` (step 7 has the rule for labels). Keep "Never do this on the development machine" word for word.
   - Secret: the form from `src/adapters/sb1/SPEC.md` § Client id and secret, in words only, without an example value. Read `src/secret-refs/SPEC.md` for where the file of `banks[].credentials_ref` is and which rights it needs.
     Keep "Never paste them into a chat, an issue, a commit or a log".
2. Registration and login: RB. Done when the steps go from the portal to `pnpm finance:consent status`.
   - Sources: `src/consent-command/SPEC.md` § The commands for an SB1 bank, § Details of give, § Output, § Messages.
   - Keep the present steps on the portal, the choice of reading only [L] and the agreement [?]. The redirect address is the same text in the portal and in `adapters.sb1.redirect_url`; `adapters.sb1` with its five fields has to be in
     the config, and `banks[].bank_key`, because the fact `sb1.personal_client.api.bank_parameter` names a parameter [L].
   - Then: `pnpm finance:consent give <bank>` in a terminal, address in a browser, hidden paste of the redirect address, one question for each account, the overview, `yes` only for a change that is meant, `pnpm finance:consent status`,
     and removing the browser history entry that holds the code.
   - The four lines before the first question: another currency; without an id; "cannot import, such as credit cards" (an ordinary account listed without an owner is counted here too); errors with the list.
3. First import and balance check: RB. Done when both are parts of their own, the first one before the import is scheduled.
   - Before it: `ingest.fetch.overlap_days` at least 1 and at least the match window (`profiles.<id>.pending_match.window_days`, else `ingest.pending_match_window_days`); better `ingest.pending_stale_after_days` or more
     (`src/ingest/SPEC.md` § Overlap). A profile of its own is simplest to write now, without `balance_check` (`src/reconcile/SPEC.md` § Settings of the SB1 route).
   - One `pnpm finance:import`; a second one at once gives `skipped, not-due` and exit code 0. `incomplete` with `errors`, `row-limit` or `skipped`: what arrived is stored, the imported day stays, exit code 2, the next fetch tries again.
     When the first complete answer comes on a later day than the first import: the settings of `src/ingest/SPEC.md` § Incomplete answer, What it means for the readers.
   - Balance check: `unknown` until `balance_check` is set. The six steps and the table "What was seen" of `src/reconcile/SPEC.md` § Checks by hand before the result is relied on, with `pnpm finance:check --show-amounts`. A synthetic
     profile is not copied; point at § Settings there. Say that the first exit code 2 of a trial says nothing about the records.
4. New login, end of the access, leak: RB. Done when the three parts exist and "If a token or the client secret may have leaked" is still there.
   - New login: at the end that `status` shows (`usable until`, `expired on`), counted from the last login because `sb1.personal_client.refresh_rolls_forward` is [?], or when the bank refuses earlier. The two import lines as in
     `src/import-command/SPEC.md` § Lines and exit codes of the SB1 route: `give`, or `revoke --forget` first. It is unknown whether a new login ends the earlier one [?], so finish it once it has started. No alert is sent before the end yet.
   - Then the steps are those of the login. `status --check` before a `revoke` shows whether the access still works after the counted end.
   - Ending: `status --check`, delete the client in the developer portal [L], then `revoke`. `revoke` only takes the access out of use in the app; the app cannot end it at the bank. After a leak the client is deleted first.
5. The list of checks by hand: RB. Done when every row of the table under "Checks for step 5" is in it, in its group, with its fact id.
   - It opens with the rule: only the rule is reported, never the data, and never in this repository. After that the two questions of roadmap G10: pending items (`sb1.personal_client.pending_transactions`) and renewal without a login
     (`sb1.personal_client.refresh_rolls_forward`), each with the group in which it can be answered. Then the five groups.
   - Before the sign of money out: the text of open question 1.
6. References: `docs/runbooks/consent-renewal.md`, `docs/runbooks/README.md`, `src/adapters/sb1/SPEC.md`, `src/consent-command/SPEC.md`. Done when `git diff` shows one new sentence, one changed row and one changed line in each SPEC.
   - `consent-renewal.md`: under "When", one sentence that points at the part on a new login in RB, for banks with the adapter `sb1`.
   - README row: also the login and the first import.
   - The two `Follow-up task:` lines about the runbook become entries that end in "done by T188", in the form of `src/loan-command/SPEC.md` § Out of scope. No other line of the SPECs changes, also not other finished `Follow-up task:` lines.
7. Read RB once against the SPECs and the facts, then the full check: all files. Done when `pnpm check` passes, apart from B11 and B14 in the AI sandbox.
   - Labels: every statement about the bank has the label of its fact in `data/facts.json` on that day. A fact with label [V] whose value says "not stated" gives [?] for the part that is not stated. Without a fact, a label stays only when
     `docs/facts-log.md` has a dated source for it; else it is lowered. None is raised.
   - Every command, line and setting that RB quotes is looked up once in the SPEC (or by `grep` in `src/`).

## Checks for step 5

Ids start with `sb1.personal_client.`. "–" means that no fact id exists; the runbook then names none.

| Group | Check | Fact id |
|---|---|---|
| before the login | a scope that only reads | `api.login_scope` |
| before the login | which row limit the API accepts and really applies; a server that cuts lower without saying so is not noticed | `api.row_limit` |
| before the login | in the agreement: automatic calls without the user; whether the quota is counted for each client | `api.request_limits` |
| at the first login | if the exchange is refused: the field `state` is the first thing to look at (a task of its own) | `api.login_request` |
| at the first login | whether an ordinary account is counted as one that cannot be imported (no `owner`) | `api.account_fields` |
| at the first login | whether the line about errors with the list comes although only credit cards are concerned | – |
| before the first import | the sign of money out, first of all; then that of a debt in a balance | `api.amount_format`, `api.balance_fields` |
| before the first import | whether an account's key stays the same after a refresh. Each import refreshes, so `account-not-listed` or `client-error` right after a login shows a change | `api.account_id_stable` |
| before the first import | what `nonUniqueId` is and whether it stays the same | `api.non_unique_id` |
| before the first import | the currency of `amount` for a purchase in another one; an amount with an exponent | `api.amount_format` |
| before the first import | how far back the history goes, and whether both days of a window are included | `api.transaction_pages` |
| before the first import | whether a credit card's key works for transactions (cards stay left out until then) | `api.card_transactions` |
| after some days | whether pending items come, and all of them; other values of `bookingStatus` | `pending_transactions` |
| after some days | whether `date` changes at the booking or later, and how long a purchase takes to be listed and booked (then `overlap_days` and the match window) | – |
| after some days | whether answers always carry `errors` about credit cards only, so that each is `incomplete` | – |
| after some days | the trial of the balance check: which balance is the booked one, pending items, lags | `api.balance_fields` |
| after some days | only if it happens: `rate-limited`, and whether `busy` after a crash lasts too long (at most 11 minutes) [U] | `api.request_limits` for the first |
| at a renewal | `status --check` after the counted end: does the access still work | `refresh_rolls_forward` |
| at a renewal | whether the new login ended the earlier one; never use a replaced token again on purpose | `api.new_login_effect` |
| at a renewal | whether the accounts keep their keys after a new login | `api.account_id_stable` |
| at a renewal | only if it happens: whether the old refresh token works after a lost answer; a store from a backup can need a new login [L] | `api.token_answer` |
| at a renewal | how the access is ended at the bank | `api.revocation` |

## Files to touch
- `docs/runbooks/sb1-personal-client.md`: rewritten as in steps 1 to 5
- `docs/runbooks/consent-renewal.md`: one sentence
- `docs/runbooks/README.md`: one row
- `src/adapters/sb1/SPEC.md`: the line about the runbook in § Out of scope
- `src/consent-command/SPEC.md`: the line about the runbook in § Out of scope of this section (§ Login on the SB1 route)
- `docs/STATUS.md` and the task file: by `/end-session`

## Acceptance criteria
- [ ] Status line, and the facts that must be known first: met by step 1, checked by reading and `grep -n "not built" docs/runbooks/sb1-personal-client.md` (nothing)
- [ ] Form of the secret, no value: met by step 1, checked by reading and `pnpm check` (secrets, public:check)
- [ ] Steps of the login, `adapters.sb1`, lines about accounts: met by step 2, checked against § Details of give and § Output
- [ ] First import as a part of its own: met by step 3, checked against `src/import-command/SPEC.md` § Lines and exit codes of the SB1 route and `src/ingest/SPEC.md` § Overlap
- [ ] Balance check: met by step 3, checked against `src/reconcile/SPEC.md` § Balance check on the SB1 route
- [ ] New login: met by step 4, checked against the two lines in `src/import-command/SPEC.md` and `status --check` in `src/consent-command/SPEC.md`
- [ ] Ending the access, and the part on a leak: met by step 4, checked by reading and the fact `sb1.personal_client.api.revocation`
- [ ] One list of checks in five groups, with fact ids: met by step 5, checked row by row against the table above and the four sections of open questions
- [ ] The two questions of G10 first, the sign first before the first import, only the rule reported: met by step 5, checked by reading
- [ ] Labels as in `data/facts.json`: met by steps 1 and 7, checked statement by statement
- [ ] `consent-renewal.md`, README and the two SPEC lines: met by step 6, checked by `git diff main -- docs/runbooks src`
- [ ] "Never do this on the development machine" stays, no private data, only the allowed files: met by steps 1 and 7, checked by `git diff --stat main` and `pnpm check`

## Risks
- The task says that the row limit is needed before anything is fetched. By the SPEC it stops `give` too, so neither fact can be missing at a login. The SPEC holds: the runbook says so, and the difference is in the task's Decisions. [V]
  (`src/consent-command/SPEC.md` § Details of give and § Open questions of this section, read 2026-12-30)
- The row limit may be findable only by a request after a login [L] (note of the fact), and the app allows no login before it is known. The runbook calls it unknown and gives no way around it: no request by hand with a token.
- The text can become longer than anyone reads. Mitigation: steps and lines only, reasons by a pointer to the SPEC; about 200 lines at most.
- The runbook could suggest that a certain person uses this bank. Mitigation: "the user of the app" everywhere, `<bank>` in commands, no example of a result.
- The checks by hand cannot be done in this task. They are for the user of the app, before first use.
- `docs/runbooks/enable-banking-app.md` is out of date too, but it is not in `paths:`; it is already a follow-up in `docs/STATUS.md`.

## Open questions
1. The SPEC wants the sign of money out to be checked before the first import, but no command shows an amount of an answer before or right after an import, and the portal does not state the sign (fact `sb1.personal_client.api.amount_format`).
   What does the runbook say? Recommended [U]: it stays the first check before the first import, in the portal or by asking the bank. If the rule cannot be found that way, it is unknown [?], and the user of the app can wait, or treat the
   first import as a trial: `pnpm finance:backup` before it, no `pnpm finance:push` and no schedule until the trial of the balance check is right (a gap of twice each change means a wrong sign). If the sign was wrong, the store is restored from
   that backup, the profile is corrected, and a new login may be needed [L]. The implementer checks the restore steps in `src/backup-command/SPEC.md` § Restore command and points there. The runbook also says that `equal` alone does not
   prove the signs.
2. "Never in this repository" in the criterion: does it also forbid to record a rule as a fact? Recommended [U]: the runbook repeats the words of the criterion, and says that a fact changes only in a facts task, with a dated public source.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
