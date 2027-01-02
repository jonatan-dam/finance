# Runbook: withholding tables

Downloads the published withholding tables of one income year with `pnpm finance:tables`, so that the planner page can
read them. The rules behind it are in [src/tables-command/SPEC.md](../../src/tables-command/SPEC.md).

Status: nobody has tried these steps on a machine yet. What it says about Linux is [L].

## Never do this on the development machine

A real download with the instance config, or keeping the downloaded file there.

## When

Start the command once for each income year, after `tax.income_year` was changed, and only when `store.tables_dir` is
used. The tables are needed for either of these:

- a table card in the config (`tax.withholding` is `table`);
- an income with a table card in the planner's baseline.

Who needs neither leaves `store.tables_dir` out and does not start the command. Without that option it refuses, also
with a percentage card.

## Which years

The command downloads only a year with pinned values in the app's facts: the address, the sizes and the checksums. On
2027-01-02 that was 2026 alone. The ids `tax.text_tables.<year>.*` in `data/facts.json` show which years your version
of the app has.

Another year gives exit code 1 with `no pinned values for <year>`. The way out is a later version of the app
([update the app](install-linux.md#update-the-app)). Until then the planner page still starts, without the tables: it
shows `no-tables` for an income with a table card, and the other incomes work.

Never fill in a fact, copy a file into the directory or go round the checksum.

## The directory

`store.tables_dir` is an absolute path outside the repository. Give it a directory of its own, apart from those of the
store, the backups and the push. The synthetic example of `config/example.json` is `/var/lib/example-app/tables`.

| What | Value |
|---|---|
| owner | the user of the system that runs the planner page |
| mode of the directory | 0700 |
| mode of the file | 0600, set by the command |

The command runs as the same user of the system as the planner page, which otherwise cannot read the file
([why](../../src/tables-command/SPEC.md#starting-the-command)).

The command makes a missing directory with mode 0700, so a wrong path in the config makes a new directory there. On a
machine set up with [install-linux.md](install-linux.md), make it first
([the withholding tables](install-linux.md#optional-the-withholding-tables)).

## Check by hand, before first use

Do [the check by hand](../../src/tables-command/SPEC.md#check-by-hand) before you use the command with your own config.

- Use a test config with synthetic data and a directory of its own, never the instance config.
- Report only `ok` or the failure word of each step, never a path, address or other real value.

## Starting the command

Run `pnpm finance:tables`, or directly `node --disable-sigusr1 <repository>/src/tables-command/main.ts`. Set
`FINANCE_CONFIG` alone: no argument, no `FINANCE_SECRETS_DIR`, no secret. On a machine set up with
[install-linux.md](install-linux.md), use the form for `finance` in
[the withholding tables](install-linux.md#optional-the-withholding-tables).

The requirements of [starting the command](../../src/tables-command/SPEC.md#starting-the-command), in short:

- No other option that opens the inspector, such as `--inspect`, also not through `NODE_OPTIONS`.
- `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` are not set. The app refuses them.
- Not `NODE_EXTRA_CA_CERTS`, `--tls-keylog`, `--trace-tls` or `NODE_DEBUG_NATIVE`. The app does not check these.

The download takes at most 120 seconds. No service or timer starts the command.

After exit code 0, start a planner page that already runs again. It reads the tables only when it starts.

## Reading the result

### The line on stdout

`<year>` is `tax.income_year` and `<n>` is the size of the file.

| Line | Meaning |
|---|---|
| `withholding tables for <year>: downloaded, <n> bytes` | the file was downloaded and stored |
| `withholding tables for <year>: already present and valid, <n> bytes` | a valid file was there; nothing was requested |

Both are good.

### The exit code

| Code | Meaning |
|---|---|
| 0 | the file of the year is there and valid |
| 1 | refused before anything was requested, or an exception |
| 2 | no valid file was found or stored |

A command that is ended by a signal has no code of its own. Start it again.

### The lines on stderr

Each line starts with `finance tables: `, which is left out here.

With exit code 1:

| Line | Next step |
|---|---|
| `start Node.js with --disable-sigusr1` | put the option on the command line of `node`, not in `NODE_OPTIONS` |
| `unset NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG` | remove both variables, also when they are empty |
| `the command takes no arguments` | remove the arguments |
| the lines about the config | set `FINANCE_CONFIG`, or correct the named fields. These lines can name the path of the config file, so do not pass them on |
| `the config has no store.tables_dir` | add it, or do not start the command when you need no tables |
| `store.tables_dir is inside this repository` | name a directory outside it |
| `facts: cannot be read` | check that this user can read `data/facts.json`; `pnpm facts:due` names each problem in `data/` |
| `no pinned values for <year>: the fact <id> is missing, unknown or malformed` | check `tax.income_year`; if it is right, wait for a later version of the app |
| `unexpected error` | check that the packages are installed and start once more; if it stays, report it without real values |

With exit code 2 the line is `no withholding tables for <year>: <kind>, <text>`.

| Kind | Text | Next step |
|---|---|---|
| `network` | `the server cannot be reached, or the connection was lost` | check the network, and start the command again later; it begins from the start |
| `timeout` | `the download took longer than 120 seconds` | check the network, and start the command again later; it begins from the start |
| `size-mismatch` | `the <part> does not have the pinned size: <expected> bytes expected, <actual> found` | Do not start it again (see below) |
| `checksum-mismatch` | `the <part> does not have the pinned checksum` | Do not start it again (see below) |
| `bad-zip` | `the zip cannot be used: <reason>` | Do not start it again (see below) |
| `redirect-refused` | `the server sent a redirect that is not followed: <reason>` | Do not start it again (see below) |
| `http-status` | `the server answered with status <status>` | start it once more later; if it stays, report the word and the status: the address may have changed [L] |
| `invalid-source` | `the pinned value <field> is not valid` | a fault in the facts of this version; report it, and wait for a later version |
| `invalid-dir` | `store.tables_dir is not a valid directory path` | correct `store.tables_dir`: an absolute path without `\` |
| `write-failed` | `the file could not be written to store.tables_dir` | check that it is a directory, its owner and mode, and the free space [L] |

For `size-mismatch`, `checksum-mismatch`, `bad-zip` and `redirect-refused`, starting again seldom helps: the facts need
a new check. Report the word, and wait for a later version of the app. The command never accepts a file that does not
match.

[The messages of the SPEC](../../src/tables-command/SPEC.md#tables-command) also have `missing` and `unreadable`, which
a start of this command never gives.

After an error, a file that was already there is as it was.

## What stays behind

- The files of earlier years stay. The command deletes none.
- After a stopped command there can be a temporary file whose name ends with `.tmp`. The name starts with a dot, so
  `ls -A` shows it. You may delete it when no download runs.

The file of the tables is never put in a repository or passed on, because its reuse terms are unknown [?]. The backups
of the app do not hold it. After a lost disk, start the command again.
