# Plan: T199 Docs: the alert service in the install guide and the alert runbook

Sources: the task file; `src/deployment/SPEC.md` § Files, § Order and failures, § Alerts without mail settings, § Synthetic examples (the eight cases), § Check by hand, § Open questions; `src/alert-command/SPEC.md` § Output to § Exit codes,
§ Starting the command, § Check by hand; the two runbooks as they are on 2027-01-01. Line numbers below are those of that day.

"Guide" is `docs/runbooks/install-linux.md`, "runbook" is `docs/runbooks/alert-mail.md`. Lines of at most 120 characters, short sentences, a link instead of a copied rule. Table rows and the commands in code blocks may be longer.

**Fixed texts.** No test covers a runbook, so each criterion is checked by a search (C1 to C12 under Check commands). Texts in «» below are what the searches look for: write them exactly so, without the «», and each on one line.

## Steps (at most 7)
1. Guide, § The instance config and § The secrets. Done when C1 and C2 give what they must.
   - Config: a new bullet in the list of what the services depend on, whose first line is
     «- `alerts.mail_server`: without it the alert command refuses ([how to fill it in](alert-mail.md#the-config)),». It goes on: and no alert is sent. Take the example out of the copy until the check by hand of the alert command is done
     (step 2). `alerts.to` is an example too and is replaced.
   - Secrets table: the rows of `store.path_ref` and `store.key_ref` say «all five». New row after them:
     «| `alerts.mail_server.password_ref` | alert command | see [alert-mail.md § The secret](alert-mail.md#the-secret) |». No rule is copied.
   - The sentence below: «"All five" are the import, the push, the check, the alert command and the backup.»
2. Guide, § Before a timer is turned on. Done when C3 gives what it must.
   - Item 1: the alert command («../../src/alert-command/SPEC.md#check-by-hand») between the check and the backup. Add one sentence: this check uses a mail server and a mailbox of your own and sends real mail with invented contents;
     what it needs is in `alert-mail.md#check-by-hand-before-first-use`.
   - New item 7, after the check and before the backup (which becomes 8): the alert command, once: «src/alert-command/main.ts», link «../../src/alert-command/SPEC.md#starting-the-command». First make the mail settings and the secret of the
     instance. **With the instance config this «can send a real mail».** `alerts: none new` is a good result too, but does not show that the mail settings work. Without mail settings, leave this step out.
3. Guide, § The services and timers. Done when C4 and C5 give what they must; the line of § Restore in C4 follows in step 5.
   - Opening paragraph: the test config also has the mail settings of the alert check, and the test secrets directory has the test password; they are taken out for H11 only. H12 sends one real mail.
   - Item 1: «the eight files». The `sed` and `grep` commands work on `finance*` and stay as they are.
   - Item 3: «H1 to H12», with H10 last, as the SPEC says. `finance-alert.service` in the `systemctl stop` line, between the check and the backup; that command stays on one line. After it: remove the test secret with the mail password.
   - Item 4: before `systemctl start finance.target`, say that it runs the import, the push, the check and, «as the last one, the alert command», and that it «can send a real mail».
   - Item 5: "Turn on the timer for the import, the push, «the check and the alert command», in this order". The alert command has no timer of its own.
   - New short paragraph after item 6, **Without mail settings**: `finance-alert.service` ends with «exit code 1 at every start» and is shown as failed until its next start; its line in the journal is
     «finance alert: alerts.mail_server is not in the config». Nothing is sent, and the import, the push, the check and the backup «run as before». It ends with the mail settings; no file changes and nothing is turned on for it. Link to
     «../../src/deployment/SPEC.md#without-mail-settings». Do not offer leaving the file out of the copies: the SPEC says that this was not tried.
4. Guide, § Daily use and § If it fails. Done when C6 gives what it must.
   - "Do the same for the push, the check, the alert command and the backup."
   - Table of exit codes, right for all five commands. 0: done, or nothing to do. 1: refused before the work; for some commands also an unexpected error; for the alert command also a wrong clock, and nothing was sent. 2: something needs
     attention; for the backup: none was written; for the alert command: alerts can have been sent all the same. One line for each row, and rows 1 and 2 hold the words «the alert command».
   - The list of exact rules gets «../../src/alert-command/SPEC.md#exit-codes». Add: 0 of the alert command does not mean that all is well, only that there was nothing new to tell or that it was sent.
   - Replace the paragraph "No command sends alerts yet." by: an alert comes by mail when the mail settings are made, `finance.timer` is on and one of the four conditions holds («alert-mail.md#what-a-mail-says»), once for each alert.
     «**Nobody is told when a service fails or a timer is off**», so «look at the results yourself» now and then, and at the end of each consent (`status`). Keep the sentence about copying and deleting backups.
   - § If it fails: two rows. `finance-alert.service` shown as failed with 1 or 2: its line in the journal and `alert-mail.md#reading-the-result`. `login-refused` in that line: stop `finance.timer` until the password is right
     (`alert-mail.md#why-a-message-was-not-sent`).
5. Guide, § Update the app and § Restore. Done when C7 gives what it must and C4 too, for the whole guide.
   - Update, between items 4 and 5: «**An installation without `finance-alert.service`**» and why it takes more than one new file: `finance.target` and `finance-backup.service` changed too. Then a list in this order, which points to the
     existing items instead of repeating commands:
     - Note your own drop-ins, which are the directories `/etc/systemd/system/finance*.d`, because item 3 of § The services and timers removes them.
     - Do the check by hand of the alert command (`alert-mail.md#check-by-hand-before-first-use`).
     - «Copy all eight files again» with the placeholders filled in, first with the test paths, and do H1 to H12: items 1 to 3 of § The services and timers. Then once more with the instance paths: item 4, without the start of `finance.target`.
     - Put your own drop-ins back, and run `sudo systemctl daemon-reload`.
     - «Make the mail settings» of the instance: the config and the secret (`alert-mail.md#the-config`, `alert-mail.md#the-secret`).
     - «Only then start the timers»: first `finance.target` once, as in item 4, then items 5 and 6, because item 3 turned the timers off. The backup of item 2 of this section stays the way back.
   - Item 5 stays for every other update.
   - Restore: "both timers, «all five services» and the planner page", and `finance-alert.service` in the second command, between the check and the backup; the command stays on one line.
6. Runbook: § Check by hand, § Starting the command, § Why a message was not sent, § What nobody tells you. Done when C8 and C9 give what they must.
   - Starting: first the normal way. On a machine set up with `install-linux.md`, «finance.target» starts the command «after the check», at every planned time of `finance.timer` (link «install-linux.md#the-services-and-timers»). Then, as
     now, by hand («pnpm finance:alert») and with a «scheduler of your own». Remove the bullet that says that there is no service. Keep the other two bullets; the first one is about a scheduler of one's own. With the instance config a
     start can send a real mail.
   - After `login-refused`: **stop `finance.timer` until the password is right**: «sudo systemctl stop finance.timer», or your own scheduler. Reason, with these words on one line: every «planned start tries again while an alert is due», and a
     provider can lock the account [L]. This stops the imports too. To stop only the alerts, take `alerts.mail_server` out of the config instead. A timer that is turned on starts again after a restart of the machine [L]. Afterwards
     «sudo systemctl start finance.timer».
   - Check by hand, last sentence: keep the test settings and the test secret until the check of the services (H1 to H12 of `../../src/deployment/SPEC.md#check-by-hand`) is done too, if you do it; then remove the test secret.
   - Nobody tells you: link "Look at its exit code now and then" to `install-linux.md#daily-use`.
7. Read both files as a whole, and run C1 to C12 again. Done when each gives what it must and the other check commands pass.
   - Each list of services one by one has all five. Follow each link that is new in C10: the file exists, and the anchor is an `<a id>` or a heading. Each command, option, field and file name is in the repository or belongs to Linux or systemd.
   - Compare the labels with the SPECs. The two status lines are not changed.
   - A search shows that a text is there, not that it is right. So compare each section with its source in the criteria below.

## Files to touch
- `docs/runbooks/install-linux.md`: the sections of steps 1 to 5.
- `docs/runbooks/alert-mail.md`: the four places of step 6.
- The task file (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. C1 to C12 are the commands with the same number under Check commands. "Read" is the comparison by hand beside it, in step 7 and in the two reviews.
- [ ] 1 The table of secrets, with the link for the password: met by step 1, checked by C1. Read against the services of `src/deployment/SPEC.md` § Files.
- [ ] 2 The config says that the alert command refuses without `alerts.mail_server`: met by step 1, checked by C2. Read against `src/alert-command/SPEC.md` § Order of a command, step 3.
- [ ] 3 The check by hand and the one start by hand, with links and the real mail: met by step 2, checked by C3. Read against `src/alert-command/SPEC.md` § Check by hand and § Starting the command.
- [ ] 4 Eight files, all services in each command, the alert command last: met by steps 3 and 5, checked by C4. Read against `src/deployment/SPEC.md` § Files and § Order and failures.
- [ ] 5 A machine without mail settings: met by step 3, checked by C5. Read against `src/deployment/SPEC.md` § Alerts without mail settings.
- [ ] 6 Daily use, the link and the table of exit codes: met by step 4, checked by C6. Read against `src/alert-command/SPEC.md` § Exit codes and § Exit codes of the four other commands.
- [ ] 7 The update from the older files, and the restore: met by step 5, checked by C7 and by C4 for the command of § Restore. Read against `src/deployment/SPEC.md` § Order and failures (last paragraph) and § Check by hand.
- [ ] 8 `finance.target` starts the command, by hand and a scheduler of one's own stay: met by step 6, checked by C8. Read against `src/deployment/SPEC.md` § Order and failures and `src/alert-command/SPEC.md` § Starting the command.
- [ ] 9 The timer to stop after a refused login: met by step 6, checked by C9. Read against "A refused login" in `src/deployment/SPEC.md` § Alerts without mail settings.
- [ ] 10 No old number, and every command, file, link and anchor exists: met by step 7, checked by C10 and by following each new link.
- [ ] 11 Labels and status lines: met by step 7, checked by C11. Read against the SPECs.
- [ ] 12 Placeholders only, and only the allowed files: met by step 7, checked by C12. Read in the security review.

## Risks
- The update of an older installation has many parts, and the guide was never tried [L]. Mitigation: it points to the existing items instead of repeating commands, and the real store is stopped and backed up first (items 1 and 2).
- The cleaning up in item 3 of § The services and timers removes every drop-in, also those of an installation that is in use. Mitigation: step 5 notes them first and puts them back. [V] (read in the guide on 2027-01-01)
- Following the test steps with the instance mail settings would send mail from test data, or try a wrong password against the real account. Mitigation: the test config and the test secrets directory stay apart from those of the instance.
- Taking the example `alerts.mail_server` out first means that an unfinished installation shows exit code 1 and never contacts the example host. [V] (`src/alert-command/SPEC.md` § Order of a command, read on 2027-01-01)
- That a timer that is turned on starts again after a restart of the machine is in no SPEC. It follows from `WantedBy=timers.target` and keeps the label [L]. Without this sentence, someone could think that `stop` holds for good.
- The SPEC gives the silence after a failed service the label [U]. The guide says it as what the files do today: no file has `OnFailure=` (DP4). It promises nothing about later.
- A search can pass while the text around it is wrong. Mitigation: the reading beside each one. A fixed text that reads badly may change, when the search changes with it and Progress says so.
- A text that looks like an address, a host or a secret can stop `public:check` or `secrets:scan`. The new text needs none; rephrase, never work around it.
- In the AI sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail (`docs/STATUS.md`, Known limits), and `format:check` can stop on a placeholder file of the sandbox (T198). Add files by name, never with `git add -A`.

## Open questions
None

## Check commands
- After each step: `pnpm check:fast` and `pnpm public:check`.
- Before `/end-session`: `pnpm check`. When it stops on a known sandbox failure, run its parts one by one and report each result.
- C1 to C12, from the root of the repository. Run each line by itself: a session without a person can refuse a longer chain. They search the files as they are on disk. "Nothing" means no output, and exit code 1 of `git grep`.

```sh
# C1: one line, the new row; then at least four lines: the two store rows, the sentence, and § Restore (step 5); then one line
git grep -nF -e 'alerts.mail_server.password_ref' --and -e '(alert-mail.md#the-secret)' -- docs/runbooks/install-linux.md
git grep -niF 'all five' -- docs/runbooks/install-linux.md
git grep -nF '"All five" are the import, the push, the check, the alert command and the backup.' -- docs/runbooks/install-linux.md

# C2: one line, and its number lies in § The instance config (the second command shows where that section ends)
git grep -nF -e 'alerts.mail_server' --and -e 'refuses' --and -e '(alert-mail.md#the-config)' -- docs/runbooks/install-linux.md
git grep -n '^## ' -- docs/runbooks/install-linux.md

# C3: below "## Before a timer is turned on" and above the next heading: both links, main.ts, and "can send a real mail"
git grep -n -e '^## ' -e 'alert-command/SPEC.md#check-by-hand' -e 'alert-command/SPEC.md#starting-the-command' -e 'src/alert-command/main.ts' -e 'can send a real mail' -- docs/runbooks/install-linux.md

# C4: eight files; then one line; then nothing (no command names the check and the backup without the alert command);
# then two lines, in § The services and timers and § Restore; then the texts about the sequence and about its timer
git ls-files src/deployment/systemd
git grep -nF 'the eight files' -- docs/runbooks/install-linux.md
git grep -nF -e 'finance-check.service' --and -e 'finance-backup.service' --and --not -e 'finance-alert.service' -- docs/runbooks/install-linux.md
git grep -nF -e 'systemctl stop finance-import.service' --and -e 'finance-alert.service' -- docs/runbooks/install-linux.md
git grep -nF -e 'as the last one, the alert command' -e 'the check and the alert command' -- docs/runbooks/install-linux.md

# C5: each of the four texts, in the paragraph "Without mail settings"
git grep -nF -e 'finance alert: alerts.mail_server is not in the config' -e 'exit code 1 at every start' -e 'run as before' -e 'deployment/SPEC.md#without-mail-settings' -- docs/runbooks/install-linux.md

# C6: nothing; then each of the four texts, in § Daily use; then three rows, of which 1 and 2 name the alert command
git grep -niF 'no command sends alerts' -- docs/runbooks/install-linux.md
git grep -nF -e 'Nobody is told when a service fails or a timer is off' -e 'look at the results yourself' -e 'alert-mail.md#what-a-mail-says' -e 'alert-command/SPEC.md#exit-codes' -- docs/runbooks/install-linux.md
git grep -nE '^\| [012] \|' -- docs/runbooks/install-linux.md

# C7: below "## Update the app", in this order: the title, the copies, the mail settings, the timers; below "## Restore": all five services
git grep -n -e '^## ' -e 'An installation without' -e 'Copy all eight files again' -e 'Make the mail settings' -e 'Only then start the timers' -e 'all five services' -- docs/runbooks/install-linux.md

# C8: nothing; then, below "## Starting the command" and above the next heading, each of the five texts
git grep -niE 'no service for (it|the command)' -- docs/runbooks/alert-mail.md
git grep -n -e '^## ' -e 'finance.target' -e 'after the check' -e 'install-linux.md#the-services-and-timers' -e 'pnpm finance:alert' -e 'scheduler of your own' -- docs/runbooks/alert-mail.md

# C9: below "### Why a message was not sent": both commands and the reason; then nothing
git grep -n -e '^##* ' -e 'systemctl stop finance.timer' -e 'systemctl start finance.timer' -e 'planned start tries again while an alert is due' -- docs/runbooks/alert-mail.md
git grep -nF 'stop the scheduler until' -- docs/runbooks/alert-mail.md

# C10: nothing; then every link with its anchor; then the anchors of the new links in the two SPECs (five lines) and in the two files
git grep -niE 'seven|all four|four services|no command sends|no service for it|H1 to H10' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md
git grep -noE '[]][(][^)]*[)]' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md
git grep -n -e 'id="exit-codes"' -e 'id="check-by-hand"' -e 'id="starting-the-command"' -e 'id="without-mail-settings"' -e '^## Check by hand' -- src/alert-command/SPEC.md src/deployment/SPEC.md
git grep -n '^##* ' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md

# C11: nothing, as today: neither file has a [V]; then the two status lines, word for word as on main; then read the labels in the changes
git grep -nF '[V' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md
git grep -n '^Status: nobody has tried' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md
git diff main -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md

# C12: only the two runbooks, docs/STATUS.md and the files of T199; then both pass, apart from the known sandbox failures
git diff --name-only main
pnpm public:check
pnpm check
```

Most of these searches were run on the unchanged files on 2027-01-01 [V]. Those for out-of-date text find the lines to repair: eight for the first one of C10, two for the third one of C4, one for the first one of C8. Those for the new links of C1 to C3 find
nothing yet.
