---
id: T149
title: "Terminal: move the questions of the consent command to their own module"
module: terminal
type: feature
risk: security
spec: src/terminal/SPEC.md#terminal
allow_deps: false
depends_on: [T148]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Build `src/terminal` as its SPEC (T148) describes it, by moving `src/consent-command/terminal.ts` and its two constants there. Afterwards `src/consent-command/main.ts` takes `createAsk` from
`src/terminal/index.ts`, and the entry file of the loan command (T150) can use the same code. The user of the app sees no difference: every question of the consent command behaves as before.

In scope:
- `src/terminal/index.ts` with the exports of the SPEC. `src/consent-command/terminal.ts` is gone, so the code exists once.
- The spec phase copies the approved criteria of T148 and corrects the places in the SPEC and the CLAUDE.md of the consent command that the move makes wrong, by the list of T148.
- The tests of `terminal.ts` move with the code. The test-writer changes approved tests and helpers only as the table of T148 says. Every case stays, and no check gets weaker.

Not in this task:
- Any change in behaviour, in a limit or in a text that is shown.
- Any other change to the consent command, its commands or its start checks.
- The entry file of the loan command (T150).
- A new dependency.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- The old file is removed instead of being kept as a re-export, so that there is one place to import from [U].
- When an approved test outside the table of T148 fails, the session stops and reports it [U].

## Before first use
- Repeat the checks of `src/consent-command/SPEC.md` § Check by hand that are about typing and pasting in a terminal, as no automated test uses a real terminal.
