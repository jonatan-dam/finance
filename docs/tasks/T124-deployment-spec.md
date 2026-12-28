---
id: T124
title: "Deployment: systemd services and timers that start the commands (spec)"
module: deployment
type: spec-only
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T081, T094, T114, T120, T122]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
Create `src/deployment/SPEC.md` and `src/deployment/CLAUDE.md` for the systemd service and timer files with which a Linux machine starts the commands
of the app in the right order without a person: import, then push, then check, and a backup after an import. Roadmap G7 asks for these files. The
requirements for whoever starts a command already exist in § Starting the command of `src/import-command/SPEC.md`, `src/push-command/SPEC.md`,
`src/check-command/SPEC.md` and `src/backup-command/SPEC.md`; this SPEC says how the files meet them. The alert command does not exist yet, so the SPEC
gives it its place in the order and a follow-up task. No code and no service files.

In scope:
- Which files there are, their names, where they are in the repository, and which program and options each service starts.
- The order, and what happens to the later commands when an earlier one ends with exit code 1 or 2 or by a signal: a failed import or an
  exit code 2 that stays does not keep the push, the check or the backup from running. No command is started again before its next planned time.
- How often each timer starts, what happens after the machine was off, and how the user of the app changes a time without editing a file of the
  repository.
- What the services give a command: the system user, the two variables `FINANCE_CONFIG` and `FINANCE_SECRETS_DIR`, no secret in an argument or in the
  environment, no other open files, and a waiting time after the stop signal that is long enough for the import and the push.
- Which limits of systemd on files, network and rights the services use, and what each command still needs to write or reach.
- What the user of the app fills in, with placeholders only, and what must never be in the files.
- At most 12 acceptance criteria that a test can check by reading the files as text, invariants, one synthetic example for each file, and a check by hand
  on a machine with systemd.
- § Out of scope, with a `Follow-up task:` line for each later piece in the order in which they must be built: the files (T125), the install guide
  (T126), and starting the alert command, which comes after the alert command itself (`src/alerts/SPEC.md` § Out of scope).

Not in this task:
- The service and timer files, their tests and the install guide.
- Any change to a command, to its exit codes or to its requirements for a start.
- The alert command, and how a mail is sent.
- A service or timer for the restore: only a person starts it (`src/backup-command/SPEC.md` § Entry file of the restore).
- A service for the planner page, containers, other service managers, and copying backups to another place.

## Acceptance criteria (copied from the approved SPEC section)
These are the criteria of the files, which T125 builds. This task itself has no code.

- [ ] DP1 **Files and form.** `src/deployment/systemd/` holds exactly the seven files of § Files. Every line has one of the forms of § Files, and no line ends
      with `\`. Without `Description=`, the directives of each section are exactly those of § Synthetic examples, as a set in which each occurs as often as
      there. Every file has one `Description=` in `[Unit]`, which is not empty.
- [ ] DP2 **Program.** Each service has exactly one `ExecStart=`. It is `__NODE__ --disable-sigusr1 __REPOSITORY__/<entry>`, with `<entry>` from the table of
      § Files. The file `<entry>` exists in the repository. After `__NODE__ ` becomes `node ` and `__REPOSITORY__/` is removed, the value equals the script
      `finance:import`, `finance:push`, `finance:check` or `finance:backup` of `package.json`. No directive of any file holds `restore` or `pnpm`.
- [ ] DP3 **Order.** `finance.target` has in `Wants=` exactly the import, the push and the check. Of the finance units, the import has none in `After=`, the push
      the import, the check the import and the push, and the backup all three. The graph of `Wants=`, `After=` and `Unit=` between the finance
      units, with each `Before=` turned around, has no circle in its order.
- [ ] DP4 **Failures.** Each service has `Type=oneshot` and `Restart=no`. No file has `Requires=`, `Requisite=`, `BindsTo=`, `PartOf=`, `Upholds=`, `Conflicts=`,
      `OnFailure=`, `OnSuccess=`, `RemainAfterExit=`, `SuccessExitStatus=`, `RestartForceExitStatus=`, a `Condition…=` or an `Assert…=`, and no `Exec…=` but the
      one of DP2.
- [ ] DP5 **Times.** `finance.timer` has `OnCalendar=*-*-* *:05:00` and `Unit=finance.target`; `finance-backup.timer` has `OnCalendar=*-*-* 03:35:00` and
      `Unit=finance-backup.service`. Each has exactly one `OnCalendar=`, `Persistent=true`, and no other directive that sets a time. The target has
      `StopWhenUnneeded=yes`.
- [ ] DP6 **Turning on.** Exactly the two timers have a section `[Install]`, with only `WantedBy=timers.target`. No file but `finance-backup.timer` names
      `finance-backup.service` in a directive.
- [ ] DP7 **User and environment.** Each service has `User=finance`, `Group=finance`, exactly the two `Environment=` directives of § Synthetic examples, and an
      `UnsetEnvironment=` with exactly the five names of § What a command gets. No file has `EnvironmentFile=`, `PassEnvironment=`, or a directive whose name
      starts with `LoadCredential`, `SetCredential` or `ImportCredential`.
- [ ] DP8 **Open files.** Each service has `StandardInput=null`, `StandardOutput=journal` and `StandardError=journal`. No file has `Sockets=`, `OpenFile=`,
      `FileDescriptorStoreMax=` or `TTYPath=`, and there is no `.socket` file.
- [ ] DP9 **Time to stop.** Each service has `TimeoutStartSec=infinity`. `TimeoutStopSec=` of the import is more than
      `(max_pages + 1) × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)` ms, and that of the push more than `step_timeout_ms`, both with
      the values that the test reads from `config/example.json`. The push has `KillMode=mixed`. No service has `SendSIGKILL=`, `KillSignal=` or another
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

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** the SPEC and `CLAUDE.md` of `src/deployment` (DP1 to DP12, invariants, examples E1 to E7, a check by hand H1 to H10).
  Commit: `T124: hand-off spec`.
- **Next step:** the spec gate. After the merge T125 builds the files and their tests, and then T126 writes the install guide.
- **Failing checks:** none (`pnpm public:check` passes; no code changed, so no test was run).
- **Files changed:** `src/deployment/SPEC.md`, `src/deployment/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The tasks T120 and T122 left these files for the time when all commands that they start exist. They are specified now without the alert
  command, because that one waits for the owner's decision on how a mail is sent (`src/alerts/SPEC.md` § Open questions), and nothing in
  the files for the other commands depends on it. The goal stays open until the alert command is started too. [U]
- A module of its own, `src/deployment`, holds the SPEC and the files, because every SPEC is in a directory under `src/`. It holds no program of the
  app, and no other module imports from it. [U]
- The goal names the import, push, check and alert commands. The backup gets a timer of its own that the user of the app turns on separately, because
  `src/backup-command/SPEC.md` expects a scheduler, and a config without the section `backup` would give exit code 1 at every start. [U]
- The secrets stay files in the directory of `FINANCE_SECRETS_DIR` (ADR 0012). Another way to store or hand over a secret, for example one of systemd
  itself, would be a decision of the owner and is not proposed. [U]
- What the SPEC says about how systemd behaves gets a label: [V] only with a dated primary source, for example the manual of the version that was
  read; else [L]. How units that belong together run in order, also after one of them fails, is the main thing to look up. [U]
- The files open no listening port and name no new outside host. [U]

Decided in the spec phase, without an interview:
- What systemd does was read in the manual pages of version 259.5 on the development machine on 2026-12-28. [V] Nothing was tried with a running
  systemd: the check by hand is the first try. [L]
- One timer starts a target that asks for the import, the push and the check with `Wants=`; the services are ordered with `After=`. A later command then
  waits for the earlier one and runs whatever its result was. [V] (`systemd.unit`, `Before=, After=` and `Wants=`) One service with three
  programs was not chosen: it would hide the exit code of each command, and all three would have the same rights. [U]
- The sequence starts every hour and not every 15 minutes, the example of the import command, because each push downloads the whole budget. [U]
- The backup is once a day at 03:35, half an hour away from the sequence, and waits for the other commands when they are running. [U]
- Both timers make up once for a time that was missed while the machine was off. [U]
- The files hold six placeholders and are filled in as copies in `/etc/systemd/system/`. The user is `finance` in every installation. Changes go in
  drop-in files. [U]
- systemd makes the work directory of the push, `/run/finance-push`, in memory, and keeps it between runs, so that it never deletes the lock of a push
  started by hand. `actual.work_dir` has to name it. T126 therefore needs no step to make that directory, only one to name it in the config. [U]
- A missing directory does not keep a service from starting, so that the command reports it with its own line and exit code, as H4 of the check by hand of
  the backup command expects. [U]
- The check and the backup get no network. The hosts of the import and the push are not limited, because systemd limits by address only. [U]
- `MemoryDenyWriteExecute=` is left out because Node.js makes code while it runs. [L] `SystemCallFilter=` is left out until somebody has tried which
  calls are needed. [?]
- 12 criteria, so no split: the files (T125) and the guide (T126) are already separate tasks. [U]
- No ADR, no new fact and no new config option: ADR 0012, 0015, 0016 and 0019 cover the secrets, the work directory and the outside scheduler. [U]
