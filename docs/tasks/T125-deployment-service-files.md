---
id: T125
title: "Deployment: service and timer files for import, push, check and backup"
module: deployment
type: feature
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T124]
paths: []
created: 2026-12-28
source: roadmap G7
---
## Goal
The repository has the systemd service and timer files that `src/deployment/SPEC.md` § Services and timers describes (T124). After the user of the app has
installed them, the machine starts the import, the push and the check in that order without a person, and a backup when its timer is turned
on. Each service starts `node` with the entry file of the command itself, as § Starting the command of the four commands asks. Tests read
the files as text and check them against the SPEC and against the entry files that exist in the repository.

Not in this task:
- The install guide (T126).
- Starting the alert command: it does not exist yet, and its service is a later task.
- A service or timer for the restore, and a service for the planner page.
- Any change to a command or to `package.json`, and any new dependency.
- Installing, enabling or starting a service on any machine.

## Acceptance criteria (copied from the approved SPEC section)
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

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec, blocked: the SPEC is ready, but this branch needs the newest `main` before its tests phase (the OWNER line under Decisions).
- **Done:** the SPEC of T124 made exact where a test needed it, and DP1 to DP12 copied here (first session). The second session found that the runner
  change is on `main` (#315), compared `main` with what the criteria rely on, and added one open question to the SPEC. Commits: `T125: hand-off spec`.
- **Next step:** the owner merges `main` into this branch and unblocks the task. Then check that `isCode` in `scripts/prove-tests.mjs` names `systemd`,
  remove the OWNER line, and end the spec phase as done: the SPEC needs no further change.
- **Failing checks:** none known; no code changed, so no test was run. That the older script refuses these files was read in the script, not tried.
- **Files changed:** `src/deployment/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase copies the criteria of T124 and adds only what is missing for a test. [U]
- The files are in `src/deployment/`, where the implement phase may write them. [U]
- The files hold placeholders and generic names only: no real path, user name, host or time of an installation. [U]
- The tests read the files and need no systemd, because the machine that runs the checks may not have it. A check with systemd's own tool is
  part of the check by hand. [U]
- One test makes sure that no file starts the restore program, because only a person may do that. [U]

Decided in the spec phase, without an interview:

OWNER: Will you merge the newest `main` into the branch of T125 before its tests phase? The proof of the tests accepts systemd files on `main` since #315, but this branch still has the older `scripts/prove-tests.mjs`. `pnpm test:prove` in the tests phase runs the script of the branch, the runner merges `main` only at the merge gate, and a session may not merge. Recommended: yes, by hand, with the `docs/STATUS.md` of `main` where that file conflicts (the only conflict on 2026-12-29); then unblock the task. Unblocking without the merge does not solve it.

- The first question, whether the proof may accept systemd files as implementation, is answered: yes. `isCode` on `main` accepts `.service`, `.timer` and
  `.target` files in `src/<module>/systemd/`, with a test (#315). The seven files of the SPEC have such paths. Read on 2026-12-29, not run. [V]
- `main` has changed nothing that the criteria rely on: the four scripts of DP2, and the values of `adapters.enable_banking` and `actual` for DP9, are
  the same as on this branch. Compared on 2026-12-29. [V]
- The config on `main` also has `adapters.sb1`. DP9 leaves it out, because the import command has no route for it yet; the SPEC has an open question. [U]
- Not chosen as a way around it: a program that writes the files, because the SPEC says that the module holds no program; tests that pass while the files are
  missing, because they prove nothing; and the type `chore`, because that has no tests phase and no security review. [U]
- DP1, DP3, DP5 and DP9 have a clearer text and are not loosened: DP1 names the values too, the order of DP3 is defined above the criteria, DP5 allows
  only the three directives of the examples in `[Timer]`, and DP9 names the sections of the config. [U]
- The generated paths of the invariants hold no `__`: a path such as `/__NODE__` has only allowed characters, and "without a placeholder" would then be
  false for a right file. [U]
- The tests hold the expected directives themselves and do not read the SPEC. [U]
- 12 criteria, so no split. No ADR, no new fact and no new config option. [U]

## Before first use
- The check by hand of `src/deployment/SPEC.md` on a machine with systemd, with the test store, the test config and synthetic data only. It
  is done after the checks by hand of the four commands, and it can also cover their steps for a start by a scheduler: H5 of the import
  command, H4 of the check command and H4 of the backup command.
