---
id: T198
title: "Deployment: service file that starts the alert command"
module: deployment
type: feature
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T197]
paths: []
created: 2027-01-01
source: roadmap G7
---
## Goal
After the user of the app has installed the files, `finance.timer` starts the import, the push, the check and then the alert command, without a person. `src/deployment/systemd/` gets `finance-alert.service`, and `finance.target` asks for
it, as `src/deployment/SPEC.md` § Services and timers says since T197. The tests of T125 check the new file like the others, and DP9 also counts the longest time of the SB1 route.

Not in this task:
- The runbooks (T199).
- A change to a command, to `package.json` or to `config/example.json`, and any new dependency.
- A change to what the other services may write or reach, or to the times of the two timers.
- Installing, enabling or starting a service on any machine.

## Acceptance criteria (copied from the approved SPEC section)
How the tests read the files, and which approved tests and helpers change, is in `src/deployment/SPEC.md` § Acceptance criteria and § Approved tests that change.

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
- **Phase and state:** implement phase done; all four steps of the plan are carried out. DP1 to DP12 are met: 162 of 162 tests in `src/deployment` pass.
- **Done:** commits "T198: add the service file of the alert command", "T198: the sequence asks for the alert command and the backup waits for it" and
  "T198: descriptions and comments name the alert command". The two diffs of step 4 show only the lines that the plan names.
- Done in the tests phase, commit "T198: hand-off tests"; these tests are frozen now:
  - `src/deployment/systemd-files.test.ts`: DP1 to DP12 for the eight files. New: the rows of the alert command (DP1, DP2, DP3, DP10, DP11), the time of the SB1 route
    and "only the import and the push have a TimeoutStopSec=" (both DP9).
  - `src/deployment/systemd-files.properties.test.ts`: the three invariants, with the alert command as the last of four services (also DP3, DP6 and DP12).
  - `tests/helpers/deployment.ts`: the constant `ALERT`, and `SERVICES` with it; no test of its own.
- Proof: 162 tests in 2 files pass with the throwaway implementation. Shown to fail: 44 on the stubs, 10 on 17 deliberate faults, 0 by the type check only. Not checked (names that existed before): 108. Slow (over 1 s): none.
- **Next step:** the review and the merge gate. Then T199 (the runbooks).
- **Failing checks:** the parts of `pnpm check` were run one by one. Typecheck, lint, tool tests (474), golden tests (11), fixtures, secrets and the public check pass.
  Two parts fail in the AI sandbox, as § Risks of the plan expects: `format:check` cannot read a placeholder file of the sandbox (`.mcp.json`, not in the repository),
  and 9 tests of B11 and B14 in `src/actual-sync` fail (19964 other tests pass). `pnpm check` as a whole was therefore not seen green here; run it outside the sandbox.
- **Files changed:** `src/deployment/systemd/finance-alert.service` (new), `finance.target`, `finance.timer`, `finance-import.service`, `finance-push.service`,
  `finance-check.service` and `finance-backup.service` in the same directory, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The spec phase copies the criteria of T197 and adds only what is missing for a test. [U]
- The tests phase changes only the approved tests and helpers that the SPEC names since T197; they say that there are seven files and four services. The implement phase changes no test. [U]
- In the existing service files only what the SPEC of T197 asks for changes, and the comment that says "all four services". [U]
- The tests read the files as text and need no systemd, as in T125. [U]
- The file holds placeholders and generic names only: no mail server, address, path or user of an installation. [U]

Decided in the spec phase, without an interview:

- The criteria are those of T197, word for word. Compared with the seven files, the approved tests and helper, `package.json`, `config/example.json` and § Starting the
  command of `src/alert-command/SPEC.md`, none is missing and § Approved tests that change is complete. Read on 2027-01-01; no test was run. [V]
- The SPEC now also says that the new test of the SB1 route in DP9 passes before the service file exists, and that with the example values no time fails it alone. For the
  proof of the tests, a `TimeoutStopSec=` of the import of 2 minutes (120 s) makes it fail, together with the one of the aggregator. [V] (124 s and 1632 s, calculated
  from `config/example.json` on 2027-01-01)
- Tests phase: the title of the DP9 test for the aggregator now names it, as the SPEC allows; what it asks is the same. [U]
- No limit, time or order differs from T197: the alert command writes only the directory of the store, and has the network for the mail server. [U]
- Twelve criteria, as before, and one new file, so the task is not split. No new fact, config option or ADR. [U]
- Plan phase: the new file has the layout of `finance-push.service`, and the changed texts are those of the examples in the SPEC. The runbooks stay as they are until T199. [U]
- Implement phase: no deviation from the plan. The failures of B11 and B14 are taken as those of the sandbox, because this task changes no code and the
  same tests are in `docs/STATUS.md` § Known limits. [L]

## Before first use
- The check by hand of `src/deployment/SPEC.md` on a machine with systemd, now with the alert service, after the check by hand of `src/alert-command/SPEC.md`. It can also cover H7 of that check. Synthetic data only, by the user of the
  app, never by an AI session. The result is `ok` or a generic description of the problem: never a path, user, host, address, time of a run or real value.

| Step | Result | Date |
|---|---|---|
| H1 | | |
| H2 | | |
| H3 | | |
| H4 | | |
| H5 | | |
| H6 | | |
| H7 | | |
| H8 | | |
| H9 | | |
| H11 | | |
| H12 | | |
| H10 (last) | | |
