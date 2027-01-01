# Deployment: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

Here, **[V man]** means: read on 2026-12-28 in the manual pages of systemd 259.5 (`systemd.unit`, `systemd.service`, `systemd.timer`,
`systemd.target`, `systemd.exec`, `systemd.kill` and `systemd.special`). It says what the manual promises. Nothing here was tried with a running
systemd; that is the check by hand.

## Purpose

The systemd files with which a Linux machine starts the commands of the app without a person: the import, then the push, then the check, and
a backup at a time of its own. What each command needs from whoever starts it is in § Starting the command of `src/import-command/SPEC.md`,
`src/push-command/SPEC.md`, `src/check-command/SPEC.md` and `src/backup-command/SPEC.md`. This SPEC says how the files meet that, and does not
change it.

The module holds text files only. It has no program and no TypeScript but its tests.

<a id="services-and-timers"></a>

## Services and timers

### Public API

None. There is no `index.ts`, no exported name and no signature. No other module imports from here. What others rely on are the names of the
files and of the placeholders.

### Files

They are in `src/deployment/systemd/`. The user of the app copies them to `/etc/systemd/system/`, fills in the placeholders in the copies, and
turns the timers on. The files in the repository are never edited and never used in place.

| File | Work |
|---|---|
| `finance.timer` | starts `finance.target` every hour |
| `finance.target` | asks for the import, the push and the check |
| `finance-import.service` | runs `src/import-command/main.ts` once |
| `finance-push.service` | runs `src/push-command/main.ts` once |
| `finance-check.service` | runs `src/check-command/main.ts` once |
| `finance-backup.timer` | starts `finance-backup.service` once a day |
| `finance-backup.service` | runs `src/backup-command/main.ts` once |

Each service starts `node` itself, with `--disable-sigusr1` and the entry file, and nothing else: no argument, no `pnpm`, no shell. So systemd
sees the exit code or the signal of the command itself. No file starts `restore-main.ts`: only a person does that
(`src/backup-command/SPEC.md` § Starting a restore).

**Form.** Each line is a comment that starts with `#`, an empty line, a section such as `[Unit]`, or `Key=value`. No line goes on on the next one.
The key ends at the first `=`. The value is the rest of the line and may be empty, as in `CapabilityBoundingSet=`. No line starts or ends with a space
or a tab, there is no space around the first `=`, and a comment has a line of its own. Lines end with a line feed only, also the last one. A
section occurs at most once in a file, and every directive is in a section.
The directives of each file, names and values, are exactly those of § Synthetic examples. Their order within a section, the comments and the text of
`Description=` are free.

### Order and failures

- `finance.target` has `Wants=` for the three services. It gets `After=` for them by itself [V man]. `StopWhenUnneeded=yes` ends it once it was
  reached, so that the timer can start it again; the manual advises this for a target that a timer starts repeatedly [V man].
- The push is `After=` the import, and the check is `After=` both. All services have `Type=oneshot`, so a service counts as started only when its
  process has ended [V man]. The next command therefore starts after the one before it has ended.
- **A failure stops nothing.** `After=` waits until the commands of the other service "either failed or reported start-up success", and a
  `Wants=` that fails has no effect on the rest [V man]. So the push, the check and the backup run after an import with exit code 0, 1 or 2, after
  one that ended by a signal, and after one that could not be started at all. There is no `Requires=` between the services.
- **No new try.** `Restart=no`. After exit code 1 or 2 a command starts again only at the next planned time. An exit code 2 that stays, for
  example of the check, therefore comes back at every planned time and does no harm.
- The exit code is not hidden: a service that ended with 1, 2 or a signal is shown as failed until its next start. No file has
  `SuccessExitStatus=` or a `-` before the program.
- systemd itself can fail before the command starts, for example with 203 (the program is missing) or 217 (the user is missing) [V man]. These
  codes are never those of a command of the app.
- One service never runs twice at the same time: a start while it is running changes nothing [V man, for a timer].
- **The backup** is `After=` the import, the push and the check, but no file asks for them together. Its order only counts when they are waiting or
  running at that moment: the backup then waits until they have ended [L]. Otherwise it starts at once and holds what the last import stored.
- The import has no `After=` on the backup, because that would be a circle. An import that starts during a backup is safe, except that a write can
  fail when the backup reads the store for longer than the busy timeout (`src/backup-command/SPEC.md` § Open questions). So the backup's time lies
  half an hour away from those of `finance.timer`.
- **The alert command** does not exist yet. Its service gets the last place in `finance.target`: `After=` the import, the push and the check, so
  that it sees what they stored (`src/alerts/SPEC.md` § What runs the alerts).

Starting one service by hand, with `systemctl start finance-import.service`, starts only that one. `systemctl start finance.target` runs the
three in order. To stop everything, for example before a restore, the user of the app stops both timers first and then the four services.

### Times

| Timer | `OnCalendar=` | Meaning |
|---|---|---|
| `finance.timer` | `*-*-* *:05:00` | five minutes past every hour |
| `finance-backup.timer` | `*-*-* 03:35:00` | once a day, at a time that no change to or from summer time skips or repeats in Europe [L] |

- The import itself decides which account is due (`sync.times`, `src/ingest`); most starts find nothing due. The time between two starts is how
  late a fetch can be after its sync time: at most an hour here. More often is allowed, but each push downloads the whole budget (ADR 0015).
- The times are in the time zone of the machine. For `finance.timer` that makes no difference, so it need not agree with `sync.timezone`.
- systemd may start up to a minute later, its default accuracy [V man].
- **After the machine was off** both timers have `Persistent=true`: a time that was missed is made up for once, soon after the start of the machine, and
  not once for each time missed [V man]. The same holds after sleep [V man]. Both can then be due together; whichever comes first is safe.
- **A sequence that takes longer than an hour** is never doubled. The time that passed meanwhile is made up for directly after it has ended [V man].
  That is a planned time and not a new try.
- The import and the push have `Wants=` and `After=network-online.target`, so that after the start of the machine they wait for the network. This
  matters: a fetch without a network counts as an attempt, and the account is not due again before its next sync time.
- A timer with `OnCalendar=` also waits for `time-sync.target`. That only helps when the machine has a service that waits for the right time
  [V man]. The import and the name of a backup need a right clock.

**Changing a time**, without editing a file of the repository or its copy: a drop-in file `/etc/systemd/system/finance.timer.d/times.conf`, made by
hand or with `systemctl edit finance.timer`. The empty line removes the old time; without it, both hold [V man]:

```ini
[Timer]
OnCalendar=
OnCalendar=*-*-* *:05,35:00
```

A drop-in stays when the copies are replaced by newer ones. Every other setting can be changed in the same way. A directory
`finance-.service.d/` holds for all four services [V man].

**Turning on.** Only the two timers have `[Install]`, with `WantedBy=timers.target`. So a service or the target cannot be turned on by itself, and
`systemctl enable --now finance.timer` does not turn on the backup. `finance-backup.timer` is a step of its own, for a config with the section
`backup`; without it, every start would give exit code 1.

### What a command gets

- **User.** `User=finance` and `Group=finance`, a system user that the user of the app makes for this. It owns the store, the backups and the
  secret files, or can read them through its group, within the rules of `src/secret-refs/SPEC.md`. Commands by hand run as the same user.
- **Environment.** Exactly two variables come from the files: `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`. They hold paths and never a secret. systemd
  adds harmless ones of its own, such as `HOME` and `PATH`. A machine can also set variables for all services [V man], so `UnsetEnvironment=` removes
  the ones that no command may get: `NODE_OPTIONS`, `NODE_DEBUG`, `NODE_DEBUG_NATIVE`, `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_EXTRA_CA_CERTS`. It
  is applied last, after every other source [V man].
- **Secrets** stay files in the directory of `FINANCE_SECRETS_DIR` (ADR 0012). No file uses the credentials of systemd or an `EnvironmentFile=`.
- **Open files.** Only the standard input (`/dev/null`), output and error (both the journal), as the push command asks. No file hands over a socket
  or another open file. The output is no terminal, so no amount or day can be printed.
- **Log.** The lines of the commands go to the journal of the machine. They hold no financial data (§ Output of each SPEC). How long the journal keeps
  them and who may read it are settings of the machine.
- **Time to stop.** After SIGTERM systemd waits for `TimeoutStopSec=` and then sends SIGKILL [V man].

  | Service | Time | Must be longer than |
  |---|---|---|
  | import | 30 minutes | the longest time of `src/import-command/SPEC.md` § Stop signal |
  | push | 5 minutes | `actual.step_timeout_ms` |
  | check, backup | the default of the machine | nothing: SIGTERM ends them at once |

  With the values of `config/example.json` the first is 1632 s and the second 60 s. With higher values in the config, the user of the app raises the
  time in a drop-in. A normal stop takes seconds. The machine can wait that long when it is switched off, and at most 30 minutes in all: then
  systemd forces it [V, read in `reboot.target` and `poweroff.target` of version 259.5 on 2026-12-28].
- `KillMode=mixed` for the push: only the command gets SIGTERM, and what is left after it has ended gets SIGKILL [V man]. So the command itself ends
  the library's process and removes the budget copy.
- `TimeoutStartSec=infinity`: a run has no time limit from systemd. The commands have limits of their own for each request and each step. A limit
  here would end an import in the middle.

### Limits

Every service has the same basic limits, listed under "Common lines" in § Synthetic examples. The most likely threat is a compromised
dependency; the limits narrow what it can reach, and are no complete barrier [L]. What each command still needs:

| Service | May write | Network |
|---|---|---|
| import | the directory of the store | yes: the aggregator, and looking up its name |
| push | the directory of the store, and its work directory | yes: the Actual server, and looking up its name |
| check | the directory of the store: opening it can create or migrate it | none |
| backup | the directory of the backups; the store is only read | none |

- `ProtectSystem=strict` makes everything else read-only, also the repository, the config and the secrets, whatever their modes allow [V man].
- The store's journal files are next to the store. So its directory is named and not the file, and it is best a directory for the store alone.
- The two directories have a `-` before the path: when one is missing, the service still starts [V man]. The command then says so with its own message
  and exit code, for example `directory-missing` and 2 for the backup. No directory is made by the files.
- `RequiresMountsFor=` mounts the disk of the store and of the backups first, when it is known to systemd, and the command does not start when that
  fails [V man].
- **Work directory of the push.** systemd makes `/run/finance-push` before each start, for the user of the service and with mode 0700. It is in memory,
  as ADR 0015 and ADR 0016 advise, and gone after a restart of the machine [V man]. So `actual.work_dir` in the instance config is
  `/run/finance-push`; in any other directory the push cannot write.
  `RuntimeDirectoryPreserve=yes` keeps it after the run. Without it, systemd would delete it, and with it the lock of a push that a person had
  started by hand. A budget copy that a SIGKILL left there stays until the next push, as ADR 0016 accepts.
- **No network** for the check and the backup: `PrivateNetwork=yes` leaves only a loopback device of their own [V man].
- **Which servers** the import and the push reach is not limited here: systemd limits by address, and the addresses behind a name change. The
  commands contact only the hosts of the facts and the config.
- `RestrictAddressFamilies=` allows `AF_UNIX` in all services, and in the import and the push also `AF_INET`, `AF_INET6` and `AF_NETLINK`; the last one
  is used when a name is looked up [L].
- `ProtectHome=yes` empties `/home`, `/root` and `/run/user` for the service, and `PrivateTmp=yes` gives it its own `/tmp` and `/var/tmp` [V man]. So no
  path of a placeholder may lie there, Node.js included.
- `LimitCORE=0`: a crash writes no memory to disk [L], because the memory holds keys and financial data.
- **Left out on purpose:** `MemoryDenyWriteExecute=`, because it does not work with programs that make code while they run [V man], as Node.js does; and
  `SystemCallFilter=`, because which calls Node.js and the library need is not tried [?].
- No file opens a port: there is no `.socket` file, and no command listens.

An older systemd ignores a directive that it does not know, with a warning in its log [V man]. The limit is then missing, and the service runs all the
same. `systemd-analyze verify` shows the warnings.

### Placeholders

What the user of the app fills in, in the copies only. Each one stands for an absolute path.

| Placeholder | Stands for | Synthetic example |
|---|---|---|
| `__NODE__` | the program `node`, in the version of `engines` in `package.json` | `/opt/example-node/bin/node` |
| `__REPOSITORY__` | the directory of this repository | `/opt/example-app` |
| `__CONFIG_FILE__` | the instance config | `/etc/example-app/config.json` |
| `__SECRETS_DIR__` | the directory with the secret files | `/etc/example-app/credentials` |
| `__STORE_DIR__` | the existing directory in which the store is; the path in the secret of `store.path_ref` lies directly in it | `/var/lib/example-app/store` |
| `__BACKUP_DIR__` | the value of `backup.dir` | `/var/lib/example-app/backups` |

- A path holds only letters, digits, `/`, `.`, `_` and `-`. Other characters, for example a space, `%`, `$`, `:`, `"` or `\`, can have a meaning for systemd.
- All but `__NODE__` and `__REPOSITORY__` are outside the repository.
- **A placeholder that is not filled in fails.** It is no absolute path: without `__NODE__` or `__REPOSITORY__` no command runs; without
  `__CONFIG_FILE__` there is no config file of that name, and `__SECRETS_DIR__` is refused as a path that is not absolute, both with exit code 1; and in a
  directory that was not named nothing can be written [L].
- **Never in a file of the repository:** a real path, user, host, address, bank, account or time of an installation, a key, or any other secret.
  A secret is never in the filled copies either.

## Acceptance criteria

The files are built by T125. Its tests read them as text and need no systemd. "The finance units" are the seven files. A directive in a drop-in of a
machine is not seen by any test.

How the tests read the files:

- A test fails when the directory or one of the seven files is missing. It never skips a file or passes over an empty list.
- The expected directives are written in the tests, copied from § Synthetic examples. The tests do not read this SPEC, so a change of the SPEC alone
  never changes what they ask.
- "Directive" includes `Description=`; "file" includes the comments.
- **Order** for DP3 and the invariants: a unit comes after each one in its `After=`, and before each one in its `Before=`. The target also comes after
  each one in its `Wants=`, and the unit in the `Unit=` of a timer comes after the timer. Units that are not finance units are left out.
- **Times** for DP9 are written in the files as a whole number and `min`, which is 60000 ms each.

- [ ] DP1 **Files and form.** `src/deployment/systemd/` holds exactly the seven files of § Files. Every line has one of the forms of § Files, and no line ends
      with `\`. Without `Description=`, the directives of each section, names and values, are exactly those of § Synthetic examples, as a set in which each
      occurs as often as there. Every file has one `Description=` in `[Unit]`, which is not empty.
- [ ] DP2 **Program.** Each service has exactly one `ExecStart=`. It is `__NODE__ --disable-sigusr1 __REPOSITORY__/<entry>`, with `<entry>` from the table of
      § Files. The file `<entry>` exists in the repository. After `__NODE__ ` becomes `node ` and `__REPOSITORY__/` is removed, the value equals the script
      `finance:import`, `finance:push`, `finance:check` or `finance:backup` of `package.json`. No directive of any file holds `restore` or `pnpm`.
- [ ] DP3 **Order.** `finance.target` has in `Wants=` exactly the import, the push and the check. Of the finance units, the import has none in `After=`, the push
      the import, the check the import and the push, and the backup all three. The order between the finance units, as defined above, has no
      circle.
- [ ] DP4 **Failures.** Each service has `Type=oneshot` and `Restart=no`. No file has `Requires=`, `Requisite=`, `BindsTo=`, `PartOf=`, `Upholds=`, `Conflicts=`,
      `OnFailure=`, `OnSuccess=`, `RemainAfterExit=`, `SuccessExitStatus=`, `RestartForceExitStatus=`, a `Condition…=` or an `Assert…=`, and no `Exec…=` but the
      one of DP2.
- [ ] DP5 **Times.** `finance.timer` has `OnCalendar=*-*-* *:05:00` and `Unit=finance.target`; `finance-backup.timer` has `OnCalendar=*-*-* 03:35:00` and
      `Unit=finance-backup.service`. Each has exactly one `OnCalendar=`, `Persistent=true`, and no fourth directive in `[Timer]`, so no other one that sets
      a time. The target has `StopWhenUnneeded=yes`.
- [ ] DP6 **Turning on.** Exactly the two timers have a section `[Install]`, with only `WantedBy=timers.target`. No file but `finance-backup.timer` names
      `finance-backup.service` in a directive.
- [ ] DP7 **User and environment.** Each service has `User=finance`, `Group=finance`, exactly the two `Environment=` directives of § Synthetic examples, and an
      `UnsetEnvironment=` with exactly the five names of § What a command gets. No file has `EnvironmentFile=`, `PassEnvironment=`, or a directive whose name
      starts with `LoadCredential`, `SetCredential` or `ImportCredential`.
- [ ] DP8 **Open files.** Each service has `StandardInput=null`, `StandardOutput=journal` and `StandardError=journal`. No file has `Sockets=`, `OpenFile=`,
      `FileDescriptorStoreMax=` or `TTYPath=`, and there is no `.socket` file.
- [ ] DP9 **Time to stop.** Each service has `TimeoutStartSec=infinity`. `TimeoutStopSec=` of the import is more than
      `(max_pages + 1) × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)` ms, and that of the push more than `step_timeout_ms`, both with
      the values that the test reads from `adapters.enable_banking` and `actual` of `config/example.json`. The push has `KillMode=mixed`. No service has `SendSIGKILL=`, `KillSignal=` or another
      `KillMode=`.
- [ ] DP10 **Files that a command may write.** Each service has `ProtectSystem=strict`, `ProtectHome=yes`, `NoNewPrivileges=yes`, an empty `CapabilityBoundingSet=`,
      `UMask=0077` and `LimitCORE=0`. `ReadWritePaths=` is exactly `-__STORE_DIR__` for the import, the push and the check, and `-__BACKUP_DIR__` for the backup. Only
      the push has `RuntimeDirectory=finance-push`, with mode 0700 and `RuntimeDirectoryPreserve=yes`. No service has another directive that makes or opens
      a directory (`StateDirectory=`, `CacheDirectory=`, `LogsDirectory=`, `ConfigurationDirectory=`, `BindPaths=`), and none has `MemoryDenyWriteExecute=`.
- [ ] DP11 **Network.** The check and the backup have `PrivateNetwork=yes` and `RestrictAddressFamilies=AF_UNIX`, and nothing about `network-online.target`. The
      import and the push have no `PrivateNetwork=`, have `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK`, and have `network-online.target` in both
      `Wants=` and `After=`. No file has a directive whose name starts with `Listen`.
- [ ] DP12 **Placeholders.** Every text of the form `__NAME__` in a file, comments included, is one of the six of § Placeholders. In directives, each `/` belongs to
      a path that starts with a placeholder. No file holds `@`, `%`, `$`, `://`, or an IPv4 address. With the synthetic values of § Placeholders filled in, no
      `__` is left, and every `ExecStart=` has exactly three words, of which the first and the third start with `/`.

## Invariants

Property tests over all files, and over generated paths: `/` and then one or more of the allowed characters (§ Placeholders), without `__`, because a
path such as `/__NODE__` would itself look like a placeholder:

- For any such paths, filling in the placeholders gives files of the same form, with the same names of directives in the same order, without a
  placeholder, and with three words in each `ExecStart=`.
- For any order in which the `Wants=` of the target and the files are read, sorting the three services by their `After=` gives import, push, check.
- Following `Unit=` and `Wants=`, the import, the push and the check are never reached from `finance-backup.timer`, and the backup never from `finance.timer`.

Always true, by review: no file holds a secret or anything about one installation; no file starts a restore; and no service may write the
repository, the config or the secrets.

## Synthetic examples

These are the files themselves: the placeholders are in the repository, and only the `Description=` texts are examples.

**Common lines.** Every service has these in `[Service]`, besides its own lines below:

```ini
Type=oneshot
Restart=no
TimeoutStartSec=infinity
User=finance
Group=finance
Environment=FINANCE_CONFIG=__CONFIG_FILE__
Environment=FINANCE_SECRETS_DIR=__SECRETS_DIR__
UnsetEnvironment=NODE_OPTIONS NODE_DEBUG NODE_DEBUG_NATIVE NODE_TLS_REJECT_UNAUTHORIZED NODE_EXTRA_CA_CERTS
StandardInput=null
StandardOutput=journal
StandardError=journal
UMask=0077
LimitCORE=0
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectProc=invisible
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
SystemCallArchitectures=native
```

**E1 `finance.timer`**

```ini
[Unit]
Description=Finance: import, push and check every hour

[Timer]
OnCalendar=*-*-* *:05:00
Persistent=true
Unit=finance.target

[Install]
WantedBy=timers.target
```

**E2 `finance.target`**

```ini
[Unit]
Description=Finance: import, then push, then check
Wants=finance-import.service finance-push.service finance-check.service
StopWhenUnneeded=yes
```

**E3 `finance-import.service`**

```ini
[Unit]
Description=Finance: import from the banks
Wants=network-online.target
After=network-online.target
RequiresMountsFor=__STORE_DIR__

[Service]
ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/import-command/main.ts
TimeoutStopSec=30min
ReadWritePaths=-__STORE_DIR__
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
# and the common lines
```

**E4 `finance-push.service`**

```ini
[Unit]
Description=Finance: push to Actual Budget
Wants=network-online.target
After=network-online.target finance-import.service
RequiresMountsFor=__STORE_DIR__

[Service]
ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/push-command/main.ts
TimeoutStopSec=5min
KillMode=mixed
RuntimeDirectory=finance-push
RuntimeDirectoryMode=0700
RuntimeDirectoryPreserve=yes
ReadWritePaths=-__STORE_DIR__
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
# and the common lines
```

**E5 `finance-check.service`**

```ini
[Unit]
Description=Finance: check the stored balances
After=finance-import.service finance-push.service
RequiresMountsFor=__STORE_DIR__

[Service]
ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/check-command/main.ts
ReadWritePaths=-__STORE_DIR__
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
# and the common lines
```

**E6 `finance-backup.timer`**

```ini
[Unit]
Description=Finance: backup of the store once a day

[Timer]
OnCalendar=*-*-* 03:35:00
Persistent=true
Unit=finance-backup.service

[Install]
WantedBy=timers.target
```

**E7 `finance-backup.service`**

```ini
[Unit]
Description=Finance: encrypted backup of the store
After=finance-import.service finance-push.service finance-check.service
RequiresMountsFor=__STORE_DIR__ __BACKUP_DIR__

[Service]
ExecStart=__NODE__ --disable-sigusr1 __REPOSITORY__/src/backup-command/main.ts
ReadWritePaths=-__BACKUP_DIR__
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
# and the common lines
```

What happens in five cases, for the check by hand and for the guide (T126):

| Case | Result |
|---|---|
| The import ends with 1 or 2, or by a signal | the push starts after it, then the check; the import is shown as failed; no new try before the next hour |
| The check gives 2 every hour | the import and the push run every hour as before |
| The machine is off from 08:00 to 13:20 | one sequence soon after 13:20, then 14:05 |
| The import runs from 09:05 to 10:20 | the push and the check follow, then one more sequence at once, then 11:05 |
| The backup is due while the import runs | it starts after the import, and after the push and the check when they are waiting then |

## Check by hand

The user of the app does this check once, on a machine with systemd, **before first use**. It does not hold back the merge. No AI session and no
automated test does it. It uses the test store, the test config and synthetic data only, after the checks by hand of the four commands. It can
also cover their steps for a start by a scheduler: H5 of the import command, H4 of the check command and H4 of the backup command.

The result of each step (`ok`, or a generic description of the problem) and the date go in a table in the task file of T125: never a path, user,
host, address, time of a run or real value.

| # | Step | Expected |
|---|---|---|
| H1 | Fill in the copies, then `systemd-analyze verify` on all seven | no message about one of these files |
| H2 | `systemctl start finance-import.service` | only the import runs; its lines are in the journal; `systemctl show -p ExecMainStatus` gives its exit code |
| H3 | `systemctl start finance.target`, twice | both times the push starts after the import has ended, and the check after the push |
| H4 | H3 with an import that ends with 1 (no `ingest.fetch` in the test config), then with 2 (no consent), then ended with `systemctl kill --signal=SIGKILL` | each time the push and the check still run, and the import is shown as failed and does not start again by itself |
| H5 | Turn on `finance.timer` with a drop-in for a time soon, and wait for two planned times; then switch the machine off over a planned time | a sequence at each time; one soon after the machine is on again |
| H6 | `systemctl stop finance-push.service` during a push | it ends with exit code 2; only `actual-lock` is left in `/run/finance-push`, which has mode 0700 |
| H7 | During a push, list the open files of the library's process, as in H8 of the push command | the expected result of that step |
| H8 | Start the backup while the import runs, and once by its timer | it waits for the import; one new file each time; the store has not changed |
| H9 | Give the backup directory another name, start the backup, and give the name back | exit code 2 and the line with `directory-missing` |
| H10 | Read the journal of all steps | no amount, balance, day of a record, description, key, address or path, except that of the config file in a message about the config |

If a step fails, a new task repairs it before first use.

## Config options

No new config option and no new fact. The files have the placeholders of § Placeholders instead. The services rely on these existing fields; all
values are synthetic:

| Name | Use here | Example |
|---|---|---|
| `actual.work_dir` | is `/run/finance-push` when the push is started by its service | `"/run/finance-push"` |
| `actual.step_timeout_ms` | shorter than `TimeoutStopSec=` of the push | `60000` |
| `adapters.enable_banking` | its longest time is shorter than `TimeoutStopSec=` of the import | 50 pages, 2 retries, 10000 ms, 1000 ms: 1632 s |
| `adapters.sb1` | the same, for a bank on the SB1 route (T185, `src/import-command/SPEC.md` § Stop signal on the SB1 route); the files do not change for it | 2 retries, 10000 ms, 1000 ms: 124 s |
| `backup.dir` | the same directory as `__BACKUP_DIR__` | `"/var/lib/example-app/backups"` |

`config/example.json` keeps its own synthetic `work_dir`, because it does not describe a machine with these services.

## Out of scope

Built later, in this order:

- Follow-up task: Deployment: service and timer files for import, push, check and backup (T125, DP1 to DP12).
- Follow-up task: Docs: install guide for Linux with systemd (T126).
- Follow-up task: Deployment: service that starts the alert command. It comes after the alert command itself (`src/alerts/SPEC.md` § Out of scope), and
  adds `finance-alert.service` as the last one in `finance.target`.

Not part of this module:

- A change to a command, its exit codes or what it needs for a start.
- A service or timer for the restore: only a person starts it.
- A service for the planner page, containers, other service managers, and services of a normal login user (`systemctl --user`).
- A script that installs the files or fills in the placeholders. Making the system user, the directories and the secret files.
- Another way to store or hand over a secret, for example the credentials of systemd. That would be a decision of the owner (ADR 0012).
- Copying backups to another place, deleting old ones, and a message when a command fails or a timer does not run.

## Open questions

- None of this was tried with a running systemd [L]. The check by hand is the first try. The limits that could disturb Node.js or the library's native
  add-on most are `PrivateDevices=`, `RestrictAddressFamilies=` and `RestrictNamespaces=`. If one does, a task takes it out of the file and says why.
- Whether the backup waits for a running import follows from how systemd orders waiting starts; the manual describes units that "are being
  started", and a `oneshot` service that runs is in that state [L]. H8 shows it.
- Whether stopping the target by hand during a sequence keeps the timer from starting it again is unknown [?]. § Order and failures therefore says to
  stop the timers first and then the services.
- `SystemCallFilter=` could narrow the services more. Which calls are needed must be tried first [?].
- After sleep, `network-online.target` is still reached and does not wait again [L]. An import just after waking can then find no network, and the
  accounts that were due wait for their next sync time. Accepted for now [U].
- Nothing tells the user of the app that a service failed or that a timer is off [U]. Until the alert command is started by a service, they look
  themselves (T126).
- Whether an hour is the best distance between two sequences shows in use [U]. It can be changed in a drop-in.
- DP9 counts only the aggregator, the one route that the import command has. The task that gives it another route also checks the longest time of that
  route against `TimeoutStopSec=` of the import, and adds it to DP9 [U].
- Whether `LimitCORE=0` also holds for a program of the machine that collects crash reports depends on that program [L].
