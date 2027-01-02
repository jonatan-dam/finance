# Runbook: install on Linux with systemd

Takes an empty Linux machine to commands that run in the right order without a person. The rules behind the steps are in
[src/deployment/SPEC.md](../../src/deployment/SPEC.md#services-and-timers) and the SPECs linked below.

Status: nobody has tried this guide on a machine yet. Every step about Linux or systemd is [L], also where it has no label.

## Never do this on the development machine

Making the user or the directories for a real installation, making or storing a key or another secret, giving a consent,
installing the services, turning on a timer, or restoring a backup. The development machine never holds tokens, keys,
databases or backups.

## What you need

- Linux with systemd.
- Node.js in a version that `engines` in [package.json](../../package.json) allows; take the newest of them, which has
  the latest repairs. Put it outside `/home` and `/root`: the services cannot see those directories.
- `pnpm` in the version of `packageManager` in the same file.
- `git` and `sudo`.
- A clock that is right, best kept by a time service.
- A processor for which the library of Actual Budget has a ready add-on: x64 or arm64. No install script runs here, so
  on another processor the push would probably not work [L].

## Names in this guide

Write your own absolute path wherever a name below stands, also in the commands. The examples are synthetic.

| Name | Stands for | Example |
|---|---|---|
| `__NODE__` | the program `node` | `/opt/example-node/bin/node` |
| `__REPOSITORY__` | the directory of this repository | `/opt/example-app` |
| `__CONFIG_FILE__` | the instance config | `/etc/example-app/config.json` |
| `__SECRETS_DIR__` | the directory with the secret files | `/etc/example-app/credentials` |
| `__STORE_DIR__` | the directory of the store, for the store alone | `/var/lib/example-app/store` |
| `__BACKUP_DIR__` | the directory of the backups (`backup.dir`) | `/var/lib/example-app/backups` |

A path holds only letters, digits, `/`, `.`, `_` and `-`. All but the first two are outside the repository, and none
lies under `/home`, `/root`, `/run/user`, `/tmp` or `/var/tmp`.

## The user, the repository and the packages

1. Make a system user and group `finance`, without a login shell and without a home directory:

   ```sh
   sudo useradd --system --user-group --no-create-home --shell /usr/sbin/nologin finance
   ```

2. Get the repository and install the packages with your own login, neither as `finance` nor as root. The `umask` lets
   `finance` read the files.

   ```sh
   sudo install -d -o "$USER" -g "$(id -gn)" -m 0755 __REPOSITORY__
   umask 022
   git clone <address-of-the-repository> __REPOSITORY__
   cd __REPOSITORY__
   pnpm install --frozen-lockfile
   ```

   `--frozen-lockfile` installs exactly what `pnpm-lock.yaml` names. The development packages come too; an install
   without them has not been tried [?].

3. Check that `finance` cannot write in the repository. This must print nothing:

   ```sh
   find __REPOSITORY__ ! -type l \( -user finance -o -perm /022 \)
   ```

## Directories

| Directory | Owner and group | Mode | `finance` may |
|---|---|---|---|
| `__REPOSITORY__` | your own login | 0755 | read |
| directory of `__CONFIG_FILE__` | `root`, `finance` | 0750 | read |
| `__SECRETS_DIR__` | `root`, `finance` | 0750 | read |
| `__STORE_DIR__` | `finance`, `finance` | 0700 | read and write |
| `__BACKUP_DIR__` | `finance`, `finance` | 0700 | read and write |

The directories above these must let `finance` pass through them (mode 0755 does).

```sh
sudo install -d -o root -g finance -m 0750 <directory-of-the-config> __SECRETS_DIR__
sudo install -d -o finance -g finance -m 0700 __STORE_DIR__ __BACKUP_DIR__
```

The work directory of the push is `/run/finance-push`. Its service makes it at each start. For a push by hand before
that, make it yourself; it is gone after a restart of the machine:

```sh
sudo install -d -o finance -g finance -m 0700 /run/finance-push
```

## The instance config

1. Copy the example. Do this once: a second time overwrites your config.

   ```sh
   sudo install -o root -g finance -m 0640 __REPOSITORY__/config/example.json __CONFIG_FILE__
   sudoedit __CONFIG_FILE__
   ```

2. Take out `_synthetic` and `_comment`. Replace or take out every example; `store.tables_dir`, `planner_web` and
   `planner_baseline` can go when you do not use them. With `store.tables_dir`, the directory is the one of
   [§ Optional: the withholding tables](#optional-the-withholding-tables).
3. Set `actual.work_dir` to `/run/finance-push` and `backup.dir` to `__BACKUP_DIR__`.

The fields are described in [src/config/SPEC.md](../../src/config/SPEC.md#config-options). The services depend on these:

- `ingest.fetch`: without it the import refuses.
- `accounts[].actual`: without it nothing is pushed.
- `backup`: without it there is no backup.
- `alerts.mail_server`: without it the alert command refuses ([how to fill it in](alert-mail.md#the-config)),
  and no alert is sent. Take the example out of your copy until the check by hand of the alert command is done
  (§ Before a timer is turned on). `alerts.to` is an example too: replace it.
- `adapters.enable_banking`, `adapters.sb1` and `actual.step_timeout_ms`: high values can need a longer
  `TimeoutStopSec=` (see below).

## The secrets

A reference `secret:<name>` in the config is the file `<name>` in `__SECRETS_DIR__`
([rules](../../src/secret-refs/SPEC.md#resolving)). Each file belongs to `root` and the group `finance`, with mode 0640.

| Field of the config | Needed by | What the file holds |
|---|---|---|
| `banks[].credentials_ref` | import | `enable-banking`: the application id, then the private key as PEM. `sb1`: the client id, then the client secret |
| `actual.budget_ref` | push | which budget on the Actual server |
| `actual.api_key_ref` | push | the API key of the Actual server |
| `actual.encryption_password_ref` | push | the password of the budget; only for an encrypted budget, else take the field out |
| `store.path_ref` | all five | the absolute path of the store, a file directly in `__STORE_DIR__` |
| `store.key_ref` | all five | the store key |
| `backup.key_ref` | backup | the backup key |
| `alerts.mail_server.password_ref` | alert command | see [alert-mail.md § The secret](alert-mail.md#the-secret) |

"All five" are the import, the push, the check, the alert command and the backup.
The consent command also reads `credentials_ref` and the two `store` secrets.

**The two keys.** Each is 32 random bytes as 64 hex digits. Make each with a command of its own, so that they differ.
Here the names are `store-key` and `backup-key`; use the names in your config.

```sh
sudo sh -c 'set -C; umask 027; od -An -tx1 -N32 /dev/urandom | tr -d " \n" > __SECRETS_DIR__/store-key'
sudo sh -c 'set -C; umask 027; od -An -tx1 -N32 /dev/urandom | tr -d " \n" > __SECRETS_DIR__/backup-key'
sudo chgrp finance __SECRETS_DIR__/store-key __SECRETS_DIR__/backup-key
sudo chmod 0640 __SECRETS_DIR__/store-key __SECRETS_DIR__/backup-key
```

The key is never shown. `set -C` refuses to write over an existing file: a new key over an old one makes the store or
the backups unreadable. **Keep a copy of both keys apart from this machine and apart from the backups. A lost key
cannot be replaced.**

**The other secrets.** Never type a secret as an argument of a command, because the shell keeps a history. For each file,
make it empty with the right owner and mode, then fill it in an editor. The first command empties an existing file.

```sh
sudo install -o root -g finance -m 0640 /dev/null __SECRETS_DIR__/<name>
sudoedit __SECRETS_DIR__/<name>
```

## Before a timer is turned on

A command by hand runs as `finance` with `node` directly, which is what the `pnpm finance:…` script of the same name
runs. Whether `pnpm` runs a script for a user who cannot write in the repository has not been tried [?]. Start from a
directory that `finance` can read, for example with `cd /`. The form is:

```sh
sudo -u finance env FINANCE_CONFIG=__CONFIG_FILE__ FINANCE_SECRETS_DIR=__SECRETS_DIR__ \
  __NODE__ --disable-sigusr1 __REPOSITORY__/src/import-command/main.ts
```

Do these in order.

1. **The checks by hand**, with a test store, a test config and synthetic data, never the instance config:
   [consent](../../src/consent-command/SPEC.md#check-by-hand), [import](../../src/import-command/SPEC.md#check-by-hand),
   [push](../../src/push-command/SPEC.md#check-by-hand), [check](../../src/check-command/SPEC.md#check-by-hand),
   [alert command](../../src/alert-command/SPEC.md#check-by-hand),
   [backup](../../src/backup-command/SPEC.md#check-by-hand) and
   [restore](../../src/backup-command/SPEC.md#check-by-hand-restore). Repeat step H8 of the push check on this machine.
   The check of the alert command uses a mail server and a mailbox of your own and sends real mail with invented
   contents; what it needs is in [alert-mail.md](alert-mail.md#check-by-hand-before-first-use).
2. **The access to each bank.** For `enable-banking`, register the app as in
   [enable-banking-app.md](enable-banking-app.md#steps-production-machine). For `sb1`, read
   [sb1-personal-client.md](sb1-personal-client.md#before-you-start) first: it says what has to be known before a login.
   Before a timer is turned on for such a bank, find out whether its agreement allows automatic calls
   ([checks by hand](sb1-personal-client.md#checks-by-hand)).
3. **A consent** for each bank, in a terminal: `pnpm finance:consent give <bank>`, in the direct form
   `src/consent-command/main.ts give <bank>` ([consent command](../../src/consent-command/SPEC.md#give)). See the end of
   each consent with the argument `status`.
4. **The import**, once: `src/import-command/main.ts` ([starting it](../../src/import-command/SPEC.md#starting-the-command)).
   For `sb1`, first do [before the first import](sb1-personal-client.md#before-the-first-import), then follow
   [the first import](sb1-personal-client.md#the-first-import). When that import is a trial, leave out step 5 and turn on
   no timer until [the trial of the balance check](sb1-personal-client.md#the-balance-check) is right.
5. **The push**, first with the argument `--preview`, then without: `src/push-command/main.ts`
   ([starting it](../../src/push-command/SPEC.md#starting-the-command)). It needs `/run/finance-push`.
6. **The check**, once: `src/check-command/main.ts` ([starting it](../../src/check-command/SPEC.md#starting-the-command)).
7. **The alert command**, once: `src/alert-command/main.ts`
   ([starting it](../../src/alert-command/SPEC.md#starting-the-command)). First make the mail settings and the secret of
   the instance. With the instance config this step can send a real mail. `alerts: none new` is a good result too, but
   does not show that the mail settings work. Without mail settings, leave this step out.
8. **The backup**, once: `src/backup-command/main.ts` ([starting it](../../src/backup-command/SPEC.md#starting-the-command)).

### Optional: the withholding tables

Only an instance that needs the published withholding tables does this
([who needs them](withholding-tables.md#when)). Make the directory, and name it in `store.tables_dir`:

```sh
sudo install -d -o finance -g finance -m 0700 <directory-of-the-tables>
```

Do the [check by hand](../../src/tables-command/SPEC.md#check-by-hand) first. Then start the command once as `finance`,
without `FINANCE_SECRETS_DIR`:

```sh
sudo -u finance env FINANCE_CONFIG=__CONFIG_FILE__ \
  __NODE__ --disable-sigusr1 __REPOSITORY__/src/tables-command/main.ts
```

No service or timer starts this command. The planner page must run as `finance` too, else it cannot read the file.
For what the command says, see [reading the result](withholding-tables.md#reading-the-result).

## The services and timers

**Do steps 1 and 2 first with test paths.** The checks of step 3 end services by force and turn on timers. With the
instance paths in the copies they would act on the real store, and an import that is ended by force can cost the access to
a bank, so that a new login is needed ([why](../../src/import-command/SPEC.md#stop-signal-on-the-sb1-route)). The test
config, test secrets, test store and test backups have directories of their own, with the owners and modes of
§ Directories, for example `/etc/example-app-test/` and `/var/lib/example-app-test/`. In the test config,
`backup.dir` is the test backup directory, and the secret of `store.path_ref` names the test store. Step 4 brings in the
instance paths. The test config also has the mail settings of the alert check, and the test secrets directory has the
test password; the settings are taken out for H11 only. H12 sends one real mail.

1. Copy the eight files, and fill in the placeholders in the copies only. Never edit the files of the repository. The
   `sed` command takes your own paths on the right side of each rule.

   ```sh
   sudo install -o root -g root -m 0644 __REPOSITORY__/src/deployment/systemd/finance* /etc/systemd/system/
   sudo sed -i \
     -e 's|__NODE__|/opt/example-node/bin/node|g' \
     -e 's|__REPOSITORY__|/opt/example-app|g' \
     -e 's|__CONFIG_FILE__|/etc/example-app/config.json|g' \
     -e 's|__SECRETS_DIR__|/etc/example-app/credentials|g' \
     -e 's|__STORE_DIR__|/var/lib/example-app/store|g' \
     -e 's|__BACKUP_DIR__|/var/lib/example-app/backups|g' \
     /etc/systemd/system/finance*.service
   grep __ /etc/systemd/system/finance*
   ```

   The last command must print nothing. **Careful:** if you replace every name in this guide with your path in an
   editor, the left side of each `sed` rule changes too. Keep the left sides as they are shown here.

2. Check the files. There must be no message about one of them.

   ```sh
   sudo systemd-analyze verify /etc/systemd/system/finance*.service /etc/systemd/system/finance*.timer \
     /etc/systemd/system/finance.target
   sudo systemctl daemon-reload
   ```

3. With the test paths in the copies, do the
   [check by hand of the files](../../src/deployment/SPEC.md#check-by-hand) (H1 to H12, with H10 last). Then remove what the test left:
   turn off both timers, stop the services and remove every drop-in of these units.

   ```sh
   sudo systemctl disable --now finance.timer finance-backup.timer
   sudo systemctl stop finance-import.service finance-push.service finance-check.service finance-alert.service finance-backup.service
   sudo rm -rf /etc/systemd/system/finance*.d
   sudo systemctl daemon-reload
   systemctl list-timers 'finance*'
   ```

   The last command must list no timer. Then remove the test secret with the mail password. Do all this also when a step
   failed, and go on only when every step is `ok`.

4. Do steps 1 and 2 again, now with the instance paths. The `sudo install` of step 1 puts the placeholders back, so
   never leave it out: `sed` alone changes nothing in a copy that is filled in. Then look at the paths:

   ```sh
   grep -h -e __ -e FINANCE_ -e ReadWritePaths= -e RequiresMountsFor= /etc/systemd/system/finance*.service
   ```

   Every path must be an instance path, and no test path may be left. Only then run the sequence once and look at the
   result (§ Daily use). The target runs the import, the push, the check and,
   as the last one, the alert command, which with the instance config can send a real mail:

   ```sh
   sudo systemctl start finance.target
   ```

5. Turn on the timer for the import, the push, the check and the alert command, in this order. The alert command has no
   timer of its own:

   ```sh
   sudo systemctl enable --now finance.timer
   ```

6. The backup is a step of its own and needs the section `backup` in the config. `__BACKUP_DIR__` must exist. When it is
   on a disk of its own, make it a directory below the mount point, so that an unmounted disk is noticed.

   ```sh
   sudo systemctl start finance-backup.service
   sudo ls -l __BACKUP_DIR__
   sudo systemctl enable --now finance-backup.timer
   ```

   Turn the timer on only when the list shows a new file.

**Without mail settings**, `finance-alert.service` ends with exit code 1 at every start and is shown as failed until its
next start. Its line in the journal is
`finance alert: alerts.mail_server is not in the config`.
Nothing is sent, and the import, the push, the check and the backup run as before. It ends with the mail settings; no
file changes and nothing is turned on for it
([why](../../src/deployment/SPEC.md#without-mail-settings)).

**Another time.** Run `sudo systemctl edit finance.timer` and write this drop-in, with your own time. The empty line
removes the old time. For the backup, edit `finance-backup.timer`.

```ini
[Timer]
OnCalendar=
OnCalendar=*-*-* *:05,35:00
```

**A longer time to stop** is set the same way, for example with `sudo systemctl edit finance-import.service` and
`TimeoutStopSec=` in the section `[Service]`
([how long it must be](../../src/deployment/SPEC.md#services-and-timers)). A drop-in stays when the copies are replaced.

## Daily use

```sh
systemctl list-timers 'finance*'
systemctl status finance-import.service
systemctl show -p ExecMainStatus -p ExecMainExitTimestamp finance-import.service
sudo journalctl -u finance-import.service
```

`list-timers` shows when each timer last ran and when it runs next. `show` gives the exit code and time of the last run
of a service; after a restart of the machine only the journal knows older runs. Do the same for the push, the check, the
alert command and the backup.

| Exit code | Meaning |
|---|---|
| 0 | done, or nothing to do |
| 1 | refused before the work, or for some commands an unexpected error; for the alert command also a wrong clock, and nothing was sent |
| 2 | something needs attention; for the backup: none was written; for the alert command: alerts can have been sent all the same |

The exact rules: [import](../../src/import-command/SPEC.md#exit-codes), [push](../../src/push-command/SPEC.md#exit-codes),
[check](../../src/check-command/SPEC.md#exit-codes), [alert command](../../src/alert-command/SPEC.md#exit-codes),
[backup](../../src/backup-command/SPEC.md#exit-codes). For the backup, every code but 0 means that there is no new
backup. For the alert command, 0 does not mean that all is well, only that there was nothing new to tell or that it was
sent. Codes such as 203 and 217 come from systemd itself.

An alert comes by mail when the mail settings are made, `finance.timer` is on and one of the four conditions holds
([what a mail says](alert-mail.md#what-a-mail-says)), once for each alert.
**Nobody is told when a service fails or a timer is off**, so still
look at the results yourself now and then, and at the end of each consent (`status`). Copying backups to another place,
and deleting old ones, is left to you.

## Update the app

1. Stop both timers, wait until no service runs, and stop the planner page if it runs.

   ```sh
   sudo systemctl stop finance.timer finance-backup.timer
   systemctl list-units 'finance*'
   ```

2. Write a backup with the old version, and see that it gave 0:

   ```sh
   sudo systemctl start finance-backup.service
   systemctl show -p ExecMainStatus finance-backup.service
   ```

3. Get the new version and install the packages, with your own login:

   ```sh
   cd __REPOSITORY__
   umask 022
   git rev-parse HEAD
   git pull --ff-only
   pnpm install --frozen-lockfile
   ```

4. Compare with the old version, which `git rev-parse HEAD` named: `git diff <old-version> -- package.json
   src/deployment/systemd config/example.json`. Change Node.js, `pnpm`, the copies in `/etc/systemd/system/` and your
   config when needed, then run `sudo systemctl daemon-reload`.

   **An installation without `finance-alert.service`** needs more than the one new file, because `finance.target` and
   `finance-backup.service` changed too. Do this instead of item 5:

   - Note your own drop-ins, which are the directories `/etc/systemd/system/finance*.d`, because item 3 of § The
     services and timers removes them.
   - Do the [check by hand of the alert command](alert-mail.md#check-by-hand-before-first-use).
   - Copy all eight files again with the placeholders filled in, first with the test paths, and do H1 to H12: items 1
     to 3 of § The services and timers. Then once more with the instance paths: item 4, without the start of
     `finance.target`.
   - Put your own drop-ins back, and run `sudo systemctl daemon-reload`.
   - Make the mail settings of the instance: [the config](alert-mail.md#the-config) and
     [the secret](alert-mail.md#the-secret).
   - Only then start the timers: first `finance.target` once, as in item 4, then items 5 and 6 of that section, because
     item 3 turned the timers off. The backup of item 2 here stays the way back.

5. Run `sudo systemctl start finance-check.service`, look at the result, and start the timers again:

   ```sh
   sudo systemctl start finance.timer finance-backup.timer
   ```

The first command of a new version can change the store. **An older version of the app may not open such a store.** Going
back then needs the old version and the backup of step 2.

## Restore

A restore is started only by a person, never by a timer or a service. Before it, stop both timers, all five services and
the planner page:

```sh
sudo systemctl stop finance.timer finance-backup.timer
sudo systemctl stop finance-import.service finance-push.service finance-check.service finance-alert.service finance-backup.service
```

Then follow [src/backup-command/SPEC.md § Starting a restore](../../src/backup-command/SPEC.md#starting-a-restore).

## If it fails

Do not start a command again and again; the next planned time tries again.

| Seen | Look at |
|---|---|
| `grep` finds `__`, or a message about a path that is not absolute | a placeholder that was not filled in |
| exit code 203 | the path of `__NODE__` or `__REPOSITORY__`, also whether it lies under `/home` |
| exit code 217 | whether the user and group `finance` exist |
| a secret or the secrets directory is refused | its owner and mode (§ Directories, § The secrets) |
| `directory-missing` from the backup | `__BACKUP_DIR__`, `backup.dir`, and whether the disk is mounted |
| the push finds no work directory | `actual.work_dir`; for a push by hand, make `/run/finance-push` |
| `finance-alert.service` shown as failed with 1 or 2 | its line in the journal, and [reading the result](alert-mail.md#reading-the-result) |
| `login-refused` in that line | stop `finance.timer` until the password is right ([more](alert-mail.md#why-a-message-was-not-sent)) |
| a service seems stopped by one of its limits | do not loosen the file; report it in generic words, without paths or data |
