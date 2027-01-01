---
id: T194
title: "Docs: the runbook for the mail settings of the alerts"
module: alert-command
type: chore
risk: security
spec: src/alert-command/SPEC.md#out-of-scope
allow_deps: false
depends_on: [T193]
paths:
  - docs/runbooks/alert-mail.md
  - docs/runbooks/enable-banking-app.md
  - docs/runbooks/consent-renewal.md
  - docs/runbooks/sb1-personal-client.md
  - docs/runbooks/tax-card-check.md
  - docs/runbooks/README.md
  - src/alert-command/SPEC.md
created: 2027-01-01
source: roadmap G5
---
## Goal
A new runbook, `docs/runbooks/alert-mail.md`, tells the user of the app how to fill in `alerts.mail_server`, make the secret with the mail password, do the check by hand, start `pnpm finance:alert`, and read its lines and exit
codes. `src/alert-command/SPEC.md` § Out of scope asks for it in its last `Follow-up task:` line. Four other runbooks still say that no command sends alerts, or that alerts already warn without anything being set up; this task
corrects them. Documentation only: no rule, criterion, example, interface, fact or code changes.

Not in this task:
- `docs/runbooks/install-linux.md` and `src/deployment/SPEC.md`. What they say about alerts changes with the task that adds the service of the alert command (`src/deployment/SPEC.md` § Out of scope, roadmap G7).
- The check by hand itself. The user of the app does it.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/alert-mail.md` exists and starts like the other runbooks: what it is for, a status line that says that nobody has tried it with a real mail server yet, and a part "Never do this on the development machine"
      (making or storing the mail password, sending with real settings).
- [ ] The part on what is needed says which mail server fits (ADR 0025, `src/alerts/SPEC.md` § Connection and § Conversation): TLS from the first byte, a certificate of a public authority, and a login with `PLAIN` or `LOGIN`. It
      says that STARTTLS, plain text, a certificate authority of one's own and a login with OAuth alone do not work, and that no setting changes that. It names no provider.
- [ ] The part on the config lists `alerts.to` and the five fields of `alerts.mail_server` with their rules in short and a link to `src/config/SPEC.md` § Alert mail server. It shows only the synthetic values of
      `config/example.json`. It says that the password never stands in the config and that `password_ref` names a secret that no other field names.
- [ ] The part on the secret says that the file holds the password alone, and links to `docs/runbooks/install-linux.md` § The secrets for its owner, its mode and a way to make it without typing the password as an argument of a
      command. It gives the length limit of the user name and the password together (`src/alerts/SPEC.md` § Input), and says that a password that cannot be used shows as `invalid-input` only when the first alert is sent.
- [ ] The check by hand comes before first use and links to `src/alert-command/SPEC.md` § Check by hand, without a copy of H1 to H8. The runbook says that it uses a test config and a test store, that a wrong password is tried once
      only, and that of the results only `ok` or the failure word is reported, never an address, host or other real value.
- [ ] The part on starting says: `pnpm finance:alert` by hand, or a scheduler as in § Starting the command; after the import, and after the push and the check when these run too; and not again at once after exit code 1 or 2. It says
      that the repository has no service for it yet, so without a start by hand or by a scheduler of one's own no alert is sent.
- [ ] The part on the result explains the three lines on stdout, the exit codes 0, 1 and 2, and each line of § Output and § Messages, with what the user of the app does then. Each `MailFailure` has its cause and its next step. The
      words are exactly those of the specs, and a cause that the app cannot know is labelled [L].
- [ ] It says what a mail holds and does not hold: fixed texts with the command that shows more, and never a bank, account or amount. It lists the four kinds of alerts, and says that each one is sent once, that it can come twice,
      that exit code 0 does not mean that all is well, and that nobody is told when the command itself fails or is not started.
- [ ] `docs/runbooks/enable-banking-app.md` says that an alert before the end of a consent comes only when the mail settings are made and `pnpm finance:alert` is started, and links to the new runbook. Its status line no longer says
      that the adapter is not built.
- [ ] `docs/runbooks/consent-renewal.md`, `docs/runbooks/sb1-personal-client.md` and `docs/runbooks/tax-card-check.md` no longer say that no command sends alerts. Each says the same condition in one or two sentences, with the link,
      and keeps the way to look by hand. Nothing else in the four files changes.
- [ ] `docs/runbooks/README.md` has a row for the new runbook. In `src/alert-command/SPEC.md` only the `Follow-up task:` line about this runbook changes, into an entry that says it was done by T194. Every link and every anchor in
      the new and changed text exists.
- [ ] Statements about mail servers and systemd keep the label that they have in the specs, and no label is raised. The text holds no real address, host, provider, path or other personal detail. Only the files in `paths:`,
      `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement, done. All steps of `docs/tasks/T194-plan.md` are built.
- **Done:** the commit "T194: runbook for the alert mail and corrections in four runbooks".
- **Next step:** the merge gate, with its reviews.
- **Failing checks:** `pnpm check` stops at 9 tests of B11 and B14 in `src/actual-sync`, which `docs/STATUS.md` lists as failing in the AI sandbox only. Its other parts pass, the later ones run one by one.
- **Files changed:** `docs/runbooks/alert-mail.md`, `enable-banking-app.md`, `consent-renewal.md`, `sb1-personal-client.md`, `tax-card-check.md` and `README.md` in `docs/runbooks/`, `src/alert-command/SPEC.md`, this file, `docs/STATUS.md`.
- **Follow-ups outside `paths:`** (for the task that adds the service of the alert command, roadmap G7): `docs/runbooks/install-linux.md` § Daily use says that no command sends alerts, and its table in § The secrets lacks
  `alerts.mail_server.password_ref`.

## Decisions and assumptions (with labels)
- The name of the file is `alert-mail.md`. [U]
- The risk is security, because the text tells how a secret is handled. The task changes text only. [U]
- The specs are followed as they are when this task runs. When a spec and this file differ, the spec holds, and the difference is recorded here. [U]
- The corrected sentences do not say that alerts come by themselves, because no service starts the command yet. [V] (read in `src/deployment/SPEC.md` § Out of scope on 2027-01-01)
- The adapter for the aggregator exists and the import command uses it, so the status line of its runbook is out of date. [V] (read in `src/adapters/enable-banking/` and `src/import-command/SPEC.md` on 2027-01-01)
- ADR 0025 still has the status "proposed". The runbook describes what is built and does not say that the ADR is accepted; accepting it is left to the owner. [V] (read there on 2027-01-01)

Decided in the plan phase:
- The runbook tells the user of the app to use a separate test secrets directory for the check by hand, because the instance's directory names the real store, and to remove the test secret with the mail password afterwards. [U]
- After `login-refused` the runbook says to stop the scheduler until the password is right: each start tries once, but every planned start tries again while an alert is due [V] (read in `src/alert-command/SPEC.md` § Sending and saving),
  and a provider can lock an account [L].
- The new status line of `docs/runbooks/enable-banking-app.md` stays "draft" and says what the app can do on this route, not that someone has followed the runbook. [U]

## Before first use
- The steps of `src/alert-command/SPEC.md` § Check by hand, by the user of the app, never by an AI session. The results go in the table of the task file of T193.
