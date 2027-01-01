---
id: T126
title: "Docs: install guide for Linux with systemd"
module: deployment
type: chore
risk: security
spec: src/deployment/SPEC.md#services-and-timers
allow_deps: false
depends_on: [T125]
paths:
  - docs/runbooks/install-linux.md
  - docs/runbooks/README.md
created: 2026-12-28
source: roadmap G7
---
## Goal
A new runbook, `docs/runbooks/install-linux.md`, takes the user of the app from an empty Linux machine with systemd to commands that run in the right
order without a person. It uses the service and timer files of T125 and follows `src/deployment/SPEC.md` (T124), § Starting the command of each
command, `src/config/SPEC.md` and `src/secret-refs/SPEC.md`. Documentation only: no rule, code, service file or SPEC changes.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/install-linux.md` exists, `docs/runbooks/README.md` has a row for it, and it starts with what is needed: Linux with systemd, the
      Node.js version of `engines` in `package.json`, and `pnpm` in the version of `packageManager`. It repeats no version number.
- [ ] It has the steps to make a system user for the app, get the repository, and install the packages exactly as the lock file names them. It says
      which user owns which directory, and that the user of the services cannot write in the repository.
- [ ] It has the steps to make the directories for the config, the secrets, the store, the work directory of the push and the backups. All of them are
      outside the repository, and their modes meet `src/secret-refs/SPEC.md` and `src/config/SPEC.md`.
- [ ] It says how to start the instance config from `config/example.json`, and which secret files the four commands need, by the fields of the config
      that name them. The store key and the backup key are made separately and differ, and the guide says to keep a copy of both apart from
      the machine and from the backups, because a lost key cannot be replaced.
- [ ] It names the steps that a person does before a timer is turned on, in order: the checks by hand of the commands, a consent with
      `pnpm finance:consent give <bank>`, then each command once by hand, with a link to the runbook or SPEC section for each.
- [ ] It says how to install the service and timer files, what to fill in for each placeholder, how to change a time without editing a
      file of the repository, how to check the files with systemd's own tool, and how to turn the timers on. The backup timer is a step of its own that needs the
      section `backup` in the config.
- [ ] It says how to see when each command ran last, its exit code and its lines in the log, and what the exit codes 0, 1 and 2 mean, with a
      link to the SPEC of each command instead of a copy of its rules.
- [ ] It says that no command sends alerts yet, so the user of the app looks at the results, and that copying backups to another place is left to them.
- [ ] It has the steps to update the app: stop the timers, write a backup, get the new version, install the packages, start the timers again. It says
      that an older version of the app may not open a store that a newer one has changed.
- [ ] It says that a restore is started only by a person with every timer and the planner page stopped, and links to
      `src/backup-command/SPEC.md` § Starting a restore.
- [ ] It has the parts "Never do this on the development machine" and "If it fails", like the other runbooks. Every command, option, variable and file
      name in it exists in the repository, or is a command of Linux or systemd.
- [ ] It holds placeholders and generic names only: no real host, address, user name, bank, account, amount or time of an installation, and no key or
      example of one. `pnpm public:check` passes.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement: done, with both findings of the merge gate (round 1) repaired.
- **Done:** all 6 steps of the plan (`T126: install guide for Linux with systemd`), then
  `T126: check the service files on test paths, then remove the test and fill in the instance paths`.
- **Next step:** review and merge gate.
- **Failing checks:** `pnpm check` stops in `pnpm test`: 9 tests in two files of `src/actual-sync` (B11 and B14, known to fail only in the AI sandbox).
  Typecheck, lint and format ran before it; `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` were run one by one and pass.
- **Files changed:** `docs/runbooks/install-linux.md`, `docs/runbooks/README.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
Decided in the plan phase:

- The guide starts each command by hand as the user `finance` with `node` directly, as its `pnpm` script does, and names the script beside it. Whether `pnpm`
  runs a script for a user who cannot write in the repository was not tried [?]: the planner role may not write a test directory. [U]
- The repository belongs to the administrator's own login. The config and the secrets belong to root with the group `finance` (0750 and 0640), so the services
  can read but not change them. The store and the backups belong to `finance` (0700). [U]
- `src/config/SPEC.md` has no rule for the mode of the config file, so 0640 is a choice of the plan. [U]
- For a first push by hand the guide makes `/run/finance-push` itself, because its service makes it only when it starts. [U]
- The packages are installed as in CI, with the development packages, because an install without them was not tried. [U]
- Follow-up outside this task's paths: `docs/runbooks/enable-banking-app.md` still says that its adapter is not built. [V] (read on 2027-01-01)

Decided in the implement phase:

- The guide was written as one file in one commit, not one commit for each plan step. [V]
- Names, options and links were compared with the SPECs and service files by reading; no command of the guide was run, and the anchors were not
  tried in a rendered page. [U]

Decided in the repair after the merge gate:

- The guide fills in the copies with test paths for H1 to H10, then turns off both timers, stops the services, removes every drop-in of the units and
  copies the files again with the instance paths. At a first installation no other drop-in of these units should exist. None of these commands was run. [U]

Decided when the task was written:

- The guide is a runbook, because the steps are done by a person on the machine where the app runs (`docs/runbooks/README.md`). [U]
- It is written after the service files, so that it can name them and their placeholders as they are. [U]
- A step about systemd or Linux that nobody has tried on a machine gets the label [L] in the guide. [U]
- The part about alerts changes when the alert command is started by a service too; that is part of that later task. [U]
- `README.md` still says that there is no application code. A task may not include that file in its paths, so it is not part of this one. [V] (the
  allowed folders in `.claude/roles.json`, read on 2026-12-28)

## Before first use
- The user of the app follows the guide once on a test machine or in a virtual machine with a test config and synthetic data, and notes every step that
  is missing or wrong, in generic words.
