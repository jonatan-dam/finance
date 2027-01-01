# Plan: T125 Deployment: service and timer files for import, push, check and backup

Source: `src/deployment/SPEC.md` § Files, § Placeholders and § Synthetic examples (E1 to E7), DP1 to DP12. Approved tests, frozen:
`src/deployment/systemd-files.test.ts`, `src/deployment/systemd-files.properties.test.ts` and `tests/helpers/deployment.ts`.

State at plan time [V] (local run, 2027-01-01): `pnpm vitest run src/deployment` runs 138 tests in 2 files, and all fail because
`src/deployment/systemd/` does not exist. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The four services: `finance-import.service`, `finance-push.service`, `finance-check.service` and `finance-backup.service` in
   `src/deployment/systemd/`. Done when each has the directives of its example (E3, E4, E5, E7) and all 31 common lines.
   - Write the common lines out in full in each file, in the order of the SPEC. Replace the line `# and the common lines` of the examples by them.
   - `[Service]` order: `ExecStart=` first, then the common lines, then the lines of the service itself. So the four files are easy to compare.
   - Two `Environment=` lines, and `CapabilityBoundingSet=` with nothing after the `=`.
   - The `-` belongs before the path in `ReadWritePaths=` only, never before the program or in `RequiresMountsFor=`.
2. The target and the two timers: `finance.target`, `finance.timer` and `finance-backup.timer` in the same directory. Done when
   `pnpm vitest run src/deployment` is green (138 tests).
   - E1, E2 and E6 as they are. Only the timers get `[Install]`. The target does not name the backup.
3. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - Compare the four services with each other (`diff`): only the lines that the SPEC gives to one service may differ.
   - `git diff` and `git status` show seven new files and no change to a test, helper, SPEC, `package.json` or command.

For all seven files:
- The `Description=` texts of the examples are used as they are. They hold no `/`.
- At most a short comment at the top: copy the file, fill in the placeholders in the copy only, see `src/deployment/SPEC.md`. Comments also follow
  DP12: no `@`, `%`, `$`, `://` or IPv4 address, and no `__NAME__` but the six placeholders.
- Line feeds only, one at the end of the file, no space or tab at the start or end of a line, no `\` at the end.
- The names and placeholders of the SPEC only; nothing about an installation.

## Files to touch
- `src/deployment/systemd/finance-import.service` (new): E3 with the common lines.
- `src/deployment/systemd/finance-push.service` (new): E4 with the common lines.
- `src/deployment/systemd/finance-check.service` (new): E5 with the common lines.
- `src/deployment/systemd/finance-backup.service` (new): E7 with the common lines.
- `src/deployment/systemd/finance.target` (new): E2.
- `src/deployment/systemd/finance.timer` (new): E1.
- `src/deployment/systemd/finance-backup.timer` (new): E6.
- `docs/tasks/T125-deployment-service-files.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Nothing else goes in `src/deployment/systemd/`, because DP1 refuses an eighth file, a README included.

## Acceptance criteria
DP1 to DP12 as in the task file. All are checked by `src/deployment/systemd-files.test.ts`, which has one `describe` for each.
- [ ] DP1 Files and form, exactly the directives of the examples: met by steps 1 and 2.
- [ ] DP2 Program: `node` with the flag and the entry file, the same as the script in `package.json`: met by step 1.
- [ ] DP3 Order without a circle: met by steps 1 and 2; also checked by `systemd-files.properties.test.ts`.
- [ ] DP4 Failures: `oneshot`, no new try, nothing that ties units together or hides an exit code: met by steps 1 and 2.
- [ ] DP5 Times of the two timers, and `StopWhenUnneeded=yes`: met by step 2.
- [ ] DP6 Only the timers can be turned on, and only the backup's timer names the backup: met by step 2; the second part also checked by
      `systemd-files.properties.test.ts`.
- [ ] DP7 User and environment: met by step 1.
- [ ] DP8 Open files: met by step 1.
- [ ] DP9 Time to stop, against the values of `config/example.json`: met by step 1.
- [ ] DP10 Files that a command may write: met by step 1.
- [ ] DP11 Network: met by step 1.
- [ ] DP12 Placeholders: met by steps 1 and 2; also checked by `systemd-files.properties.test.ts`.

## Risks
- `pnpm check:fast`, also in the Stop hook, runs only tests that Vitest links to a changed file by imports. The tests read these files from disk, so
  it can pass without running them [L]. Mitigation: run `pnpm vitest run src/deployment` after each step and report its result.
- After step 1 alone many tests still fail, because they read all seven files. Only the result after step 2 counts.
- Nothing here was tried with a running systemd [L]. A limit could disturb Node.js or the library's native add-on, most likely `PrivateDevices=`,
  `RestrictAddressFamilies=` or `RestrictNamespaces=`. The check by hand H1 to H10 finds it, before first use and by the user of the app. Do not remove
  or loosen a limit now. An AI session does no part of that check, not even `systemd-analyze verify` when the machine has it.
- The common lines are in four files, so a later change can miss one. DP1 compares each file with the whole list. A shared drop-in is no way out:
  DP1 allows exactly seven files.
- `main` is ahead of this branch and has the SB1 route in the import command. Of the SPEC of this module, `package.json` and `config/example.json`, it
  changes only one line of the SPEC, which says that the files do not change for that route (124 s, less than 30 minutes) [V: compared with the
  local `main` on 2027-01-01].
- The task has risk security: the review reads the seven files for a real path, user, host, address or secret, and for a start of the restore.
- No new dependency, no money, and no rate, limit or tax value.
- Only in the AI sandbox: `format:check` can report placeholder files that cannot be read, and the tests of B11 and B14 in `src/actual-sync` fail [L]
  (earlier plans and `docs/STATUS.md`; not run for this plan). Never stage the placeholders; add files by name.

## Open questions
None

## Check commands
- `pnpm vitest run src/deployment` and `pnpm check:fast` after each step.
- All parts of `pnpm check` before `/end-session`. The parts do not depend on each other. To save time, run `typecheck`, `lint`, `format:check`,
  `fixtures:check`, `secrets:scan` and `public:check` at the same time, and the test parts (`test`, `test:tools`, `test:golden`) one after the other,
  because some tests depend on real time and can fail under load. Report each result.
