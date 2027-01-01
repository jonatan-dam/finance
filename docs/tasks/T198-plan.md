# Plan: T198 Deployment: service file that starts the alert command

Source: `src/deployment/SPEC.md` § Files, § Synthetic examples (E1, E2, E7, E8 and the common lines) and the last paragraph of § Approved tests that
change. Approved tests, frozen: `src/deployment/systemd-files.test.ts`, `src/deployment/systemd-files.properties.test.ts` and
`tests/helpers/deployment.ts`.

State at plan time [V] (local run, 2027-01-01): `pnpm vitest run src/deployment` runs 162 tests in 2 files; 44 fail and 118 pass. The entry file
`src/alert-command/main.ts` and the script `finance:alert` exist.

## Steps (at most 7)
1. The new service: `src/deployment/systemd/finance-alert.service`. Done when the file has the directives of E8 and all 31 common lines, and the only
   tests that still fail are those about `Wants=` of the target and `After=` of the backup.
   - Start from a copy of `finance-push.service`, which has the same layout: the comment at the top, `[Unit]`, `ExecStart=`, the common lines, then the
     lines under "Only for this service.".
   - `[Unit]`: `Description=Finance: send the alerts that are due`, `Wants=network-online.target`, `After=` the network, the import, the push and the
     check, and `RequiresMountsFor=__STORE_DIR__`.
   - Under "Only for this service." only `ReadWritePaths=-__STORE_DIR__` and `RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK`. Take out
     `TimeoutStopSec=`, `KillMode=` and the three `RuntimeDirectory…=` lines of the push.
   - The comment above the common lines is "# The same in every service.".
   - No comment about the mail settings with a host, an address or an `@` (DP12).
2. The sequence and the backup: `finance.target` and `finance-backup.service`. Done when `pnpm vitest run src/deployment` is green (162 tests).
   - `Wants=` of the target and `After=` of the backup each get `finance-alert.service` as the last word.
3. The texts that no test reads: `finance.target`, `finance.timer` and the four older services. Done when
   `grep -rn "all four services" src/deployment/systemd` finds nothing and the tests are still green.
   - `Description=` of the target: `Finance: import, then push, then check, then alerts`; of `finance.timer`:
     `Finance: import, push, check and alerts every hour`.
   - In the import, the push, the check and the backup, "# The same in all four services." becomes "# The same in every service.".
4. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `git diff --no-index` of the new file with `finance-push.service`: only the description, `After=`, the entry file and the five lines named in step 1 differ.
   - `git diff` of the older files shows only the lines of steps 2 and 3, and no change to a test, helper, SPEC, `package.json`, config or command.

## Files to touch
- `src/deployment/systemd/finance-alert.service` (new): E8 with the common lines.
- `src/deployment/systemd/finance.target`: `Wants=` and `Description=`.
- `src/deployment/systemd/finance-backup.service`: `After=` and the comment.
- `src/deployment/systemd/finance.timer`: `Description=` only.
- `src/deployment/systemd/finance-import.service`, `finance-push.service` and `finance-check.service`: the comment only.
- `docs/tasks/T198-deployment-alert-service-file.md` (Progress) and `docs/STATUS.md` at `/end-session`.

`finance-backup.timer` does not change.

## Acceptance criteria
DP1 to DP12 as in the task file. All are checked by `src/deployment/systemd-files.test.ts`, which has one `describe` for each.
- [ ] DP1 Files and form, exactly eight files with the directives of the examples: met by steps 1 and 2.
- [ ] DP2 Program: the same as the script `finance:alert`: met by step 1.
- [ ] DP3 Order, without a circle: met by steps 1 and 2; also checked by `systemd-files.properties.test.ts`.
- [ ] DP4 Failures: met by step 1 (the common lines, and nothing that ties units together).
- [ ] DP5 Times: already met; steps 2 and 3 keep `StopWhenUnneeded=yes` and the `[Timer]` section as they are.
- [ ] DP6 Turning on: met by step 1 (no `[Install]`, the backup is not named); also checked by `systemd-files.properties.test.ts`.
- [ ] DP7 User and environment: met by step 1.
- [ ] DP8 Open files: met by step 1.
- [ ] DP9 Time to stop: met by step 1 (`TimeoutStartSec=infinity`, no `TimeoutStopSec=`). The times of the import and the push already meet it.
- [ ] DP10 Files that a command may write: met by step 1.
- [ ] DP11 Network: met by step 1.
- [ ] DP12 Placeholders: met by steps 1 to 3; also checked by `systemd-files.properties.test.ts`.

## Risks
- `pnpm check:fast`, also in the Stop hook, runs only tests that Vitest links to a changed file by imports. The tests read these files from disk, so it
  can pass without running them [L]. Mitigation: run `pnpm vitest run src/deployment` after each step and report its result.
- A line of the push that stays in the copy would give the alert command its runtime directory or its time to stop. Mitigation: DP1, DP9 and DP10 fail then.
- The texts of step 3 have no test. Mitigation: the `grep` of step 3 and the diff of step 4.
- Without `alerts.mail_server` the new service is shown as failed at every start. The SPEC wants that (§ Alerts without mail settings); add nothing that hides it.
- `docs/runbooks/install-linux.md` and `docs/runbooks/alert-mail.md` still say that no service sends alerts until T199 is merged. T199 depends on this
  task and repairs them; do not touch them here.
- Nothing here was tried with a running systemd [L]. The check by hand of the SPEC covers it, before first use and by the user of the app. An AI session does
  no part of it, not even `systemd-analyze verify`.
- Risk security: the review reads the files for a real path, user, host, address or secret, and for a wider limit than E8 gives.
- No new dependency, no money, and no rate, limit or tax value.
- Only in the AI sandbox: `format:check` can report placeholder files that cannot be read, and the tests of B11 and B14 in `src/actual-sync` can fail [L]
  (from the plan of T125; not run for this plan). Never stage the placeholders; add files by name.

## Open questions
None

## Check commands
- `pnpm vitest run src/deployment` and `pnpm check:fast` after each step.
- `pnpm check` before `/end-session`. If one part fails in the sandbox only, run the other parts one by one and report each result.
