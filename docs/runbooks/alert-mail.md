# Runbook: alerts by e-mail

Sets up the e-mails that warn the user of the app, and tells what `pnpm finance:alert` says. The rules behind it are in
[src/alert-command/SPEC.md](../../src/alert-command/SPEC.md) and [src/alerts/SPEC.md](../../src/alerts/SPEC.md#send-email).

Status: nobody has tried this with a real mail server yet. What it says about mail servers and about systemd is [L].

## Never do this on the development machine

Making or storing the mail password, or sending with real settings.

## What you need

A mail submission server, and a mailbox that the alerts go to
([ADR 0025](../adr/0025-alert-mail-submission.md), [connection](../../src/alerts/SPEC.md#connection),
[conversation](../../src/alerts/SPEC.md#conversation)). The server must have all of these:

- TLS from the first byte. The port for this is usually 465, and 587 usually starts without encryption [L].
- A certificate of a public authority that Node.js knows.
- A login with `PLAIN` or `LOGIN`.

These do not work, and no setting changes that: STARTTLS, plain text, a certificate authority of your own, and a login
with OAuth alone.

## The config

Fill in these fields of the instance config. The values are the synthetic ones of `config/example.json`. The full rules
are in [src/config/SPEC.md § Alert mail server](../../src/config/SPEC.md#alert-mail-server).

| Field | What it is | Example |
|---|---|---|
| `alerts.to` | the address that gets the alerts | `alerts@example.com` |
| `alerts.mail_server.host` | a DNS name in lower case, the one in the certificate; no IP address or port | `mail.example.com` |
| `alerts.mail_server.port` | the port that speaks TLS from the first byte, 1 to 65535 | `465` |
| `alerts.mail_server.user` | the user name for the login: 1 to 254 ASCII characters, no spaces | `app-user` |
| `alerts.mail_server.from` | the address of the sender | `finance@example.com` |
| `alerts.mail_server.password_ref` | the name of the secret that holds the password | `secret:mail-password` |

`alerts.mail_server` has all five fields or is left out. Without it the command refuses to run.

The password never stands in the config. `password_ref` names a secret that no other field of the config names, because
what is in it is sent to the mail server.

## The secret

The file that `password_ref` names holds the password alone. One line break at its end is allowed. Its owner, its mode
and a way to make it without typing the password as an argument of a command are in
[install-linux.md § The secrets](install-linux.md#the-secrets).

The user name and the password together are at most 370 bytes in UTF-8
([input](../../src/alerts/SPEC.md#input)). A missing or empty file is refused at every start. A password that cannot be
used, for example one that is too long or has a line break inside, shows as `invalid-input` only when the first alert
is sent.

## Check by hand, before first use

Do [the check by hand](../../src/alert-command/SPEC.md#check-by-hand) before you use the command with real data.

- Use a test config, and a test secrets directory of its own whose store secrets name a new test store. With the
  instance's `FINANCE_SECRETS_DIR` the command would open the real store.
- Try a wrong password once only, because a provider can lock an account [L].
- Report only `ok` or the failure word of each step, never an address, host or other real value.

Afterwards fill in the instance config and make the instance secret. If you also do the check of the services (H1 to H12
of [the check by hand of the files](../../src/deployment/SPEC.md#check-by-hand)), keep the test settings and the test
secret until it is done. Then remove the test secret with the password.

## Starting the command

On a machine set up with [install-linux.md](install-linux.md), `finance.target` starts the command after the check, at
every planned time of `finance.timer` ([the services and timers](install-linux.md#the-services-and-timers)). With the
instance config a start can send a real mail.

By hand, run `pnpm finance:alert` with `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR` set and no arguments. On a machine set
up with that guide, use the form in
[§ Before a timer is turned on](install-linux.md#before-a-timer-is-turned-on) with `src/alert-command/main.ts`. A
scheduler of your own does as [§ Starting the command](../../src/alert-command/SPEC.md#starting-the-command) says: it
runs `node --disable-sigusr1` with that file, not `pnpm`.

- With a scheduler of your own, start it after the import, and after the push and the check when these run too.
- After exit code 1 or 2, do not start it again at once. Wait for the next planned time.

## Reading the result

### The line on stdout

| Line | Meaning | What you do |
|---|---|---|
| `alerts: none new` | there was nothing new to send | nothing, if the exit code is 0 |
| `alerts: sent` | the mail server took the mail | read the mail; look in the spam folder too [L] |
| `alerts: not sent` | there was something to send, but it was not sent | read the line on stderr |

`alerts: none new` does not show that the mail settings work: the login is tried only when there is something to send.
Without any of these lines, the command ended before it came that far.

### The exit code

| Code | Meaning |
|---|---|
| 0 | everything was read, nothing was new or the message was sent, and the list of sent alerts is up to date |
| 1 | refused at the start, the clock is wrong, or an exception; nothing was sent or saved |
| 2 | something needs attention; alerts can have been sent all the same, and the line on stdout tells |

The full rules: [exit codes](../../src/alert-command/SPEC.md#exit-codes).

### The lines on stderr

Each line starts with `finance alert: `, which is left out here. `<bank>` and `<account>` are ids of the config.

| Line | What you do |
|---|---|
| `start Node.js with --disable-sigusr1` | put the option on the command line of `node`, not in `NODE_OPTIONS` |
| `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | remove both variables from the environment |
| `the command takes no arguments` | remove the arguments |
| the lines about the config | correct the named fields ([config](../../src/config/SPEC.md#config-options)) |
| `alerts.mail_server is not in the config` | add it (§ The config) |
| the text about a secret | check the secret that it names, its owner and mode ([secrets](../../src/secret-refs/SPEC.md#resolving)) |
| `store: <kind>` | check the store path and key ([store](../../src/store/SPEC.md)) |
| `the clock of this machine is wrong` | set the clock; the next start does everything again |
| `unexpected error` | report it without real values |
| `the list of sent alerts cannot be read` | nothing is sent while this lasts; see below |
| `<bank>: the stored consent cannot be read: <storage or stored-invalid>` | see below |
| `<account>: the import progress cannot be read: storage` | see below |
| `the data for the tax card cannot be loaded` | run `pnpm facts:due`, which names each problem in `data/` |
| `the message was not sent: <reason>` | see the next table |
| `the message was not sent: unexpected` | an unexpected error in the sending; report it without real values |
| `the list of sent alerts was not saved: <storage or revision-conflict>` | what was sent can come once more; see below |

For a bank or an account that cannot be read, the other alerts are still sent
([what still counts](../../src/alert-command/SPEC.md#what-still-counts)). If the next start says the same, report it in
generic words.

There is no command that repairs the list of sent alerts, and you never delete anything by hand. If a line about the
list stays, report it in generic words. `revision-conflict` means that another run of the command saved the list in the
meantime ([sending and saving](../../src/alert-command/SPEC.md#sending-and-saving)).

### Why a message was not sent

The word stands for `<reason>`.

| Word | Cause | What you do |
|---|---|---|
| `invalid-input` | the password cannot be used or is too long with the user name, or `alerts.to` has a form that only the config accepts | correct the secret or `alerts.to` |
| `network` | no connection, or it broke after the certificate check; for example no network, or a wrong host or port [L] | check the network, `host` and `port` |
| `tls` | the certificate is not from a known public authority or has another name, the port starts without encryption [L], or the connection broke before the certificate check was done | check `host` and `port`, and wait for the next start; if they are right and it stays, the server does not fit |
| `timeout` | no end within 60 seconds; for example a port that starts without encryption and waits [L] | check `port`; else wait for the next start |
| `protocol` | an answer of a form that the app does not accept; perhaps the server is no mail server [L] | check `host` and `port`; if it stays, report it |
| `server-refused` | the server refused the greeting or the first command | wait; if it stays, ask the provider |
| `no-login-method` | the server offers neither `PLAIN` nor `LOGIN`, perhaps only OAuth [L] | use another server |
| `login-refused` | the server refused the login: a wrong user or password, or it wants a password made for apps [L] | see below |
| `sender-refused` | the server does not accept `from`, for example because that address is not yours [L] | correct `from` |
| `recipient-refused` | the server does not accept `alerts.to` | correct `alerts.to` |
| `message-refused` | the server did not take the message, for example because of rules of its own [L] | ask the provider |

After `login-refused`, **stop `finance.timer` until the password is right**, with `sudo systemctl stop finance.timer`, or
stop your own scheduler. The command tries once per start, but every
planned start tries again while an alert is due, and a provider can lock the account [L].
Stopping the timer stops the imports too. To stop only the alerts, take `alerts.mail_server` out of the config instead.
A timer that is turned on starts again after a restart of the machine [L]. When the password is right, run
`sudo systemctl start finance.timer`.

An alert that was not sent is sent at the next start, if it still holds; nothing has to be reset. After `network`,
`timeout` or `protocol` the server can have taken the mail all the same, so it can come twice.

## What a mail says

A mail has a fixed subject and fixed lines that name the command which shows more. It never names a bank or an account,
and never holds an amount. The mail provider can read it and sees the network address of the machine [L].

There are four kinds of alerts:

| Alert | Setting | The mail points to |
|---|---|---|
| a consent ends soon or has ended | `alerts.consent_warn_days` | `pnpm finance:consent status` |
| a balance has a gap, or its check failed | `alerts.balance_mismatch_tolerance_ore` | `pnpm finance:check`, for a gap with `--show-amounts` |
| the tax card is far from the expected interest | `alerts.tax_card_gap_ore` | `pnpm finance:check --show-amounts` |
| an import fails or has stopped | `alerts.import_max_age_days` | `pnpm finance:check --show-imports` |

## What nobody tells you

- Each alert is sent once. There are no reminders, except at the next warning day of a consent and at its end. It can
  come twice.
- A tax-card gap that is `unknown` gives no alert ([tax-card check](tax-card-check.md#if-there-is-no-gap-to-read)).
- Exit code 0 does not mean that all is well, only that there was nothing new to tell or that it was sent.
- With a wrong store path the command makes a new, empty store and can say `alerts: none new` with exit code 0.
- Nobody is told when the command itself fails or is not started. Look at its exit code now and then
  ([daily use](install-linux.md#daily-use)).
