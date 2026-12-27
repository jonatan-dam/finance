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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The SPEC has no section "Entry file" yet. The spec phase writes it, with the anchor `entry-file` and at most 12 criteria, and amends
  CK1 for `main.ts`. [V] (read from `src/check-command/SPEC.md` § Out of scope)
- The risk is security: the process holds the store key, and the terminal check decides whether amounts may be printed. [U]
- No new dependency, outside host or listening port. The command contacts no bank and no Actual server. [V] (read from the SPEC)
- The implementer adds the one script `finance:check` to `package.json` and changes no existing one, as T081 did for
  `finance:import`. [U]

For the spec phase to settle, with the proposed answer:
- Whether stdout is a terminal. Proposed: only when `process.stdout.isTTY` is exactly `true`; anything else counts as no terminal, so
  a doubt never prints amounts. [U]
- A stop signal. Proposed: no handler, so the signal ends the process at once, because the command only reads and leaves nothing half
  done (§ Stop signal of the SPEC). The spec phase checks this against how the store creates or migrates its file. [L]
- The two environment variables that the import command refuses (T082). Proposed: decide per variable. This command makes no
  connection, so the check of certificates has no effect here; whether `NODE_DEBUG` can print a path or stored data has to be looked
  at. [?]
- How the tests get a terminal. Proposed: child processes cover the refusal without a terminal; the real terminal is a step of the
  check by hand, unless a helper of the repository already gives one without a new dependency. [U]

## Before first use
Done by the user of the app, never by an AI session or a test. It does not hold back the merge. It uses a test store with synthetic
data. The spec phase writes the steps in full in the SPEC and puts their table here. Generic results only: `ok`, or what went wrong.
Never an amount, date, account, path or real value.
