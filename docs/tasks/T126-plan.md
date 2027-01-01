# Plan: T126 Docs: install guide for Linux with systemd

Source: the task file, `src/deployment/SPEC.md` (all of it), § Starting the command and § Check by hand of the four commands,
`src/secret-refs/SPEC.md` § Rules, `src/config/SPEC.md` § Config options, `src/backup-command/SPEC.md` § Starting a restore.

One new file with the parts below, in this order, and one row in the table of the runbooks. No other file changes.

## Steps (at most 7)
1. Start of the guide, in `docs/runbooks/install-linux.md`: purpose, labels, "Never do this on the development machine", "What you need", the names
   used, the system user, the repository and the packages. Done when criteria 1 and 2 are met.
   - Status line: not tried on a machine yet; every step about Linux or systemd is [L] unless the SPEC has it as [V man]. One general sentence and a label
     at the steps that matter most are enough.
   - Needs: Linux with systemd; Node.js as in `engines` and `pnpm` as in `packageManager` of `package.json`, without a version number; `git`; `sudo`; a right
     clock. Of the Node.js versions that `engines` allows, the newest one, because it has the repairs (`docs/STATUS.md`, Toolchain). Node.js is outside `/home` and `/root`, because of `ProtectHome=yes`.
   - Names: the six placeholders of `src/deployment/SPEC.md` § Placeholders, with its synthetic examples. The guide uses these names in all
     its commands, so that one table says what to fill in, and repeats the rule about the characters of a path.
   - User: a system user and group `finance`, without a login shell and without a home directory.
   - Repository: cloned and installed by the administrator's own login, not by `finance` and not by root; umask 022, so that `finance` can read it. Packages:
     `pnpm install --frozen-lockfile`, as in CI, without `--prod` (not tried).
   - Check that `finance` cannot write there: `find` for anything but symbolic links that `finance` owns or that group or others can write shows nothing.
   - A table "directory, owner, mode" that step 2 completes.
2. Directories, config and secrets, same file. Done when criteria 3 and 4 are met.
   - Config and secrets: owner root, group `finance`, directories 0750, files 0640. Store and backups: owner and group `finance`, 0700. So the services can
     read a secret but not change it. 0750 and 0640 pass the rules (SR2, SR4).
   - Work directory: `actual.work_dir` is `/run/finance-push`. Its service makes it at each start. For a first push by hand it does not exist yet, so the guide
     makes it with `install -d`, owner `finance`, mode 0700, and says that it is gone after a restart of the machine.
   - Config: copy `config/example.json` to the place of `__CONFIG_FILE__`, take out `_synthetic` and `_comment`, take out or replace every example, and set
     `actual.work_dir` and `backup.dir`. Link to `src/config/SPEC.md` § Config options instead of a list of fields. Name only what the services need:
     `ingest.fetch` (without it the import refuses), `accounts[].actual` (without it nothing is pushed), `backup`, and the settings that
     can need a longer `TimeoutStopSec=`.
   - Secret files, a table "field, command, what is in it": `banks[].credentials_ref` (import; the form is in the runbook or SPEC of the route),
     `actual.budget_ref`, `actual.api_key_ref`, `actual.encryption_password_ref` (push; the last one only for an encrypted budget), `store.path_ref` (all four; a path
     directly in `__STORE_DIR__`), `store.key_ref` (all four), `backup.key_ref` (backup). The name of the file is the name after `secret:`.
   - Keys: 32 random bytes as 64 hex digits, each made by a command of its own from `/dev/urandom` with `od`, written straight to the file. The key is never
     shown, never an argument, and an existing file is never overwritten (`set -C` in that shell), because a new key over an old one
     makes the store or the backups unreadable. No example of a key or of its output.
   - Other secrets are never typed as an argument, because the shell keeps a history.
   - Keep a copy of both keys apart from the machine and from the backups; a lost key cannot be replaced (ADR 0022).
3. Before a timer is turned on, same file. Done when criterion 5 is met.
   - One form for every command by hand: `sudo -u finance env FINANCE_CONFIG=… FINANCE_SECRETS_DIR=… __NODE__ --disable-sigusr1 __REPOSITORY__/src/…/main.ts`.
     Say once that this is what the `pnpm finance:…` script of the same name runs, and why it is used here (see Risks).
   - In order, each with a link: the checks by hand with a test store and a test config (consent, import, push, check, backup, restore); then, with the instance config,
     the bank's runbook (`enable-banking-app.md` or `sb1-personal-client.md`) and the consent, `pnpm finance:consent give <bank>`, with its direct form;
     then once each the import, the push (first with `--preview`), the check and the backup.
   - A bank with the adapter `sb1`: link to `sb1-personal-client.md` § Before you start, which says what has to be known first. Do not copy its facts.
     Before a timer is turned on for such a bank, the user of the app finds out whether its agreement allows automatic calls (same runbook, § Checks by hand).
   - H8 of the check by hand of the push command is repeated on the machine where the app is installed (`src/push-command/SPEC.md` § Check by hand).
   - The check by hand of the files themselves (`src/deployment/SPEC.md` § Check by hand, H1 to H10) comes in step 4, after the files are installed.
4. Service and timer files, same file. Done when criterion 6 is met.
   - Copy the seven files of `src/deployment/systemd/` to `/etc/systemd/system/`, owner root, mode 0644. Fill in the copies with one `sed` for the six
     placeholders, then show that no `__` is left. Never edit the files of the repository.
   - `systemd-analyze verify` on all seven, `systemctl daemon-reload`, a link to H1 to H10, then `systemctl start finance.target` once and a look at the result.
   - `systemctl enable --now finance.timer`. Then, as a step of its own: config section `backup`, the directory (also the warning about an empty mount point),
     `systemctl start finance-backup.service`, a look at the new file, and `systemctl enable --now finance-backup.timer`.
   - Another time: `systemctl edit finance.timer` with the drop-in of the SPEC, the empty `OnCalendar=` included. The same way for a longer `TimeoutStopSec=`.
5. Daily use, update, restore and "If it fails", same file. Done when criteria 7 to 10 are met, and the first part of 11.
   - Looking: `systemctl list-timers`, `systemctl status`, `systemctl show -p ExecMainStatus -p ExecMainExitTimestamp`, `journalctl -u`. After a restart of the
     machine only the journal knows older runs [L].
   - Codes: 0, 1 (refused before the work) and 2 (needs attention, or for the backup: none was written) in one sentence each, with a link to § Exit codes of each
     SPEC. Every code but 0 of the backup means no new backup. Codes such as 203 and 217 are systemd's own.
   - No command sends alerts yet: look at the results and at the end of each consent (`status`). Copying backups elsewhere and deleting old ones is left to
     the user of the app.
   - Update, in this order: stop both timers, wait until no service runs, stop the planner page; backup with the old version and look that it gave 0; get the new
     version; install; compare `engines`, `packageManager`, `src/deployment/systemd/` and `config/example.json` with the version before, and renew the copies when needed;
     `daemon-reload`; run the check service once; start the timers again.
   - The first command of a new version can change the store, and an older version then refuses it (`schema-too-new`, `src/store/SPEC.md` § Scenarios). Going back
     needs the old version and the backup.
   - Restore: only a person, with both timers, all four services and the planner page stopped. Link to `src/backup-command/SPEC.md` § Starting a restore; no copy
     of its steps.
   - If it fails, a short table "seen, look at": a placeholder left, 203 or 217, a secret refused (mode or owner), `directory-missing`, the work directory
     missing, a service stopped by a limit (report it in generic words, do not loosen the file). No quick repeats: the next planned time tries again.
6. Row in the table of `docs/runbooks/README.md`, and a check of the whole guide. Done when criteria 11 and 12 are met and the check commands below pass.
   - For each command, option, variable, file, config field, SPEC section and link in the guide: find it in the repository, or know it as a command of
     Linux or systemd. Each relative link leads to a file that exists, and each anchor to an `<a id>` or a heading.
   - Read it once from top to bottom as a person with an empty machine: nothing is used before the step that makes it.

## Files to touch
- `docs/runbooks/install-linux.md` (new): the guide, about 200 to 300 lines.
- `docs/runbooks/README.md`: one row in the table.
- `docs/tasks/T126-install-guide-linux.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. No test covers a runbook, so "read" means: compared by hand with the named source, in step 6 and in the review.
- [ ] 1 The file exists, has a row, starts with what is needed, no version number: met by steps 1 and 6, checked by `grep` for the version texts of `package.json`.
- [ ] 2 System user, repository, packages as in the lock file, who owns what: met by step 1, read against `src/deployment/SPEC.md` § What a command gets.
- [ ] 3 Directories outside the repository with the right modes: met by step 2, read against `src/secret-refs/SPEC.md` § Rules and `actual.work_dir` in
      `src/config/SPEC.md`.
- [ ] 4 Instance config, secret files by field, two different keys and a copy of both: met by step 2, read against § Order of a command of the four SPECs.
- [ ] 5 What a person does before a timer, in order, with links: met by step 3, checked by following each link.
- [ ] 6 Install, placeholders, time, check, turning on, backup apart: met by step 4, read against `src/deployment/SPEC.md` § Files to § Placeholders.
- [ ] 7 Last run, exit code, log, meaning of 0, 1 and 2, with links: met by step 5, read against § Exit codes of the four SPECs.
- [ ] 8 No alerts yet, copying backups is left to the user: met by step 5, read.
- [ ] 9 Update, and the warning about an older version: met by step 5, read against `src/store/SPEC.md` § Scenarios, Open.
- [ ] 10 Restore only by a person with everything stopped, with the link: met by step 5, read.
- [ ] 11 The two usual parts, and every name exists: met by steps 1, 5 and 6, checked by `grep` in the repository for each name.
- [ ] 12 Placeholders and generic names only: met by all steps, checked by `pnpm public:check` and by the security review.

## Risks
- `pnpm` as the user `finance`: whether a `pnpm` script runs for a user without a home directory who cannot write in the repository is not tried [?]. `pnpm`
  can check the packages before it runs a script and then want to install [L]. This planning session could not try it, because its role may not write a test
  directory. Mitigation: the guide uses the direct form with `node`, which is exactly what each script runs [V: `package.json`], and names the script beside it.
- Nothing in the guide was tried on a machine [L]. The check "Before first use" in the task file finds what is missing. No AI session installs a file, makes a
  user or starts a service, and none runs `systemd-analyze verify`.
- `src/config/SPEC.md` has no rule for the mode of the config file; it only has one for `actual.work_dir`. 0640 with the group `finance` is a choice of this plan [U].
- The library's native add-on comes with ready files for Linux on x64 and arm64 [V: seen in the installed package], and no install script may run
  (`allowBuilds` is empty). On another processor the push would not work [L]. The guide says so under "What you need".
- `enable-banking-app.md` still says that its adapter is not built and that alerts warn before a consent ends. It is outside `paths:`. The guide links to it for
  the registration only and says itself that no alert is sent. Correcting that runbook is a follow-up (the alerts part is already in `docs/STATUS.md`).
- `sb1-personal-client.md` names the facts that are unknown for that route, and facts can change. So the guide links to it and names none.
- A guide that copies rules grows old. It links to the SPEC for every rule and copies only what a person types.
- `public:check` can stop on a text that looks like an address or a key. Rephrase generically; the synthetic paths of the SPEC are safe.
- Only in the AI sandbox: `format:check` can report placeholder files, and the tests of B11 and B14 in `src/actual-sync` fail (`docs/tasks/T125-deployment-service-files.md`).
  Never stage the placeholders; add files by name.

## Open questions
None

## Check commands
- After each step: `pnpm public:check`, with the new file staged by name, so that a scan of the repository's files does not pass it over.
- Before `/end-session`: all parts of `pnpm check`. When it stops on a known failure of the sandbox, run the parts one by one and report each result.
