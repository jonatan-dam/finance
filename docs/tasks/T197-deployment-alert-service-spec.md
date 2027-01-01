---
id: T197
title: "Deployment: service that starts the alert command, and the SB1 route in the time to stop (spec)"
module: deployment
type: spec-only
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T125, T126, T186, T193]
paths: []
created: 2027-01-01
source: roadmap G7
---
## Goal
`src/deployment/SPEC.md` says how the machine also starts the alert command without a person, as the last one after the import, the push and the check. Roadmap G7 names that command, and the last `Follow-up task:` line of § Out of
scope asks for its service. What the command needs is in § Starting the command of `src/alert-command/SPEC.md`; this SPEC says how the files meet it. The same change brings DP9 up to date, which counts only the aggregator although the
import command also has the SB1 route (T186). Text only: no service file, test or code.

In scope:
- `finance-alert.service`: its entry file, its place in `finance.target`, and `After=` the import, the push and the check. It runs whatever the others ended with.
- What happens when the config has no `alerts.mail_server`: the command then gives exit code 1 at every start. The SPEC says what the user of the app sees, and that this keeps no other command from running.
- The order of the backup and the alert command, so that the order of all units has no circle.
- What the service may write and reach: the directory of the store, the mail server and looking up its name. Its time to stop and its time limit for a run, by § Stop signal and longest time of `src/alert-command/SPEC.md`.
- The criteria DP1 to DP12, the invariants, the synthetic examples, the table of cases and the check by hand, wherever they count or name the files, the services or the order. Also the places outside them that say that the alert
  command does not exist yet or that there are four services, and the same in `src/deployment/CLAUDE.md`.
- DP9: `TimeoutStopSec=` of the import is also more than the longest time of § Stop signal on the SB1 route (`src/import-command/SPEC.md`), with the values of `adapters.sb1` in `config/example.json`. The open question that calls the
  aggregator the one route goes.
- Which approved tests and helpers must change for this, by name, and what changes in each. T198 changes no other one.
- § Out of scope: `Follow-up task:` lines for T198 (the file and its tests) and T199 (the two runbooks), and T125 and T126 marked as done. The line on the service in `src/alert-command/SPEC.md` § Out of scope stays true or is corrected.

Not in this task:
- The service file, the target, the tests and the runbooks.
- A change to the alert command, its exit codes or what it needs for a start, and a change to any other command.
- A timer of its own for the alerts, a new placeholder, a new config option, and a message when a service fails or a timer is off.
- Another way to store or hand over the mail password. It stays a secret file (ADR 0012, ADR 0025).

## Acceptance criteria (copied from the approved SPEC section)
T198 builds and tests these; this task changes their text only. DP4 to DP8 and DP12 are unchanged.

- [ ] DP1 **Files and form.** `src/deployment/systemd/` holds exactly the eight files of § Files. Every line has one of the forms of § Files, and no line ends
      with `\`. Without `Description=`, the directives of each section, names and values, are exactly those of § Synthetic examples, as a set in which each
      occurs as often as there. Every file has one `Description=` in `[Unit]`, which is not empty.
- [ ] DP2 **Program.** Each service has exactly one `ExecStart=`. It is `__NODE__ --disable-sigusr1 __REPOSITORY__/<entry>`, with `<entry>` from the table of
      § Files. The file `<entry>` exists in the repository. After `__NODE__ ` becomes `node ` and `__REPOSITORY__/` is removed, the value equals the script
      `finance:import`, `finance:push`, `finance:check`, `finance:alert` or `finance:backup` of `package.json`, the one of the same command. No directive of any
      file holds `restore` or `pnpm`.
- [ ] DP3 **Order.** `finance.target` has in `Wants=` exactly the import, the push, the check and the alert command. Of the finance units, the import has none
      in `After=`, the push the import, the check the import and the push, the alert command the import, the push and the check, and the backup all four.
      The order between the finance units, as defined above, has no circle.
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
- [ ] DP9 **Time to stop.** Each service has `TimeoutStartSec=infinity`. `TimeoutStopSec=` of the import is more than each of these two times:
      `(max_pages + 1) × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)` ms with the values of `adapters.enable_banking`, and
      `2 × (request_timeout_ms + 4000) + 3 × ((max_retries + 1) × request_timeout_ms + max_retries × retry_backoff_ms)` ms with those of `adapters.sb1`. That of
      the push is more than `actual.step_timeout_ms`. The test reads all these values from `config/example.json`; only the 4000 is written in it (the waits
      between the tries to save a new token, `src/import-command/SPEC.md` § Stop signal on the SB1 route). No other service has `TimeoutStopSec=`. The push has
      `KillMode=mixed`. No service has `SendSIGKILL=`, `KillSignal=` or another `KillMode=`.
- [ ] DP10 **Files that a command may write.** Each service has `ProtectSystem=strict`, `ProtectHome=yes`, `NoNewPrivileges=yes`, an empty `CapabilityBoundingSet=`,
      `UMask=0077` and `LimitCORE=0`. `ReadWritePaths=` is exactly `-__STORE_DIR__` for the import, the push, the check and the alert command, and `-__BACKUP_DIR__` for
      the backup. Only the push has `RuntimeDirectory=finance-push`, with mode 0700 and `RuntimeDirectoryPreserve=yes`. No service has another directive that makes or opens
      a directory (`StateDirectory=`, `CacheDirectory=`, `LogsDirectory=`, `ConfigurationDirectory=`, `BindPaths=`), and none has `MemoryDenyWriteExecute=`.
- [ ] DP11 **Network.** The check and the backup have `PrivateNetwork=yes` and `RestrictAddressFamilies=AF_UNIX`, and nothing about `network-online.target`. The
      import, the push and the alert command have no `PrivateNetwork=`, have `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK`, and have
      `network-online.target` in both `Wants=` and `After=`. No file has a directive whose name starts with `Listen`.
- [ ] DP12 **Placeholders.** Every text of the form `__NAME__` in a file, comments included, is one of the six of § Placeholders. In directives, each `/` belongs to
      a path that starts with a placeholder. No file holds `@`, `%`, `$`, `://`, or an IPv4 address. With the synthetic values of § Placeholders filled in, no
      `__` is left, and every `ExecStart=` has exactly three words, of which the first and the third start with `/`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** `src/deployment/SPEC.md` has `finance-alert.service` (E8) as the last one of `finance.target`, § Alerts without mail settings, the backup after the alert
  command, both routes of the import in DP9, § Approved tests that change, and H11 and H12 of the check by hand. `src/deployment/CLAUDE.md` and the two lines on
  the service in `src/alert-command/SPEC.md` follow it. Commit "T197: hand-off spec".
- **Next step:** the spec gate, then T198.
- **Failing checks:** none.
- **Files changed:** `src/deployment/SPEC.md`, `src/deployment/CLAUDE.md`, `src/alert-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The service is the last one in `finance.target`, as `src/deployment/SPEC.md` § Order and failures and § Out of scope already say. It gets no timer of its own. [V] (read there on 2027-01-01)
- `finance.target` always asks for the service, also on a machine without mail settings. Exit code 1 then shows that no alert can be sent, and nothing else is affected. Recommended, because a step of its own to turn it on could be
  forgotten without anybody noticing. The spec phase may choose otherwise and says why. [U]
- The service needs the network, unlike the check, and writes only the directory of the store, where the list of sent alerts is. [V] (read in `src/alert-command/SPEC.md` § Effect on the store and § Imports and disk on 2027-01-01)
- The mail server is no new outside host: the owner chose it as the channel, and the private config names it (ADR 0025). No port is opened. [V] (read there on 2027-01-01)
- With the example values the SB1 route needs 124 s and the aggregator 1632 s, so `TimeoutStopSec=30min` stays. [V] (read in `src/import-command/SPEC.md` § Stop signal on the SB1 route on 2027-01-01)
- The criteria keep their numbers DP1 to DP12 and are changed in place, because the tests name them. [U]
- What systemd does keeps the labels that the SPEC has. Nothing was tried with a running systemd. [U]
- Spec phase: `finance.target` always asks for the alert command, as recommended above. The failed service is the sign that no alert can be sent. [U]
- The backup is also `After=` the alert command. Without that, both could start at once after the check; a save that fails while the backup reads the store would
  send the same mail twice. The price is that a backup that is due then waits for it. [U]
- The alert command gets no `TimeoutStopSec=`, because SIGTERM ends it at once, and no time limit for a run: its longest time grows with the number of banks and
  accounts, and the limit would differ from that of every other service. [U]
- DP9 also says that no service but the import and the push has `TimeoutStopSec=`. DP1 asks the same already; now it has a name of its own. [U]
- The comment on the common lines in the files of T125 becomes "The same in every service.", so that the next service changes no other file. [U]
- The results of the check by hand go in a table in the task file of T198 and not of T125, because the check now needs the alert service. H11 and H12 are
  new; the other steps keep their numbers. [U]
- After a refused login the user of the app stops `finance.timer` or takes `alerts.mail_server` out of the config. The second way keeps the imports running. T199
  asks for the timer; the guide can name both. [U]
- The table of § Limits also names the API of the SB1 route for the import, which was missing since T186. No file changes for it. [V] (read in
  `src/import-command/SPEC.md` § Entry file for the SB1 route on 2027-01-01)
- Twelve criteria, as before, so the task is not split. No new fact, config option or ADR. [U]

## Before first use
- H1 to H12 of `src/deployment/SPEC.md` § Check by hand, once T198 is built, by the user of the app and never by an AI session.
