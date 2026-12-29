---
id: T148
title: "Terminal: the questions in a terminal as a module of their own (spec)"
module: terminal
type: spec-only
risk: security
spec: src/terminal/SPEC.md#terminal
allow_deps: false
depends_on: [T078, T144]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
Write `src/terminal/SPEC.md` and `src/terminal/CLAUDE.md` for a small module that asks one question in a terminal and reads one line, hidden or visible. The code exists: `src/consent-command/terminal.ts`,
specified in `src/consent-command/SPEC.md` § Terminal (T078). The loan command needs the same questions for `enter` and `withdraw`, and another module may only be imported through its `index.ts`. This is the
first follow-up task that is still open in `src/loan-command/SPEC.md` § Out of scope. The behaviour stays exactly as it is. No code.

In scope:
- The public API of `src/terminal/index.ts`: `createAsk` and `TerminalParts`, with types of its own, so that the module imports nothing from a command. The type of `ask` stays the same as that of
  `ConsentCommandIo["ask"]`.
- The rules, limits, examples (Q1 to Q12) and known limits of § Terminal of the consent command, taken over without a change in meaning, and the two technical constants that belong to them.
- What the module may import and use, and who may import it: the entry files of commands, and tests.
- At most 12 acceptance criteria, with invariants and synthetic examples. They say which criteria of the consent command they take over, and that its commands behave as before.
- A table of each approved test file and test helper that the move changes, with the exact change: the tests of `terminal.ts`, their helper, and the checks of the imports, exports and timers of the
  consent command. No check gets weaker, and no case is dropped.
- A list of the places in the SPEC and the CLAUDE.md of the consent command that the move makes wrong. T149 changes them together with the code.
- § Out of scope, with a `Follow-up task:` line for each later piece.

Not in this task:
- Code and tests: T149 moves them.
- Any change in behaviour, such as a new kind of question, another limit, or editing a line with more keys.
- The entry file of the loan command (T150).
- A new dependency, and an automated test with a real terminal.

## Acceptance criteria (copied from the approved SPEC section)
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- A module of its own is the best way to share the questions, as `src/loan-command/SPEC.md` § Open questions recommends: exporting them from the consent command would load the code for the aggregator in the
  loan command, and a second copy would have to be kept equal by hand [U].
- The module is named `terminal` [U].
- The risk is security, because the consent command reads the pasted address with this code [U].
