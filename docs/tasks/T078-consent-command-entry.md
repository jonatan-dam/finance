---
id: T078
title: "Consent command: entry file and hidden prompt in a terminal"
module: consent-command
type: feature
risk: security
spec: src/consent-command/SPEC.md#entry-file
allow_deps: false
depends_on: []
paths: []
created: 2026-12-26
source: roadmap G1
---
## Goal
The user of the app can start the consent command from a terminal with `pnpm finance:consent give <bank>`, `status`,
`status --check`, `revoke <bank>` and `revoke --forget <bank>`. The task adds `main.ts`, the program that gives
`runConsentCommand` everything it takes from the process, and `terminal.ts`, the function behind `ask`. What the user pastes is
read hidden, so it is not shown and does not get into the shell history. `src/consent-command/SPEC.md` § Entry file describes
both, and CC19 and CC20 are their criteria. The task builds on the whole command (T073 to T077, merged) and follows the entry file
of the push command (`src/push-command/SPEC.md` § Entry file, `src/push-command/main.ts`).

This is the last task of the module that § Out of scope lists.

Not in this task:
- A change to what the commands do, ask or print (T074, T075, T077).
- The import command, and anything else that calls `readBankConsent` or `aggregatorOptions`.
- A local listener for the redirect, or opening a browser.
- One shared file for the start check, resolve hook and signals of the entry files.
- The known limits in § Out of scope, such as forgetting a document that the store cannot open.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The type is feature and the risk security: the entry file handles a one-time code, stop signals and the terminal, and is the
  first thing that connects the command to the real network. [U]
- No new dependency, outside host or port. The host is the one of the fact `enable_banking.api.base_url`, for which the adapter
  and its HTTP client are built (T072). [V] (read from the SPEC)
- The implementer adds the one script `finance:consent` to `package.json` and changes no existing one. As with `finance:push` in
  T062, the review checks the script by reading it if `pnpm test:prove` cannot prove a test of it. [U]

Known at the start, for the tests phase:
- The approved test of CC1 (`src/consent-command/consent-command.exports.test.ts`) holds for every source file of the module and
  refuses `node:` imports, `process` and `globalThis`. `main.ts` needs an exception there, as PE1 made for the push command. The
  exception is for `main.ts` only; `terminal.ts` keeps all rules. The spec phase amends CC1 to say so. [V] (read from the test)

For the spec phase to settle in § Entry file, each with a proposed answer:
- In raw mode Ctrl+C is a character and gives no SIGINT, so `terminal.ts` must tell `main.ts` about it, and `stopped()` must
  then be true. Proposed: a function that `main.ts` passes in, the same one that the signal handlers call. [L]
- What a visible question does, because § Entry file describes mostly the hidden one. Proposed: the terminal stays in its normal
  mode, one line is read without its line break, and the end of input or a stop signal gives null. `terminal.ts` may import no
  built-in, so it reads the stream itself and not through `node:readline`. [U]
- Text that comes in pieces, or as several lines at once. Proposed: a character cut between two pieces is read whole; only the
  first line answers the question; the rest is dropped and never answers a later question, because a question about a link must
  not be answered by accident. [U]
- Marks that some terminals put around a pasted text, and other control characters in a hidden line. Proposed: the command does
  not turn such marks on, and drops control characters other than those that § Entry file names. [U]
- An account's name in a prompt comes from the bank and could hold control characters, which a terminal would act on. No text of
  the SPEC removes them today. [V] (read from `src/consent-command/linking.ts`) Proposed: `terminal.ts` leaves out every control
  character of a prompt except the line break. [U]
- The process must end by itself after the last question, so the standard input may not keep it open. [L]
- Whether what is left in the input can reach the shell stays [U]; step H6 of the check by hand looks at it.

## Before first use
The check by hand of `src/consent-command/SPEC.md` § Check by hand, done by the user of the app in a terminal and a browser, with the
aggregator's test bank, a test store and a test config. It does not hold back the merge. Never by an AI session or a test.
Generic results only: `ok`, or what went wrong. Never a host, address, id, key, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 first consent, with a wrong text pasted first | | |
| H2 `status --check` | | |
| H3 renewal | | |
| H4 Ctrl+C at the first linking question | | |
| H5 `revoke`, then `status` | | |
| H6 the terminal and the shell history after each step | | |
