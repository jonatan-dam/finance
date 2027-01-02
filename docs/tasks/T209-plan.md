# Plan: T209 Docs: the runbook for downloading the withholding tables of an income year

Sources: the task file; `src/tables-command/SPEC.md` § The tax card to § Exit codes, § Entry file to § Check by hand, § Out of scope; `src/planner-web/SPEC.md` § Startup (Withholding rules); the runbooks as they are on 2027-01-02.

"Runbook" is `docs/runbooks/withholding-tables.md`, "guide" is `docs/runbooks/install-linux.md`, "SPEC" is `src/tables-command/SPEC.md`. The model for form and tone is `docs/runbooks/alert-mail.md`: lines of at most 120 characters, short
sentences, a link instead of a copied rule. Table rows and code blocks may be longer.

**Fixed texts.** No test covers a runbook, so searches check it (C1 to C10 under Check commands). Texts in «» are what the searches look for: write them exactly so, without the «», and each on one line.

## Steps (at most 7)
1. Runbook, first half: what it is for, when, and what you need. Done when C1 gives what it must.
   - Title «# Runbook: withholding tables», one or two sentences on what it is for, a link to the SPEC, and «Status: nobody has tried these steps on a machine yet.» What it says about Linux is [L].
   - «## Never do this on the development machine»: a real download with the instance config, or keeping the file there.
   - «## When»: «once for each income year», after `tax.income_year` was changed, and only when `store.tables_dir` is used. Who needs the tables: a table card in the config (`tax.withholding` is `table`), or an income with a table card in the
     planner's baseline. Who needs none leaves `store.tables_dir` out and «does not start the command»: without the option it refuses, also with a percentage card.
   - «## Which years»: only a year with pinned values in the app's facts (address, sizes, checksums). «On 2027-01-02 that was 2026 alone.» Put the day of the check in step 7 there. The ids `tax.text_tables.<year>.*` in `data/facts.json` show which
     years a version of the app has, so the text stays right when a year is added. Another year gives exit code 1 with `no pinned values for <year>`. The way out is «a later version of the app» (link `install-linux.md#update-the-app`).
     Until then the planner page still starts, without the tables: it shows `no-tables` for an income with a table card, and the other incomes work. Never fill in a fact, copy a file into the directory or go round the checksum.
2. Runbook, middle: directory, check by hand, starting. Done when C2 gives what it must.
   - «## The directory»: `store.tables_dir` is an absolute path «outside the repository», a directory of its own, apart from those of the store, the backups and the push. Synthetic example: `/var/lib/example-app/tables`, as in
     `config/example.json`. Owner: the user of the system that runs the planner page. Mode 0700; the file gets 0600. Why: «as the same user of the system as the planner page», which otherwise cannot read the file. The command makes a missing
     directory with that mode, so a wrong path in the config makes a new directory there. On a machine set up with the guide, make it first (link to the new heading of step 4).
   - «## Check by hand, before first use»: link «../../src/tables-command/SPEC.md#check-by-hand», no copy of H1 to H6. A test config with synthetic data and a directory of its own, never the instance config. Report only `ok` or the failure
     word of each step.
   - «## Starting the command»: `pnpm finance:tables`, or directly «node --disable-sigusr1 <repository>/src/tables-command/main.ts», with `FINANCE_CONFIG` alone: no argument, «no `FINANCE_SECRETS_DIR`», no secret. For a machine set up with
     the guide, point to its form for `finance` (step 4) instead of repeating it.
     In short, with a link to «../../src/tables-command/SPEC.md#starting-the-command»: no other option that opens the inspector, such as `--inspect`, also not through `NODE_OPTIONS`; `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` are not
     set (the app refuses them); and not `NODE_EXTRA_CA_CERTS`, `--tls-keylog`, `--trace-tls` or `NODE_DEBUG_NATIVE` (the app does not check these). The download takes at most 120 seconds. No service or timer starts the command.
   - After exit code 0, «start a planner page that already runs again»: it reads the tables only when it starts.
3. Runbook, second half: result and what stays behind. Done when C3, C4 and C5 give what they must.
   - «## Reading the result», with «### The line on stdout», «### The exit code» and «### The lines on stderr». Each line of stderr starts with `finance tables: `, which is left out in the tables. Copy the words from SPEC § Output, § Messages
     and § Entry file, never from memory.
   - Stdout: the two lines, `downloaded` and `already present and valid`, with `<year>` and `<n>`. Both are good; the second requested nothing.
   - Exit codes: 0, the file of the year is there and valid; 1, refused before anything was requested, or an exception; 2, no valid file was found or stored. A command that is ended by a signal has no code of its own: start it again.
   - Stderr, exit code 1, one row each with the next step:

     | Line | Next step |
     |---|---|
     | `start Node.js with --disable-sigusr1` | put the option on the command line of `node`, not in `NODE_OPTIONS` |
     | `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | remove both variables, also when empty |
     | `the command takes no arguments` | remove the arguments |
     | the lines about the config | set `FINANCE_CONFIG`, or correct the named fields; these lines can name the path of the config file, so do not pass them on |
     | `the config has no store.tables_dir` | add it, or do not start the command when you need no tables |
     | `store.tables_dir is inside this repository` | name a directory outside it |
     | `facts: cannot be read` | check that this user can read `data/facts.json`; `pnpm facts:due` names each problem in `data/` |
     | `no pinned values for <year>: the fact <id> is missing, unknown or malformed` | check `tax.income_year`; if it is right, wait for a later version of the app |
     | `unexpected error` | check that the packages are installed and start once more; if it stays, report it without real values |

   - Stderr, exit code 2: the line is `no withholding tables for <year>: <kind>, <text>`. One row for each of the ten kinds that a start can give, with the word and its text:

     | Kind | Next step |
     |---|---|
     | `network`, `timeout` | look at the network, and start the command again later; it begins from the start |
     | `size-mismatch`, `checksum-mismatch`, `bad-zip`, `redirect-refused` | «Do not start it again»: the facts need a new check. Report the word, and wait for a later version of the app |
     | `http-status` | start it once more later; if the status stays, report the word and the status: the address may have changed [L] |
     | `invalid-source` | a fault in the facts of this version; report it, and wait for a later version |
     | `invalid-dir` | correct `store.tables_dir`; a path without `\` |
     | `write-failed` | check the owner and mode of the directory, that it is a directory, and the free space [L] |

     One sentence below: § Messages also has `missing` and `unreadable`, which a start of this command never gives. After an error, a file that was already there is as it was. The command never accepts a file that does not match.
   - «## What stays behind»: files of earlier years stay, and the command deletes none. After a stopped command there can be a temporary file whose name ends with `.tmp`; it starts with a dot, so `ls -A` shows it. You may delete it «when no
     download runs». The file is «never put in a repository or passed on», because its reuse terms are unknown [?]. Backups of the app do not hold it; start the command again after a lost disk.
4. Guide. Done when C6 and C7 give what they must.
   - § The instance config, item 2: keep the sentence, and add that with `store.tables_dir` the directory is that of the new subsection (link). Nothing else in this section changes.
   - New subsection «### Optional: the withholding tables» at the end of § Before a timer is turned on, after item 8 and outside the numbered list. Who needs it, with the link «withholding-tables.md#when». Make the directory and name it in
     `store.tables_dir`:
     «sudo install -d -o finance -g finance -m 0700 <directory-of-the-tables>». Do the check by hand first, then start the command once as `finance`, in a code block:

     ```sh
     sudo -u finance env FINANCE_CONFIG=__CONFIG_FILE__ \
       __NODE__ --disable-sigusr1 __REPOSITORY__/src/tables-command/main.ts
     ```

     There is no `FINANCE_SECRETS_DIR` here. «No service or timer starts this command.» The planner page runs as `finance` too, else it cannot read the file. The result: link «withholding-tables.md#reading-the-result».
   - Do not add the directory to the two tables of names and directories or to a service file. The services, timers and secrets stay word for word.
5. `docs/runbooks/tax-card-check.md` and `docs/runbooks/README.md`. Done when C8 gives what it must.
   - Tax card: in § Steps, at the end of item 2, at most two sentences: after a change of `tax.income_year`, an instance that uses the withholding tables needs «those of the new year», with the link «withholding-tables.md#when».
   - README: one row after `tax-card-check.md`: «| [withholding-tables.md](withholding-tables.md) | After a change of the income year, when the withholding tables are used |».
6. SPEC, § Out of scope. Done when C9 shows that only this entry changed.
   - Replace the two lines of the `Follow-up task:` entry by an entry in the form of its two neighbours: «- The runbook `docs/runbooks/withholding-tables.md`», which tells when to start the command, as which user of the system, and what to do after each
     error, and the command in `docs/runbooks/install-linux.md`: written by T209. No other line of the SPEC changes.
7. Read the four runbook files as a whole against the sources, and run C1 to C10 again. Done when each gives what it must and the checks below pass.
   - Check the years again in `data/facts.json` (C5), and compare each message, kind and text with the SPEC word by word.
   - Follow each new link: the file exists, and the anchor is an `<a id>` or a heading. Compare the labels with the SPEC; none is raised.
   - In `docs/STATUS.md`, take the runbook out of "Next 3 tasks". The task file gets the hand-off at `/end-session`.

## Files to touch
- `docs/runbooks/withholding-tables.md`: new (steps 1 to 3).
- `docs/runbooks/install-linux.md`: one item and one new subsection (step 4).
- `docs/runbooks/tax-card-check.md`: one or two sentences (step 5).
- `docs/runbooks/README.md`: one row (step 5).
- `src/tables-command/SPEC.md`: one entry of § Out of scope (step 6).
- `docs/STATUS.md` and the task file (Progress) at `/end-session`.

## Acceptance criteria
The numbers are the order in the task file. C1 to C10 are the commands with the same number under Check commands. "Read" is the comparison by hand in step 7 and in the reviews.
- [ ] 1 The runbook exists, with purpose, status line, when, steps and failures: met by steps 1 to 3, checked by C1, C2 and C3.
- [ ] 2 When, and who needs the tables: met by step 1, checked by C1. Read against SPEC § The tax card.
- [ ] 3 Only a pinned year, 2026 alone today, and the way out: met by step 1, checked by C1 and C5. Read against SPEC § The pinned values.
- [ ] 4 The directory, its owner and mode, and why: met by step 2, checked by C2. Read against SPEC § Starting the command and § Effect on the directory.
- [ ] 5 Starting, options and variables, and the planner page: met by step 2, checked by C2. Read against SPEC § Starting the command.
- [ ] 6 The two lines, the exit codes and every message with its next step: met by step 3, checked by C3 and C4. Read against SPEC § Output, § Messages, § Exit codes and § Entry file.
- [ ] 7 What stays behind, and the reuse terms [?]: met by step 3, checked by C3. Read against SPEC § Effect on the directory.
- [ ] 8 The check by hand before first use, as a link: met by step 2, checked by C2. Read against SPEC § Check by hand.
- [ ] 9 The optional step in the guide, and nothing else changed there: met by step 4, checked by C6 and C7.
- [ ] 10 The tax-card runbook and the README: met by step 5, checked by C8.
- [ ] 11 One entry of the SPEC, and every link and anchor exists: met by steps 6 and 7, checked by C9 and by following each link.
- [ ] 12 No raised label, no real value, only the allowed files, and the checks pass: met by step 7, checked by C5, C10, `pnpm public:check` and `pnpm check`.

## Risks
- A search shows that a text is there, not that it is right: step 7 compares each section with its source. [L]
- The task says that the command is not started again after the four kinds, and the SPEC that it seldom helps. The two do not conflict: the runbook gives the advice of the task and the reason of the SPEC. [U]
- The next steps for `http-status`, `invalid-source`, `invalid-dir`, `write-failed` and `unexpected error` are not in the SPEC. Those in step 3 follow from its causes [L]; the runbook keeps the label where it guesses a cause.
- Whether `pnpm` runs a script for `finance` has not been tried [?] (guide, § Before a timer is turned on), so the guide gives the direct form.
- The guide does not say how the planner page is started. Step 4 says only which user it needs, and adds no service. [U]
- The command must never be started in the implement phase, not even to see a message: with the year 2026 it would contact the publisher. The words come from the SPEC.
- A link checker as a script was refused in the plan phase, so the links are followed by reading. Nothing in the repository checks anchors. [V] (read in `package.json`)

## Open questions
None

## Check commands
Run from the repository's directory, each command in a call of its own; independent calls can run side by side. They use no shell variable or loop, because an unattended session can refuse those. C1 to C4 and C6 print each text that was
found, once: **count the lines**. Fewer than the number given means that a text is missing.

```sh
# C1: 11 lines
grep -ohF -e '# Runbook: withholding tables' -e 'Status: nobody has tried these steps on a machine yet.' -e '## Never do this on the development machine' -e '## When' -e 'once for each income year' -e 'does not start the command' -e '## Which years' -e 'that was 2026 alone' -e 'no pinned values for <year>' -e 'a later version of the app' -e 'install-linux.md#update-the-app' docs/runbooks/withholding-tables.md | sort -u
# C2: 18 lines
grep -ohF -e '## The directory' -e 'outside the repository' -e 'as the same user of the system as the planner page' -e '0700' -e '0600' -e '## Check by hand, before first use' -e '../../src/tables-command/SPEC.md#check-by-hand' -e '## Starting the command' -e 'pnpm finance:tables' -e 'node --disable-sigusr1 <repository>/src/tables-command/main.ts' -e 'no `FINANCE_SECRETS_DIR`' -e '../../src/tables-command/SPEC.md#starting-the-command' -e 'NODE_EXTRA_CA_CERTS' -e '--tls-keylog' -e '--trace-tls' -e 'NODE_DEBUG_NATIVE' -e '--inspect' -e 'start a planner page that already runs again' docs/runbooks/withholding-tables.md | sort -u
# C3: 12 lines
grep -ohF -e '## Reading the result' -e '### The line on stdout' -e '### The exit code' -e '### The lines on stderr' -e 'withholding tables for <year>: downloaded, <n> bytes' -e 'withholding tables for <year>: already present and valid, <n> bytes' -e 'Do not start it again' -e '## What stays behind' -e '.tmp' -e 'when no download runs' -e 'never put in a repository or passed on' -e '[?]' docs/runbooks/withholding-tables.md | sort -u
# C4: 29 lines. The same command on src/tables-command/SPEC.md gave 29 on 2027-01-02, so the words are those of the SPEC
grep -ohF -e 'the command takes no arguments' -e 'the config has no store.tables_dir' -e 'store.tables_dir is inside this repository' -e 'facts: cannot be read' -e 'no pinned values for <year>: the fact <id> is missing, unknown or malformed' -e 'unexpected error' -e 'start Node.js with --disable-sigusr1' -e 'unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG' -e 'no withholding tables for <year>: <kind>, <text>' -e 'the pinned value <field> is not valid' -e 'store.tables_dir is not a valid directory path' -e 'the <part> does not have the pinned size: <expected> bytes expected, <actual> found' -e 'the <part> does not have the pinned checksum' -e 'the zip cannot be used: <reason>' -e 'the server answered with status <status>' -e 'the server sent a redirect that is not followed: <reason>' -e 'the server cannot be reached, or the connection was lost' -e 'the download took longer than 120 seconds' -e 'the file could not be written to store.tables_dir' -e invalid-source -e invalid-dir -e size-mismatch -e checksum-mismatch -e bad-zip -e http-status -e redirect-refused -e network -e timeout -e write-failed docs/runbooks/withholding-tables.md | sort -u
# C5: the first command gives six ids, all of 2026; the second prints nothing (no address, checksum or size of the publisher's file)
grep -oE '"id": "tax\.text_tables\.[0-9]{4}\.[a-z0-9_]+"' data/facts.json
grep -nE 'https?://|skatteetaten\.no|[0-9a-f]{32}|[0-9]{7}' docs/runbooks/withholding-tables.md
# C6: 6 lines
grep -ohF -e '### Optional: the withholding tables' -e 'withholding-tables.md#when' -e 'sudo install -d -o finance -g finance -m 0700 <directory-of-the-tables>' -e '__REPOSITORY__/src/tables-command/main.ts' -e 'No service or timer starts this command.' -e 'withholding-tables.md#reading-the-result' docs/runbooks/install-linux.md | sort -u
# C7: only § The instance config, item 2, and the new subsection differ
git diff main -- docs/runbooks/install-linux.md
# C8: one line of each file
grep -nF 'withholding-tables.md#when' docs/runbooks/tax-card-check.md
grep -nF '[withholding-tables.md](withholding-tables.md)' docs/runbooks/README.md
# C9: one entry differs, and the second command prints nothing
git diff main -- src/tables-command/SPEC.md
grep -nF 'It has no task file yet' src/tables-command/SPEC.md
# C10: only the five files of paths:, docs/STATUS.md and docs/tasks/T209-*; the second command shows table rows and code only
git diff main --stat
grep -nE '^.{121,}' docs/runbooks/withholding-tables.md
```

- `pnpm check:fast` after each step; `pnpm check` before `/end-session`. In the AI sandbox `pnpm check` can stop at the tests of B11 and B14 or at a placeholder file of the sandbox. Then run its parts one by one (`typecheck`, `lint`,
  `format:check`, `test`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`), side by side where they do not depend on each other, and say so in Progress.
