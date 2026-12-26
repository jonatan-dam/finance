---
id: T082
title: "Import command: refuse to start with an unsafe Node.js environment"
module: import-command
type: feature
risk: security
spec: src/import-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T081]
paths: []
created: 2026-12-26
source: security review of T081
---
## Goal
`src/import-command/main.ts` refuses to start when `NODE_TLS_REJECT_UNAUTHORIZED` or `NODE_DEBUG` is set. The first can turn
off the check of certificates, so that the signed token and the bank data could go to another server; the second can print the
path of each request, and so the `uid` of an account, to stderr. The refusal is one fixed message with exit code 1, and comes
before any other file of the app is loaded. Today § Starting the command only asks this of whoever starts the command. This is
the "should" finding of the security review of T081, and it is needed **before first use** of the import command.

The spec phase amends `src/import-command/SPEC.md`:
- § Entry file: the check, its place in the order of steps, and the message.
- § Starting the command: the app now checks these two variables too. The list of settings that the environment must not hold
  also names `NODE_EXTRA_CA_CERTS`, which makes Node.js trust more certificates. That one stays a requirement and is not checked.
- § Out of scope: its first line no longer lists the two variables as not checked.
- § Acceptance criteria and § Synthetic examples: new ones for this check. IE1 to IE12 keep their meaning.
- `src/import-command/CLAUDE.md`, "Entry file": the same rule in one line.

The entry file of the consent command needs the same check. It is not built yet (T078, no task file yet), so the spec phase adds
the rule to `src/consent-command/SPEC.md` § Entry file ("What differs") and to CC19, and the task that builds that `main.ts`
implements it. If `src/consent-command/main.ts` is already merged when this task starts, its check and tests are part of this task.

Not in this task:
- Building the entry file of the consent command.
- Checking `NODE_EXTRA_CA_CERTS`, `--tls-keylog`, `--inspect` or the content of `NODE_OPTIONS`.
- The push command and the planner page.
- One shared file for the start checks of the entry files.
- A change to `runImportCommand`, the config, the facts or an ADR.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- This reverses a decision of T081, which left both variables as a requirement for whoever starts the command. The security
  review of T081 asked for the check. [V] (read from the task file of T081 and the merge gate's follow-up)
- Recommended: "set" means that the variable exists, whatever its value, so also `1` and an empty text. The rule then needs no
  knowledge of what Node.js does with a value. [U]
- Recommended: the check comes right after the one for `--disable-sigusr1`, and before the outputs, the signals, the resolve hook
  and the loading. IE2 then stays as it is: without the flag, the command still reads no variable. [U]
- Recommended: one message for both variables, which names both and never repeats a value, for example `finance import: unset
  NODE_TLS_REJECT_UNAUTHORIZED and NODE_DEBUG`. [U]
- With `NODE_DEBUG` set to `module`, `esm` or `*`, Node.js itself writes lines to stderr before `main.ts` runs. The app cannot
  prevent that, so a test that compares the whole of stderr uses a value such as `http`, `tls` or `undici`, which printed nothing
  before the check. [L] (tried with a small program on Node.js 26.13.1 on 2026-12-26)
- The tests of the refusal can start the repository's own `main.ts`: it ends before a file of the app is loaded, as in IE2. They
  never reach the aggregator. [L]
- No new dependency, config option, fact, outside host or listening port. [U]

## Before first use
This task is merged before the check by hand of the import command (`src/import-command/SPEC.md` § Check by hand, table in the
task file of T081). It adds no step of its own.
