---
id: T193
title: "Alert command: entry file and the script finance:alert"
module: alert-command
type: feature
risk: security
spec: src/alert-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T191, T192]
paths: []
created: 2027-01-01
source: roadmap G5
---
## Goal
The user of the app, or an outside scheduler, can send the alerts that are due with `pnpm finance:alert`. The task adds `src/alert-command/main.ts` and that script. The entry file gives the function of T192 the parts of
the real process, among them `connect` of `node:tls` and `randomBytes` of `node:crypto`, unchanged, and ends with its exit code. `src/alerts/SPEC.md` § Out of scope asks for it in the line "Alert command: entry file and
script".

The spec phase first writes the section "Entry file" with the anchor `entry-file`:
- The steps, `--disable-sigusr1` (ADR 0017), and the environment variables with which the command refuses to start. The models are `src/check-command/SPEC.md` § Entry file and, for a command that uses the network,
  `src/import-command/SPEC.md` § Entry file.
- A stop signal, closed outputs, the longest time until the process ends, and how the command is started, after the import command.
- How a test starts the program without contacting a mail server outside the machine.
- The check by hand, which takes over H1 to H5 of `src/alerts/SPEC.md` § Check by hand.

Not in this task:
- A change to what the function does or prints (T192).
- Service or timer files: a follow-up of `src/deployment/SPEC.md` § Out of scope (roadmap G7).
- Runbooks. What they still say about alerts is corrected by the tasks for the runbook of the mail settings and for the service.

## Acceptance criteria (copied from the approved SPEC section)
From `src/alert-command/SPEC.md` § Acceptance criteria, Entry file, which also says how the tests are set up and how they stay on the machine (the start file, the test authority, the accepting and the silent server, a copy, a stand-in).
X17 to X24 are in its § Synthetic examples. AC1 to AC12 still hold. No approved test changes.

- [ ] AE1 `src/alert-command/main.ts` exists, exports nothing and is imported by no file. It imports and uses only what §Imports and disk names for
      it. Every other file of the module still meets AC1, and `index.ts` exports no new name. `package.json` has the script `finance:alert` with
      exactly `node --disable-sigusr1 src/alert-command/main.ts`, no other changed script and no new dependency. No approved test changes.
- [ ] AE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives 1, an
      empty stdout and on stderr only `finance alert: start Node.js with --disable-sigusr1`. This also holds with an argument, without
      `FINANCE_CONFIG`, with each of the two variables of AE3, and in a directory that holds no file of the app but `main.ts`.
- [ ] AE3 With the flag, and with `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `1` or an empty text, with `NODE_DEBUG` set to `http`, `tls`, `undici` or
      an empty text, or with both set, the command gives 1, an empty stdout and on stderr only `finance alert: unset NODE_TLS_REJECT_UNAUTHORIZED and
      NODE_DEBUG`. For each of the two variables this also holds with an argument, without `FINANCE_CONFIG`, and in a directory that holds no file
      of the app but `main.ts`.
- [ ] AE4 The repository's own `main.ts` gives X19 without a connection to the server of the test, so it has loaded the repository's own `data`. An
      argument, an unset `FINANCE_CONFIG`, a config without `alerts.mail_server` and a secrets directory inside the repository each give 1 with the
      message of §Messages and nothing on stdout, and no store file is made. A copy without `data` gives the line of step 10 and 2, also when the
      working directory has a valid `data`.
- [ ] AE5 With the accepting server, the repository's own `main.ts` gives X20 and then X21. The server gets one connection and one mail in all, with the
      user, password, sender and receiver of the setup. The time in its header `Date` lies between the start and the end of the command, to the
      second, and nothing that the server received holds the host name of the machine. The mails of two commands with different alerts have
      different `Message-ID`s, each with 32 hex digits before the `@`.
- [ ] AE6 Without the test authority, the repository's own `main.ts` gives X22: the server has received no byte of the mail conversation. The result is
      the same with `NODE_EXTRA_CA_CERTS` naming a file with the certificate of the test authority. It is also `tls` with the test authority and a
      certificate for another name. X23 gives `network`.
- [ ] AE7 While the command waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent once, ends the process by that signal within 5 s (X24).
      Stdout and stderr are empty, and the saved list has not changed. The next command, with the accepting server, gives X20.
- [ ] AE8 The repository's own `main.ts`, with the accepting server and `E` due, is ended with SIGTERM at 10 or more moments, spread over the time that a
      whole command takes. Each time the next command gives 0, `E` is then in the list, no other row of the store has changed, and the server has got
      one or two mails from the two commands together. With no store file at the start, the next command gives 0 and `alerts: none new` each time.
- [ ] AE9 While the command waits for the silent server, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port,
      and it goes on running. The same check on a small test program that runs without the flag does see an inspector, so the test can fail. Both use
      a free inspector port.
- [ ] AE10 When the reading ends of stdout and stderr are closed before the first line, X20 still gives 0, with the mail sent and the list saved, X22
      gives 2, and an argument gives 1.
- [ ] AE11 In a copy without the link to the packages, and in one without `src/tax`, the command gives 1, an empty stdout and on stderr only `finance
      alert: unexpected error`, with no path.
- [ ] AE12 A stand-in gets exactly the fields of `AlertCommandIo`: `args` are the arguments given; `env` has a variable set by the test; `repoDir` is the
      directory of the copy and `dataDir` its `data`; `now()` lies between the start and the end of the child process; `connect` and `randomBytes`
      are the same functions as those that the stand-in itself imports from `node:tls` and `node:crypto`. Its results 0, 1 and 2 each become the
      exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result and leaves a timer of 60 s open, every line arrives, also
      with a slow reader, and the process is gone within 5 s after the last one. The examples X17 to X24 pass as tests, and every fixture carries
      `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; it waits for the spec gate.
- **Done:** the section "Entry file" with its steps, how the command is started, the check by hand, the criteria AE1 to AE12 and the examples X17 to X24. Commit: "T193: hand-off spec".
- **Next step:** the spec gate, then the tests phase. The closest model for the tests is T081 (`tests/helpers/import-entry.ts`, `src/import-command/entry.*.test.ts`), with `tests/helpers/certificates.ts` for the test authority and
  `tests/helpers/alert-command.ts` for the stored data. The start file of the SPEC is new: try it first with a small program.
- **Failing checks:** none; only Markdown files changed, and `pnpm check` was not run.
- **Files changed:** `src/alert-command/SPEC.md`, `src/alert-command/CLAUDE.md`, `src/alerts/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The name of the script is `finance:alert`, because `src/deployment/SPEC.md` already plans the service `finance-alert.service`. [U]
- The implementer adds this one script to `package.json` and changes no existing one, as T094 did for `finance:check`. [U]
- The risk is security: the process holds the store key and the mail password and opens a connection. [U]
- No new dependency or listening port. The only outside host is the mail server in the config (ADR 0025). [V] (read in this repository)

Decided in the spec phase, without an interview (unattended run):
- The command refuses to start with `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` set, with one fixed line, as the import command does. `sendAlertMail` checks the certificate in any case, so the first one is a second lock. [U]
- No handler for a stop signal, as § Stop signal and longest time of T191 already says. [V] (read in `src/alert-command/SPEC.md`)
- The command ends with `process.exit` after both outputs are written, as the import command does, because Node.js cannot cancel a name lookup that still runs when the time limit of the sending is over [L]. A connection that was still
  being made and was then destroyed did not keep the process alive: tried on Node.js 26.13.1 on 2027-01-01. [L]
- `connect` and `randomBytes` are passed as they are, without a wrapper, so that a test can compare the functions themselves. [U]
- The tests run the unchanged program and load a module of the test before it, which replaces the name lookup and, where needed, adds the test authority. The program has no switch for tests, because such a switch could weaken the check
  of the certificate. The two replacements were each tried in a small program on 2027-01-01. [L]
- Two trials were not allowed in this session: whether `process.exit` ends the process while a lookup is blocked [?], and what Node.js prints with `NODE_DEBUG` about a connection [L]. Both are open questions of the SPEC, and neither
  holds back the tests.
- The check by hand moved from `src/alerts/SPEC.md` to the SPEC of this module, where H1 to H5 kept their numbers; H6 to H8 are new. It uses an invented tax-card gap, so it needs no bank. [U]
- The line in `src/deployment/SPEC.md` that says the alert command does not exist yet stays for the follow-up task that adds its service. [U]
- Exactly 12 criteria, so the task is not split. No new fact, config option, dependency or ADR. [V] (read in this repository)
- For the reviews: the `package.json` part of AE1 has no proven test, as in T081 and T094, so the review checks the script by reading it. [L]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. Only `ok` or the failure word is reported, never an address, host or other real value.
- Do the steps of `src/alert-command/SPEC.md` § Check by hand, with a mail server and a mailbox of their own and a test config and test store that hold nothing else that is real.
- After that, put the mail server in the private instance config and its password in the secrets directory.

| Step | Date | Result |
|---|---|---|
| H1 one alert is due: one mail arrives, with the right text and time | | |
| H2 the headers that the app wrote do not name the machine | | |
| H3 a wrong password, once only | | |
| H4 the port of the server that starts without encryption, where there is one | | |
| H5 a name that the certificate does not have, where there is one | | |
| H6 the right settings again, and then the command once more | | |
| H7 a start by the scheduler, once the service exists | | |
| H8 the output of every step holds no address, host, password or amount | | |
