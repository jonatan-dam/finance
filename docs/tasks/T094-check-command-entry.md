---
id: T094
title: "Check command: entry file and the script finance:check"
module: check-command
type: feature
risk: security
spec: src/check-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T093]
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The user of the app, or an outside scheduler, can run the balance check of the stored records with `pnpm finance:check`. The task adds
`src/check-command/main.ts` and that script. The entry file gives the function of T093 the parts of the real process and ends with its
exit code. It is the second follow-up task in `src/check-command/SPEC.md` § Out of scope, which asks the spec phase to write the
section "Entry file" first: the steps, `--disable-sigusr1` (ADR 0017), how it finds out whether stdout is a terminal, a stop signal,
closed outputs, how the command is started and the check by hand. The model is `src/import-command/main.ts` with
`src/import-command/SPEC.md` § Entry file.

Not in this task:
- A change to what the command does or prints (T093), and the transfers (T095).
- Service or timer files for one machine, and a schedule inside the app.
- One shared file for the start check, the resolve hook and the signals of the entry files.
- The push command's balance comparison, and alerts (roadmap G5).

## Acceptance criteria (copied from the approved SPEC section)
From `src/check-command/SPEC.md` § Acceptance criteria, "Entry file (T094)". Section names and example numbers are those of that SPEC.

Tests start `main.ts` as a child process from an unrelated working directory, with `--disable-sigusr1` unless stated, and with
temporary directories, keys made by the test and synthetic values. They compare the whole of stdout and stderr. The command contacts
nothing, so they can start the repository's own `main.ts`, also with a store. "A copy" is the program files in a temporary directory
with a link to the installed packages; "a stand-in" is a copy whose module index file is replaced by one of the test. CK2 to CK12
still hold.

- [ ] CE1 (amends CK1) `src/check-command/main.ts` exists, exports nothing and is imported by no file. It imports only what §Imports
      and disk names for it. Every other file of the module still meets CK1, and `index.ts` exports no new name. The test-writer
      changes the approved import tests of CK1 only so that they leave out `main.ts`. `package.json` has the script `finance:check`
      with exactly `node --disable-sigusr1 src/check-command/main.ts`, no other changed script and no new dependency.
- [ ] CE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command
      gives 1, an empty stdout and on stderr only `finance check: start Node.js with --disable-sigusr1`. This also holds with a wrong
      argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http`, and in a directory that holds no file of the app but `main.ts`.
- [ ] CE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives 1, an empty stdout
      and on stderr only `finance check: unset NODE_DEBUG`. This also holds with a wrong argument, without `FINANCE_CONFIG`, and in a
      directory that holds no file of the app but `main.ts`. With `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, K1 gives its result.
- [ ] CE4 The repository's own `main.ts` gives the stdout, stderr and exit code of K1, K2, K9, K10 and K12 (stderr with its prefix).
      An unset `FINANCE_CONFIG` gives 1 with its message of §Messages, and so does a secrets directory inside the repository.
- [ ] CE5 With `--show-amounts` and with stdout as a pipe, a regular file and `/dev/null`, the repository's own `main.ts` gives K4:
      exit code 1, nothing on stdout and only the terminal message on stderr. When the store path names no file, none has been made.
- [ ] CE6 In a copy whose index file sets `process.stdout.isTTY` to `true` while it is loaded and then gives the real
      `runCheckCommand`, K3 gives its lines and exit code 2. With a stand-in that sets it to `true`, `stdoutIsTerminal` is `true`; with
      `false`, `1`, `"true"` and without setting it, `stdoutIsTerminal` is `false`.
- [ ] CE7 While a stand-in that has written a line waits for a timer of 60 s, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the
      process by that signal within 5 s, and stderr is empty. The same holds while the stand-in is in a synchronous loop.
- [ ] CE8 The repository's own `main.ts` is ended with SIGTERM at 10 or more moments, spread over the time that a whole command takes.
      With no store file at the start, the next command gives K11 each time. With the store of K1, the next command gives K1 each
      time, and the rows of the store have not changed.
- [ ] CE9 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and
      it goes on and ends by itself with the result of the stand-in. The same check on a small test program that runs without the
      flag does see an inspector, so the test can fail. Both use a free inspector port.
- [ ] CE10 When the reading ends of stdout and stderr are closed before the first line, K1 still gives 0, K2 gives 2 and K10 gives 1.
- [ ] CE11 In a copy without the link to the packages, and in one without `src/reconcile`, the command gives 1, an empty stdout and on
      stderr only `finance check: unexpected error`, with no path.
- [ ] CE12 A stand-in gets exactly the fields of `CheckCommandIo`: `args` are the arguments given, `env` has a variable set by the
      test, and `repoDir` is the directory of the copy. Its results 0, 1 and 2 each become the exit code. When it writes 1 MiB of
      lines to `out` and to `err` just before its result, every line arrives, also with a slow reader. The examples K13 to K17 pass
      as tests, and every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** § Entry file in `src/check-command/SPEC.md` (steps, terminal, stop signal, § Starting the command, § Check by hand), CE1 to
  CE12, the examples K13 to K17, and the texts there that called this part still to be built. The rules for `main.ts` in the
  module's `CLAUDE.md`. Commit: `T094: hand-off spec`.
- **Next step:** after approval, the tests phase writes the tests of CE1 to CE12. `tests/helpers/push-entry.ts` (`startNode`) and
  `tests/helpers/import-entry.ts` (copies and stand-ins) have models for them.
- **Failing checks:** none known; `pnpm check` was not run, because only documents changed.
- **Files changed:** `src/check-command/SPEC.md`, `src/check-command/CLAUDE.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The SPEC had no section "Entry file" before this task. The spec phase wrote it, with the anchor `entry-file` and 12 criteria, and
  amended CK1 for `main.ts`. [V] (read from `src/check-command/SPEC.md`)
- The risk is security: the process holds the store key, and the terminal check decides whether amounts may be printed. [U]
- No new dependency, outside host or listening port. The command contacts no bank and no Actual server. [V] (read from the SPEC)
- The implementer adds the one script `finance:check` to `package.json` and changes no existing one, as T081 did for
  `finance:import`. [U]

Decided in the spec phase, without an interview:
- Stdout is a terminal only when `process.stdout.isTTY` is exactly `true`; anything else counts as no terminal, so a doubt never
  prints amounts. [U]
- No handler for a stop signal: it ends the process at once. The store creates its file empty and runs each migration in one
  transaction with its version number, so `openStore` goes on from either state. [V] (read from `src/store/open.ts` and
  `src/store/schema.ts`) That SQLite rolls back a transaction that was cut off was not tried [L]; CE8 tests ended commands.
- `NODE_DEBUG` is refused, whatever its value, with a line of its own. Node.js then writes lines to stderr that the app does not
  control, some with paths [L]; what each value prints was not looked at [?], and the refusal makes that unnecessary. [U]
- `NODE_TLS_REJECT_UNAUTHORIZED` is not refused: the command makes no connection. A shared environment that is right for the import
  command has neither variable set, so the difference changes nothing there. [U]
- The process ends by itself, as in the push command, and not with `process.exit` as in the import command: nothing here can keep
  it alive. [V] (read from `src/check-command/command.ts`)
- The tests get no real terminal: no helper of the repository makes one. A copy sets `isTTY` instead (CE6), and H2 uses a real
  one. [U]
- The tests may start the repository's own `main.ts` with a store, unlike those of the import command, because this command contacts
  nothing. [V] (read from the SPEC)
- Exactly 12 criteria, so the task is not split. No ADR (ADR 0017 already decides the flag), fact, config option, outside host or
  listening port. [V]
- Small test programs for signals, closed outputs and `NODE_DEBUG` could not be run in this session: the role may not write
  temporary files, and the sandbox refused the inline programs. What rests on them is marked [L] or [?] in the SPEC. [V]
- For the reviews: the `package.json` half of CE1 can have no proven test, as in T081, so the review checks the script by
  reading it. [L]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. `src/check-command/SPEC.md`
§ Check by hand has the steps in full, with what to expect. It uses the test store and test config of the import command's check by
hand, after its step H1, with synthetic data. Generic results only: `ok`, or what went wrong. Never an amount, date of a balance,
account, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 the command in a terminal: one line for each account, without amounts | | |
| H2 with `--show-amounts` in a terminal: days and differences too | | |
| H3 with `--show-amounts` to a file and through a pipe: refused | | |
| H4 a start by the scheduler, with the exit code it reports | | |
| H5 the output of H1, H3 and H4 holds no amount, day or personal detail | | |
