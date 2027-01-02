---
id: T209
title: "Docs: the runbook for downloading the withholding tables of an income year"
module: tables-command
type: chore
risk: security
spec: src/tables-command/SPEC.md#out-of-scope
allow_deps: false
depends_on: [T208]
paths:
  - docs/runbooks/withholding-tables.md
  - docs/runbooks/install-linux.md
  - docs/runbooks/tax-card-check.md
  - docs/runbooks/README.md
  - src/tables-command/SPEC.md
created: 2027-01-02
source: roadmap G11
---
## Goal
A new runbook, `docs/runbooks/withholding-tables.md`, tells the user of the app when to download the published withholding tables with `pnpm finance:tables`, as which user of the system, and what to do after each message.
`src/tables-command/SPEC.md` § Out of scope asks for it in its `Follow-up task:` line, and for `docs/runbooks/install-linux.md` to name the command from then on. The command itself is built (T159, T208). Documentation only: no rule,
criterion, example, interface, fact or code changes.

Not in this task:
- The check by hand itself, and any real download. The user of the app does both.
- The pinned values of another income year. They are a change to the facts, which only a fact check makes.
- The sentences of `src/tables-command/SPEC.md` that say that something was not tried before the tests of T208. A later spec phase of that module corrects them.
- A service or timer for the command.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] `docs/runbooks/withholding-tables.md` exists and is built like the other runbooks: what it is for, a status line that says that the steps have not been tried on a machine yet, when to do it, the steps, and what to do when it fails.
- [ ] The part on when says: once for each income year, after `tax.income_year` was changed, and only when `store.tables_dir` is used. It says who needs the tables: a table card in the config, or an income with a table card in the
      planner's baseline. Who needs none leaves the option out and does not start the command.
- [ ] It says that the command downloads only a year with pinned values in the app's facts, that this is the year 2026 alone when the task runs (checked again in `data/facts.json`), and that another year gives exit code 1 with
      `no pinned values for <year>`. The way out is a later version of the app. It never tells the reader to fill in a fact, copy a file into the directory or go round the checksum.
- [ ] The part on the directory says that `store.tables_dir` is an absolute path outside the repository, a directory of its own, apart from those of the store, the backups and the push. It gives the owner and the mode by
      `src/tables-command/SPEC.md` § Starting the command and says why: the command runs as the same user of the system as the planner page, which otherwise cannot read the file.
- [ ] The part on starting gives `pnpm finance:tables` and the direct form with `node --disable-sigusr1`, with `FINANCE_CONFIG` alone: no argument, no `FINANCE_SECRETS_DIR`, no secret. It repeats in short the requirements of
      § Starting the command on options and variables that weaken or show the connection, with a link, and says that a planner page that already runs is started again after exit code 0.
- [ ] The part on the result explains the two lines on stdout, the exit codes 0, 1 and 2, and every line of § Messages that a start can give, those of the entry file included, each with the next step. The words are exactly those of the
      SPEC. After `network` and `timeout` the command is started again later; after `size-mismatch`, `checksum-mismatch`, `bad-zip` and `redirect-refused` it is not, because the facts need a new check.
- [ ] It says what may stay behind: the files of earlier years, and after a stopped command a temporary file whose name ends with `.tmp`. The user of the app may delete the temporary file when no download runs. It says that the file is
      never put in a repository or passed on, because its reuse terms are unknown [?].
- [ ] The check by hand comes before first use and links to `src/tables-command/SPEC.md` § Check by hand, without a copy of H1 to H6. It says that the check uses a test config with synthetic data and a directory of its own, and that of
      the results only `ok` or the failure word is reported.
- [ ] `docs/runbooks/install-linux.md` names the command as an optional step with a link to the new runbook, and shows how the tables directory is made for the system user of that guide. It says that no service or timer starts it. What
      the guide says about the services, the timers and the secrets does not change.
- [ ] `docs/runbooks/tax-card-check.md` gets one or two sentences with the link: after a change of `tax.income_year`, an instance that uses the tables needs those of the new year. `docs/runbooks/README.md` has a row for the new runbook.
- [ ] In `src/tables-command/SPEC.md` only the `Follow-up task:` line about this runbook changes, into an entry that says that T209 did it. Every link and anchor in the new and changed text exists.
- [ ] No label is raised, and the text holds no real host, path, address of the publisher's file, checksum or personal detail. Only the files in `paths:`, `docs/STATUS.md` and this task's files change, and `pnpm check` passes, apart from
      the tests that `docs/STATUS.md` lists as failing in the AI sandbox only.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done. All seven steps of the plan are written.
- **Done:** commit "T209: runbook for downloading the withholding tables" (the five files of `paths:`).
- **Next step:** the review and the merge gate.
- **Failing checks:** `pnpm check` stops at 9 tests of B11 and B14 (`src/actual-sync`), which fail in the AI sandbox only. Its other parts pass.
- **Files changed:** `docs/runbooks/withholding-tables.md`, `docs/runbooks/install-linux.md`, `docs/runbooks/tax-card-check.md`, `docs/runbooks/README.md`, `src/tables-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The name of the file is `withholding-tables.md`. [U]
- The risk is security, because the text tells how a file from the internet reaches the disk. The task changes text only. [U]
- Only 2026 has the facts `tax.text_tables.<year>.*`. [V] (read in `data/facts.json` on 2027-01-02) The runbook says this in a way that stays right when a year is added. [U]
- Where the SPEC and this file differ, the SPEC holds, and the difference is recorded here. [U]
- The function `projectTax` (TP1 to TP12 of `src/tax/SPEC.md`) has no task yet. Its SPEC lets that task start only after four facts are checked, and they still have the label [?]. [V] (read in `data/facts.json` on 2027-01-02) This runbook
  does not depend on them.

Decided in the plan phase:
- In the install guide the command is an optional subsection at the end of § Before a timer is turned on, outside the numbered list and the two tables of names and directories, so that nothing about the services, timers and secrets changes. [U]
- The runbook names the day on which 2026 was the only pinned year, and the ids in `data/facts.json` that show the years, so the text stays right when a year is added. [U]
- `missing` and `unreadable` are named as words that a start never gives, without a next step. [V] (read in SPEC § Messages)
- The SPEC gives no next step for `http-status`, `invalid-source`, `invalid-dir`, `write-failed` and `unexpected error`. The plan derives one from the cause of each. [L]
- The task says not to start again after the four kinds, and the SPEC that it seldom helps. The runbook gives the advice of the task with the reason of the SPEC. [U]
- The command is never started in the implement phase, because it would contact the publisher. [U]

Decided in the implement phase:
- The plan's steps went into one commit, not one each. [U]
- Of the plan's searches C1 to C10, only C4 (29 of 29) and C5 were run in full; a guard or a permission rule refused the script with the others. The texts were compared by reading, and the links were not followed by a tool. [U]

## Before first use
- The steps of `src/tables-command/SPEC.md` § Check by hand, by the user of the app, never by an AI session. The results go in the table of the task file of T208.
