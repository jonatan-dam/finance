---
id: T199
title: "Docs: the alert service in the install guide and the alert runbook"
module: deployment
type: chore
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T194, T198]
paths:
  - docs/runbooks/install-linux.md
  - docs/runbooks/alert-mail.md
created: 2027-01-01
source: roadmap G7
---
## Goal
The install guide takes the user of the app to a machine that also sends the alerts without a person, with the service of T198. Today `docs/runbooks/install-linux.md` says that no command sends alerts, its table of secrets lacks the mail
password, and it counts seven files and four services. `docs/runbooks/alert-mail.md` says that the repository has no service for the command. This task corrects both by `src/deployment/SPEC.md` and `src/alert-command/SPEC.md`.
Documentation only: no rule, code, service file or SPEC changes.

Not in this task:
- The other runbooks. They say that an alert comes only when the mail settings are made and the command is started, which stays true.
- `README.md` and any SPEC.
- The checks by hand themselves. The user of the app does them.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] In `docs/runbooks/install-linux.md` the table of § The secrets has a row for `alerts.mail_server.password_ref`, needed by the alert command, and the rows of `store.path_ref` and `store.key_ref` and the sentence below the table
      name the alert command too. What the file holds is a link to `docs/runbooks/alert-mail.md` § The secret, not a copy of its rules.
- [ ] § The instance config of that guide says that the alert command refuses without `alerts.mail_server`, and links to `docs/runbooks/alert-mail.md`.
- [ ] § Before a timer is turned on has the check by hand of the alert command among the checks, and the alert command once by hand as the step after the check command, each with a link to its SPEC section. The guide says that this step
      with the instance config can send a real mail.
- [ ] § The services and timers has the number of files of `src/deployment/SPEC.md` § Files. Every command there that stops or names the services one by one includes `finance-alert.service`, and the text about the sequence and its
      timer names the alert command as the last one.
- [ ] The guide says what a machine without mail settings shows, by the SPEC: the exit code of the alert service at every start, and that the other commands run as before.
- [ ] § Daily use no longer says that no command sends alerts. It says when an alert is sent, and that nobody is told when a service fails or a timer is off, so the user of the app still looks at the results now and then. The
      list of exact exit codes has a link for the alert command, and the table of exit codes is right for it.
- [ ] § Update the app says what someone does who installed the older files: copy the files again with the placeholders filled in, make the mail settings, and only then start the timers. § Restore stops the alert service too.
- [ ] `docs/runbooks/alert-mail.md` § Starting the command says that `finance.target` starts the command after the check on a machine set up with the install guide, and links to it. It no longer says that there is no service, and keeps
      the ways to start it by hand or with a scheduler of one's own.
- [ ] After a refused login that runbook names the timer to stop until the password is right, because every planned start tries again while an alert is due.
- [ ] No text in the two files still says or implies that there are four services, seven files or no alerts. Every command, option, file name, link and anchor in the new and changed text exists in the repository, or is a command of Linux
      or systemd.
- [ ] Statements about systemd and mail servers keep the label that they have in the SPECs, and no label is raised. The status lines still say that nobody has tried the guides on a machine.
- [ ] The text holds placeholders and synthetic values only: no real host, address, provider, path, user or time of an installation. Only the two files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check`
      passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the seven plan steps, in one commit "T199: the alert service in the install guide and the alert runbook". The fixed texts and the searches for out-of-date text were checked; not every command C1 to C12 was run as written.
- **Next step:** the reviews and the merge gate.
- **Failing checks:** `pnpm check` stops in the sandbox: `format:check` cannot read a placeholder file of the sandbox, and the 9 tests of `src/actual-sync` that `docs/STATUS.md` lists fail. `typecheck`, `lint`, `test:tools`, `test:golden`,
  `fixtures:check`, `secrets:scan` and `public:check` pass; the other 19964 tests pass.
- **Files changed:** `docs/runbooks/install-linux.md`, `docs/runbooks/alert-mail.md`, this file, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- One task for both runbooks, because they link to each other and would contradict each other in between. [U]
- The risk is security, because the text tells how a secret is handled and what a service may do. The task changes text only. [U]
- The SPECs are followed as they are when this task runs. When a SPEC and this file differ, the SPEC holds, and the difference is recorded here. [U]
- The two gaps in the install guide are also named in the task file of T194, under Follow-ups. [V] (read there on 2027-01-01)

Decided in the plan phase:
- The guide advises to take the example `alerts.mail_server` out of the instance config until the check by hand of the alert command is done. Until then the alert command refuses and contacts nobody. [U]
- Someone with the older files repeats the steps for the services with the test paths first, because the new service needs its check by hand too, and copies all eight files: `finance.target` and `finance-backup.service` changed as well. [U]
- The alert runbook now says to keep the test secret with the mail password until the check of the services is done, because H12 of `src/deployment/SPEC.md` needs it. Before, it said to remove it after the first check. [U]
- After a refused login the runbook names `finance.timer`, and as the other way taking `alerts.mail_server` out of the config, which keeps the imports running. [V] (both read in `src/deployment/SPEC.md` § Alerts without mail settings on
  2027-01-01)
- The criteria are checked by searches for fixed texts, which the plan names, because no test covers a runbook and this task may not add one. A search shows only that a text is there, so the reading against the SPECs stays. [U]
- Someone with the older files notes their own drop-ins first and puts them back afterwards, because the cleaning up after the test steps removes every drop-in. [V] (read in `docs/runbooks/install-linux.md` on 2027-01-01)
- The guide does not offer to leave `finance-alert.service` out of the copies for someone who wants no alerts, because the SPEC says that this was not tried. [U]

## Before first use
- The user of the app follows the changed steps once on a test machine or in a virtual machine with a test config and synthetic data, and notes every step that is missing or wrong, in generic words.
