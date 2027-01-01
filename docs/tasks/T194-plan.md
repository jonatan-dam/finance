# Plan: T194 Docs: the runbook for the mail settings of the alerts

Sources: the task file; `src/alert-command/SPEC.md` § Order of a command to § Check by hand; `src/alerts/SPEC.md` § Texts, § Tax-card gap, § Import that fails or stops, § Sending by e-mail; `src/config/SPEC.md` § Alert mail server;
`src/secret-refs/SPEC.md` § Rules; ADR 0025; `docs/runbooks/install-linux.md` § The secrets and § Before a timer is turned on.

One new file, small corrections in four runbooks, one table row, one SPEC line. Lines of at most 120 characters, as in the other runbooks. Link to a rule instead of copying it, except for what a person types or reads on the screen.

## Steps (at most 7)
1. Start, needs, config and secret: `docs/runbooks/alert-mail.md`. Done when criteria 1 to 4 are met.
   - Purpose in one or two sentences. Status line: nobody has tried it with a real mail server yet, and what it says about mail servers is [L].
   - "Never do this on the development machine": making or storing the mail password, sending with real settings.
   - "What you need": a server with TLS from the first byte, a certificate of a public authority that Node.js knows, and a login with `PLAIN` or `LOGIN`. Not possible, and no setting changes it: STARTTLS, plain text, an own
     certificate authority, a login with OAuth alone. Usually port 465, and not 587 [L]. No provider is named. Do not say that ADR 0025 is accepted.
   - Config: a table with `alerts.to`, `host`, `port`, `user`, `from`, `password_ref`, each with its rule in a few words and the value of `config/example.json`. All five fields of `alerts.mail_server` or no object at all. The password
     never stands in the config; `password_ref` names a secret that no other field names, because that secret is sent to the server.
   - Secret: the file holds the password alone; one line break at its end is allowed. Link to `install-linux.md#the-secrets` for owner, mode and making it. User name and password together at most 370 bytes in UTF-8. A missing or empty file is
     refused at every start, but a password that cannot be sent (a line break inside, too long) shows as `invalid-input` only when the first alert is sent.
2. Check by hand, and starting the command: same file. Done when criteria 5 and 6 are met.
   - The check comes before first use; link to `src/alert-command/SPEC.md#check-by-hand`, no copy of H1 to H8. It uses a test config **and a test secrets directory**, whose store secrets name a new test store. With the instance's
     `FINANCE_SECRETS_DIR` it would open the real store. A wrong password is tried once only, because a provider can lock an account [L]. Only `ok` or the failure word is reported, never an address, host or other real value.
   - After it: fill in the instance config and the instance secret, and remove the test secret with the password.
   - Starting: `pnpm finance:alert` with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` and no arguments; on a machine set up with the install guide in the form of `install-linux.md#before-a-timer-is-turned-on`, with `src/alert-command/main.ts`.
     A scheduler: link to `src/alert-command/SPEC.md#starting-the-command`; it runs `node --disable-sigusr1` directly and not `pnpm`.
   - After the import, and after the push and the check when these run too. After exit code 1 or 2 not again at once, but at the next planned time.
   - The repository has no service for it yet: without a start by hand or by a scheduler of one's own, no alert is sent.
3. Reading the result: same file. Done when criterion 7 is met. Every word is copied from § Output and § Messages, and compared with them again at the end.
   - Table of the three lines on stdout: `alerts: none new`, `alerts: sent`, `alerts: not sent`. `none new` does not prove that the mail settings work: the login is tried only when there is something to send. No line at all: it ended earlier.
   - Table of the exit codes 0, 1 and 2, as in § Exit codes. With 2, alerts can have been sent all the same; the line on stdout tells.
   - Table of the lines on stderr (after `finance alert: `) with the next step: the seven rows of § Messages, the two start lines of § Entry file (flag, environment), and the lines of steps 6, 7, 8, 10, 13 and 14 of § Output. For the secrets,
     the config and the store, name the form and link to their specs. For `<bank>: the stored consent cannot be read`, `<account>: the import progress cannot be read` and the two lines about the list of sent alerts, say what still counts
     (§ What still counts, § Sending and saving). There is no command that repairs the list of sent alerts; never delete anything by hand, report it in generic words.
   - Table of the eleven `MailFailure` words, each with cause and next step:

     | Word | Cause | Next step |
     |---|---|---|
     | `invalid-input` | the password cannot be sent, or it is too long with the user name, or `alerts.to` has a form that only the config accepts | correct the secret or `alerts.to` |
     | `network` | no connection, or it broke after the certificate check; for example no network, a wrong host name or port [L] | check network, `host`, `port` |
     | `tls` | the certificate is not from a known public authority or has another name, or the port starts without encryption [L] | check `host` and `port`; else the server does not fit |
     | `timeout` | no end within 60 seconds; for example a port that starts without encryption and waits [L] | check `port`; else wait for the next start |
     | `protocol` | an answer of a form that the app does not accept; perhaps no mail server [L] | check `host` and `port`; if it stays, report it |
     | `server-refused` | the server refused the greeting or the first command | later again; if it stays, ask the provider |
     | `no-login-method` | the server offers neither `PLAIN` nor `LOGIN`, perhaps only OAuth [L] | another server |
     | `login-refused` | the server refused the login: wrong user or password, or it wants a password made for apps [L] | see below |
     | `sender-refused` | the server does not accept `from`, for example because it does not belong to the user [L] | correct `from` |
     | `recipient-refused` | the server does not accept `alerts.to` | correct `alerts.to` |
     | `message-refused` | the server did not take the message, for example because of its own rules [L] | ask the provider |

   - `login-refused`: **stop the scheduler until the password is right**. The command tries once per start, but every planned start tries again while an alert is due, and a provider can lock the account [L].
   - `unexpected` is not a `MailFailure`: an unexpected error in the sending; report it without real values.
   - After `network`, `timeout` and `protocol` the server can have taken the mail all the same, so the alert can come twice. In all cases the alert is sent again at the next start; nothing has to be reset.
4. What a mail says and what nobody is told: same file. Done when criterion 8 is met.
   - A mail holds the fixed subject and fixed lines with the command that shows more; never a bank, an account or an amount. The mail provider can read it and sees the network address of the machine [L].
   - The four kinds, each with its setting and the command its text names: a consent (ends soon or has ended; `alerts.consent_warn_days`; `pnpm finance:consent status`), a balance (gap or check failed; `pnpm finance:check`), the tax card
     (`alerts.tax_card_gap_ore`; `pnpm finance:check --show-amounts`), an import that fails or stops (`alerts.import_max_age_days`; `pnpm finance:check --show-imports`).
   - Each alert is sent once and there are no reminders, except for the next warning day and the end of a consent. It can come twice. An `unknown` tax-card gap gives no alert.
   - Exit code 0 does not mean that all is well, only that there was nothing new to tell or that it was sent. `sent` means that the server took the mail, not that it arrived: look in the spam folder too [L]. With a wrong store path
     the command makes an empty store and says `alerts: none new` with exit code 0. Nobody is told when the command itself fails or is not started, so look at its exit code now and then.
5. The four corrections, each of one or two sentences. Done when criteria 9 and 10 are met and `git diff` shows only these places.
   - `enable-banking-app.md` lines 3 and 4: "Status: draft; the app can give a consent and import on this route." Line 36: the app stores the end of the consent; an alert before it comes only when the mail settings are made and
     `pnpm finance:alert` is started (link to `alert-mail.md`); keep the link to `consent-renewal.md`.
   - `consent-renewal.md` lines 11 and 12, and `sb1-personal-client.md` lines 120 and 121: the same condition with the link, and "the end is always shown by `pnpm finance:consent status`" (there `status`).
   - `tax-card-check.md` lines 44 and 45: the same condition with the link; without it, do this check by hand. Keep that the alert comes again only after one of the three entered values changes.
6. Row, SPEC entry and a check of the whole text: `docs/runbooks/README.md`, `src/alert-command/SPEC.md`. Done when criteria 11 and 12 are met and the check commands pass.
   - README: a row for `alert-mail.md`, "Setting up the e-mails that warn the user of the app, and reading what the command says", after `consent-renewal.md`.
   - SPEC § Out of scope: only the last `Follow-up task:` entry becomes "T194 (done): Docs: the runbook `docs/runbooks/alert-mail.md` for the mail settings of the alerts, and the corrections in four other runbooks."
   - Follow each link: the file exists, and the anchor is an `<a id>` or a heading. Find each field, command, option and word in the repository. Read the labels against the specs: none is raised.

## Files to touch
- `docs/runbooks/alert-mail.md` (new): the runbook, about 150 to 200 lines.
- `docs/runbooks/enable-banking-app.md`: the status line and one line of § After setup.
- `docs/runbooks/consent-renewal.md`: the sentence about the alert in § When.
- `docs/runbooks/sb1-personal-client.md`: the sentence about the alert in § A new login.
- `docs/runbooks/tax-card-check.md`: § Alert.
- `docs/runbooks/README.md`: one row.
- `src/alert-command/SPEC.md`: one entry of § Out of scope.
- The task file (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. No test covers a runbook, so "read" means: compared by hand with the named source, in step 6 and in the two reviews.
- [ ] 1 The file starts like the other runbooks, with its status and the development machine: met by step 1, read against `install-linux.md`.
- [ ] 2 Which mail server fits, and no provider: met by step 1, read against ADR 0025 and `src/alerts/SPEC.md` § Connection and § Conversation.
- [ ] 3 `alerts.to` and the five fields, synthetic values only: met by step 1, read against `src/config/SPEC.md` § Alert mail server and `config/example.json`.
- [ ] 4 The secret, its length limit and when a wrong one shows: met by step 1, read against `src/alerts/SPEC.md` § Input.
- [ ] 5 The check by hand before first use, by link: met by step 2, read against `src/alert-command/SPEC.md` § Check by hand.
- [ ] 6 Starting, the order, no quick repeat, no service yet: met by step 2, read against § Starting the command.
- [ ] 7 The lines, the exit codes and each `MailFailure`: met by step 3, checked by `grep -F` of each word and line in the two specs.
- [ ] 8 What a mail holds, the four kinds, once or twice, and what nobody is told: met by step 4, read against `src/alerts/SPEC.md` § Texts and § Tax-card gap to § Import that fails or stops.
- [ ] 9 `enable-banking-app.md` corrected: met by step 5, checked by `git diff`.
- [ ] 10 The three other runbooks corrected and nothing else changed: met by step 5, checked by `git diff` and by `grep -rn "No command sends" docs/runbooks`, which finds only `install-linux.md`.
- [ ] 11 The row, the one SPEC entry, every link and anchor: met by step 6, checked by `git diff` and by following each link.
- [ ] 12 Labels, no real value, only the files in `paths:`: met by step 6, checked by `git diff --stat main`, `pnpm check` with `public:check` in it, and the security review.

## Risks
- `install-linux.md` § Daily use still says that no command sends alerts, and its table of secrets lacks `alerts.mail_server.password_ref`. Both are outside `paths:` and belong to the task that adds the service (roadmap G7). The new runbook says
  itself that there is no service yet. Record both in Progress as follow-ups.
- The mail password is copied to a test secrets directory for the check. Mitigation: the same owner and mode as in the instance, and it is removed afterwards [U].
- A cause that the app cannot know can read like a fact. Mitigation: the words of the specs stand without a label, and every "for example" and "perhaps" has [L].
- T195 may change when `tls` and `protocol` come, in rare cases. The table is general enough to stay right [L].
- A text that looks like an address, a host or a secret can stop `public:check` or `secrets:scan`. Use only the values of `config/example.json`; rephrase, never work around it.
- In the AI sandbox only: 9 tests of B11 and B14 in `src/actual-sync` fail (`docs/STATUS.md`, Known limits), and placeholder files can appear. Add files by name, never with `git add -A`.

## Open questions
None

## Check commands
- After each step: `pnpm check:fast` and `pnpm public:check`, with the new file staged by name so that the scan sees it.
- Before `/end-session`: `pnpm check`. When it stops on the known sandbox failure, run its parts one by one and report each result.
