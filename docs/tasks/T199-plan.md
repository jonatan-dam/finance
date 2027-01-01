# Plan: T199 Docs: the alert service in the install guide and the alert runbook

Sources: the task file; `src/deployment/SPEC.md` § Files, § Order and failures, § Alerts without mail settings, § Synthetic examples (the eight cases), § Check by hand, § Open questions; `src/alert-command/SPEC.md` § Output to § Exit codes,
§ Starting the command, § Check by hand; the two runbooks as they are on 2027-01-01. Line numbers below are those of that day.

"Guide" is `docs/runbooks/install-linux.md`, "runbook" is `docs/runbooks/alert-mail.md`. Lines of at most 120 characters, short sentences, a link instead of a copied rule.

## Steps (at most 7)
1. Guide, § The instance config and § The secrets. Done when criteria 1 and 2 are met.
   - Config: a new bullet in the list of what the services depend on. `alerts.mail_server`: without it the alert command refuses, and no alert is sent. How to fill it in: [alert-mail.md](alert-mail.md#the-config). Take the
     example out of the copy until the check by hand of the alert command is done (step 2). `alerts.to` is an example too and is replaced.
   - Secrets table: the rows of `store.path_ref` and `store.key_ref` say "all five". New row after them: `alerts.mail_server.password_ref`, alert command, "see alert-mail.md § The secret" (`alert-mail.md#the-secret`). No rule is copied.
   - The sentence below: "All five" are the import, the push, the check, the alert command and the backup.
2. Guide, § Before a timer is turned on. Done when criterion 3 is met.
   - Item 1: the alert command (`../../src/alert-command/SPEC.md#check-by-hand`) between the check and the backup. Add one sentence: this check uses a mail server and a mailbox of your own and sends real mail with invented contents;
     what it needs is in `alert-mail.md#check-by-hand-before-first-use`.
   - New item 7, after the check and before the backup (which becomes 8): the alert command, once: `src/alert-command/main.ts`, link `../../src/alert-command/SPEC.md#starting-the-command`. First make the mail settings and the secret of the
     instance. **With the instance config this can send a real mail.** `alerts: none new` is a good result too, but does not show that the mail settings work. Without mail settings, leave this step out.
3. Guide, § The services and timers. Done when criteria 4 and 5 are met.
   - Opening paragraph: the test config also has the mail settings of the alert check, and the test secrets directory has the test password; they are taken out for H11 only. H12 sends one real mail.
   - Item 1: "the eight files". The `sed` and `grep` commands work on `finance*` and stay as they are.
   - Item 3: "H1 to H12", with H10 last, as the SPEC says. `finance-alert.service` in the `systemctl stop` line, between the check and the backup. After it: remove the test secret with the mail password.
   - Item 4: before `systemctl start finance.target`, say that it runs the import, the push, the check and, as the last one, the alert command, and can send a real mail.
   - Item 5: "Turn on the timer for the import, the push, the check and the alert command, in this order". The alert command has no timer of its own.
   - New short paragraph after item 6, **Without mail settings**: `finance-alert.service` ends with exit code 1 at every start and is shown as failed until its next start; its line in the journal is
     `finance alert: alerts.mail_server is not in the config`. Nothing is sent, and the import, the push, the check and the backup run as before. It ends with the mail settings; no file changes and nothing is turned on for it. Link to
     `../../src/deployment/SPEC.md#without-mail-settings`. Do not offer leaving the file out of the copies: the SPEC says that this was not tried.
4. Guide, § Daily use and § If it fails. Done when criterion 6 is met.
   - "Do the same for the push, the check, the alert command and the backup."
   - Table of exit codes, right for all five commands. 0: done, or nothing to do. 1: refused before the work; for some commands also an unexpected error; for the alert command also a wrong clock, and nothing was sent. 2: something needs
     attention; for the backup: none was written; for the alert command: alerts can have been sent all the same.
   - The list of exact rules gets `../../src/alert-command/SPEC.md#exit-codes`. Add: 0 of the alert command does not mean that all is well, only that there was nothing new to tell or that it was sent.
   - Replace the paragraph "No command sends alerts yet." by: an alert comes by mail when the mail settings are made, `finance.timer` is on and one of the four conditions holds (`alert-mail.md#what-a-mail-says`), once for each alert.
     **Nobody is told when a service fails or a timer is off**, so look at the results yourself now and then, and at the end of each consent (`status`). Keep the sentence about copying and deleting backups.
   - § If it fails: two rows. `finance-alert.service` shown as failed with 1 or 2: its line in the journal and `alert-mail.md#reading-the-result`. `login-refused` in that line: stop `finance.timer` until the password is right
     (`alert-mail.md#why-a-message-was-not-sent`).
5. Guide, § Update the app and § Restore. Done when criterion 7 is met.
   - Update, a paragraph between items 4 and 5, **An installation without `finance-alert.service`**, in this order: (a) copy all eight files again with the placeholders filled in, not only the new one, because `finance.target` and
     `finance-backup.service` changed too. This is § The services and timers, items 1 to 4, first with the test paths, because the new service needs its check by hand too. Leave the start of `finance.target` in item 4 until (b) is done.
     (b) Do the check by hand of the alert command and make the mail settings (`alert-mail.md`). The check by hand comes before the steps H1 to H12, which use its test settings. (c) Only then start `finance.target` once, and turn
     the timers on with items 5 and 6, because item 3 turned them off. The backup of item 2 of this section stays the way back.
   - If that order reads badly, write the same as a numbered list: check by hand of the alert command; copies with test paths and H1 to H12; copies with the instance paths; mail settings of the instance; sequence once; timers. The facts stay.
   - Item 5 stays for every other update.
   - Restore: "both timers, all five services and the planner page", and `finance-alert.service` in the second command, between the check and the backup.
6. Runbook: § Check by hand, § Starting the command, § Why a message was not sent, § What nobody tells you. Done when criteria 8 and 9 are met.
   - Starting: first the normal way. On a machine set up with `install-linux.md`, `finance.target` starts the command after the check, at every planned time of `finance.timer` (link `install-linux.md#the-services-and-timers`). Then, as now, by
     hand and with a scheduler of one's own. Remove the bullet that says that there is no service. Keep the other two bullets; the first one is about a scheduler of one's own. With the instance config a start can send a real mail.
   - After `login-refused`: **stop `finance.timer` until the password is right**: `sudo systemctl stop finance.timer`, or your own scheduler. Every planned start tries again while an alert is due, and a provider can lock the account [L].
     This stops the imports too. To stop only the alerts, take `alerts.mail_server` out of the config instead. A timer that is turned on starts again after a restart of the machine [L]. Afterwards `sudo systemctl start finance.timer`.
   - Check by hand, last sentence: keep the test settings and the test secret until the check of the services (H1 to H12 of `../../src/deployment/SPEC.md#check-by-hand`) is done too, if you do it; then remove the test secret.
   - Nobody tells you: link "Look at its exit code now and then" to `install-linux.md#daily-use`.
7. Read both files as a whole. Done when criteria 10 to 12 are met and the check commands pass.
   - `git grep -niE 'seven|all four|four services|no command sends|no service for it|H1 to H10' -- docs/runbooks/install-linux.md docs/runbooks/alert-mail.md` finds nothing that is out of date. "Four kinds of alerts" is right and stays.
   - Each list of services one by one has all five. Follow each new link: the file exists, and the anchor is an `<a id>` or a heading. Each command, option, field and file name is in the repository or belongs to Linux or systemd.
   - Compare the labels with the SPECs. The two status lines are not changed.

## Files to touch
- `docs/runbooks/install-linux.md`: the sections of steps 1 to 5.
- `docs/runbooks/alert-mail.md`: the four places of step 6.
- The task file (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. No test covers a runbook, so "read" means: compared by hand with the named source, in step 7 and in the two reviews.
- [ ] 1 The table of secrets, with the link for the password: met by step 1, read against the services of `src/deployment/SPEC.md` § Files.
- [ ] 2 The config says that the alert command refuses without `alerts.mail_server`: met by step 1, read against `src/alert-command/SPEC.md` § Order of a command, step 3.
- [ ] 3 The check by hand and the one start by hand, with links and the real mail: met by step 2, read against `src/alert-command/SPEC.md` § Check by hand and § Starting the command.
- [ ] 4 Eight files, all services in each command, the alert command last: met by steps 3 and 5, checked by `git ls-files src/deployment/systemd` (eight files) and by `git grep -n 'finance-check.service' -- docs/runbooks/install-linux.md`, in which each
      line that lists services also has `finance-alert.service`.
- [ ] 5 A machine without mail settings: met by step 3, read against `src/deployment/SPEC.md` § Alerts without mail settings.
- [ ] 6 Daily use, the link and the table of exit codes: met by step 4, read against `src/alert-command/SPEC.md` § Exit codes and § Exit codes of the four other commands.
- [ ] 7 The update from the older files, and the restore: met by step 5, read against `src/deployment/SPEC.md` § Order and failures (last paragraph) and § Check by hand.
- [ ] 8 `finance.target` starts the command, by hand and a scheduler of one's own stay: met by step 6, read against `src/deployment/SPEC.md` § Order and failures and `src/alert-command/SPEC.md` § Starting the command.
- [ ] 9 The timer to stop after a refused login: met by step 6, read against "A refused login" in `src/deployment/SPEC.md` § Alerts without mail settings.
- [ ] 10 No old number, and every command, file, link and anchor exists: met by step 7, checked by its `git grep` and by following each link.
- [ ] 11 Labels and status lines: met by step 7, read against the SPECs and `git diff main`.
- [ ] 12 Placeholders only, and only the allowed files: met by step 7, checked by `git diff --stat main`, `pnpm check` with `public:check` in it, and the security review.

## Risks
- The update of an older installation has many parts, and the guide was never tried [L]. Mitigation: it points to the existing items instead of repeating commands, and the real store is stopped and backed up first (items 1 and 2).
- Following the test steps with the instance mail settings would send mail from test data, or try a wrong password against the real account. Mitigation: the test config and the test secrets directory stay apart from those of the instance.
- Taking the example `alerts.mail_server` out first means that an unfinished installation shows exit code 1 and never contacts the example host. [V] (`src/alert-command/SPEC.md` § Order of a command, read on 2027-01-01)
- That a timer that is turned on starts again after a restart of the machine is in no SPEC. It follows from `WantedBy=timers.target` and keeps the label [L]. Without this sentence, someone could think that `stop` holds for good.
- The SPEC gives the silence after a failed service the label [U]. The guide says it as what the files do today: no file has `OnFailure=` (DP4). It promises nothing about later.
- A text that looks like an address, a host or a secret can stop `public:check` or `secrets:scan`. The new text needs none; rephrase, never work around it.
- In the AI sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail (`docs/STATUS.md`, Known limits), and `format:check` can stop on a placeholder file of the sandbox (T198). Add files by name, never with `git add -A`.

## Open questions
None

## Check commands
- After each step: `pnpm check:fast` and `pnpm public:check`.
- Before `/end-session`: `pnpm check`. When it stops on a known sandbox failure, run its parts one by one and report each result.
