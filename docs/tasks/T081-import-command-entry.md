---
id: T081
title: "Import command: entry file and start by an outside scheduler"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T080]
paths: []
created: 2026-12-26
source: roadmap G2
---
## Goal
The user of the app, or an outside scheduler, can start the import with one command. The task adds `src/import-command/main.ts`
and the script `finance:import`, as `src/import-command/SPEC.md` § Entry file (T079) describes them. The entry file refuses to
start without `--disable-sigusr1` (ADR 0017), turns SIGINT, SIGTERM and SIGHUP into the stop signal of the command, passes the
real clock and HTTP client to the function of T080, and ends with its exit code. It follows `src/push-command/main.ts` and
`src/push-command/SPEC.md` § Entry file. This is the last task that roadmap goal G2 needs.

Not in this task:
- A change to what the command does or prints (T080).
- Service or timer files for one machine, and a schedule inside the app.
- One shared file for the start check, resolve hook and signals of the entry files.
- The push command, the balance check and alerts.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The spec phase only takes over the criteria that the SPEC of T079 gives to this task. It changes the SPEC only where a gap
  shows. [U]
- The risk is security: the entry file is the first thing that connects the import to the real network. [U]
- No new dependency, outside host or listening port. [V] (read from the specs)
- The implementer adds the one script `finance:import` to `package.json` and changes no existing one, as T062 did for
  `finance:push`. [U]
- The tests start `main.ts` as a child process with synthetic data and never reach the aggregator. The base URL comes from the
  facts file of the repository, so a test of the real HTTP client needs a case that sends no request, for example a bank
  without a consent. The spec phase settles how far the tests go. [L]
- The boundary tests of this module need an exception for `main.ts` only, as PE1 made for the push command. [L]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. The SPEC of T079 has the final
list of steps. It uses the aggregator's test bank, a test store and a test config, and needs a consent given with the consent
command. Generic results only: `ok`, or what went wrong. Never a host, address, id, key, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 first import when an account is due | | |
| H2 the same command again at once: nothing is due, and no request is sent | | |
| H3 a run without a consent | | |
| H4 a stop signal during a run | | |
| H5 a start by the scheduler, with the exit code it reports | | |
| H6 the output of every step holds no amount, token or personal detail | | |
