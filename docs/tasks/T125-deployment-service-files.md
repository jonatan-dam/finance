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
- **Phase and state:** merge gate: status written as merged
- **Done:** the seven files of the SPEC, in the commits `T125: add the four service files` and `T125: add the target and the two timers`. The 138 tests of
  `src/deployment` pass. The four services were compared: only the lines that the SPEC gives to one service differ.
- **Next step:** the code review and the security review of the branch, then the merge gate. The check by hand H1 to H10 comes before first use.
- **Failing checks:** `pnpm test`: 9 of 16426 tests fail, all of B11 and B14 in `src/actual-sync`, which are known to fail in the AI sandbox only
  (`docs/STATUS.md`); so `pnpm check` as one command does not pass here. Its parts were run one by one: `format:check` reports only a placeholder file of
  the sandbox that it cannot read, and `typecheck`, `lint`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** `src/deployment/systemd/` (`finance-import.service`, `finance-push.service`, `finance-check.service`, `finance-backup.service`,
  `finance.target`, `finance.timer`, `finance-backup.timer`), `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase copies the criteria of T124 and adds only what is missing for a test. [U]
- The files are in `src/deployment/`, where the implement phase may write them. [U]
- The files hold placeholders and generic names only: no real path, user name, host or time of an installation. [U]
- The tests read the files and need no systemd, because the machine that runs the checks may not have it. A check with systemd's own tool is
  part of the check by hand. [U]
- One test makes sure that no file starts the restore program, because only a person may do that. [U]

Decided in the implement phase:

- No deviation from the plan. Each file has one comment at the top, and the services have two more that separate the common lines from their own. [U]

Decided in the plan phase:

- The 31 common lines are written out in each of the four services. A shared drop-in would be an eighth file, which DP1 refuses. [U]
- The implement phase runs `pnpm vitest run src/deployment` after each step, because `pnpm check:fast` can pass without these tests: they read the
  files from disk and do not import them. [L]

Decided in the tests phase:

- There are no stubs, because the module has no public API. So until the files exist every new test fails, and `pnpm check` with it. [U]
- DP1 also compares the names of the sections, so a section without directives that the examples do not have is refused. [U]
- "Holds `restore` or `pnpm`" (DP2) is checked in small letters, as the criterion writes it, in directives and not in comments. [U]
- For "each `/` belongs to a path that starts with a placeholder" (DP12), a path is an unbroken run of the characters that a path may hold,
  without a leading `-`. `Description=` is a directive, so a text such as `import/push` there is refused. [U]

- The question to the owner of 2026-12-29, to restart the task runner and unblock this task, is closed here, because the runner has started the tests phase again. That
  the runner itself is a new process was not checked. If it refuses the proof once more with the same reason, the remedy is the same: `pnpm task stop`, wait until it
  has ended, `pnpm task unblock T125`, then `pnpm task auto`. [U]
- `main` is ahead of this branch and has the SB1 route in the import command (T186). Its changes leave DP1 to DP12, `config/example.json`, `package.json` and the proof script
  as they are here. Its SPEC gives that route 124 s after a stop signal, so `TimeoutStopSec=30min` still fits. Compared with the local `main` on 2027-01-01. [V]
- Why the question: the runner said that `.scratch/impl` may hold implementation files only and named the seven files of the SPEC. `isCode` in
  `scripts/prove-tests.mjs` accepts those paths since #315, and `pnpm test:prove` in this branch passes with the same files. Run on 2026-12-29. [V]
- The cause: `scripts/task.mjs` loads that script once, when the runner starts. The lock file of the runner gives 2026-12-28 17:46 UTC as its start, and #315 is
  from 2026-12-29 18:03 UTC, so the running process still has the older check. Read on 2026-12-29. [V]
- Not chosen as a way around it: a throwaway implementation under other paths or in script files, because the tests read the seven files themselves, and a proof
  without them proves nothing. [U]

Decided in the spec phase, without an interview:

- Both earlier questions about the proof of the tests are settled. `isCode` in `scripts/prove-tests.mjs` accepts `.service`, `.timer` and `.target` files in
  `src/<module>/systemd/` (#315), and `main` with that change is merged into this branch. The seven files of the SPEC have such paths. Read in the
  script of this branch on 2026-12-29; no proof was run, because there are no tests yet. [V]
- The merge changed nothing that the criteria rely on: the four scripts of DP2, their entry files, and the values of `adapters.enable_banking` and
  `actual` for DP9 are the same as before it. Compared on 2026-12-29. [V]
- The config also has `adapters.sb1`. DP9 leaves it out, because the import command has no route for it yet; the SPEC has an open question. [U]
- Not chosen as a way around it: a program that writes the files, because the SPEC says that the module holds no program; tests that pass while the files are
  missing, because they prove nothing; and the type `chore`, because that has no tests phase and no security review. [U]
- DP1, DP3, DP5 and DP9 have a clearer text and are not loosened: DP1 names the values too, the order of DP3 is defined above the criteria, DP5 allows
  only the three directives of the examples in `[Timer]`, and DP9 names the sections of the config. [U]
- The generated paths of the invariants hold no `__`: a path such as `/__NODE__` has only allowed characters, and "without a placeholder" would then be
  false for a right file. [U]
- The tests hold the expected directives themselves and do not read the SPEC. [U]
- 12 criteria, so no split. No ADR, no new fact and no new config option. [U]

## Follow-ups
Follow-up task: Deployment: count the SB1 route in the time to stop

- The open question of `src/deployment/SPEC.md` that says the aggregator is the one route of the import command is out of date: the command also
  has the SB1 route (T186). DP9 and its test cover only `adapters.enable_banking`. The follow-up corrects the text and adds the longest time of
  the SB1 route to DP9 and its test. This also replaces the reason in the decision above that the command has no route for it yet. That
  `TimeoutStopSec=30min` still fits is in the decisions of the tests phase. [V]

## Before first use
- The check by hand of `src/deployment/SPEC.md` on a machine with systemd, with the test store, the test config and synthetic data only. It
  is done after the checks by hand of the four commands, and it can also cover their steps for a start by a scheduler: H5 of the import
  command, H4 of the check command and H4 of the backup command.
