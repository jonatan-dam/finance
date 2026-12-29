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
From `src/terminal/SPEC.md` § Acceptance criteria. T148 writes no code; T149 meets them. Section names and Q1 to Q12 are those of that SPEC.

- [ ] TQ1 (with TQ2 and TQ3, takes over the part of CC31 about `terminal.ts`) `src/terminal/index.ts` exports exactly `createAsk` at run time and, with the types counted, exactly `createAsk` and `TerminalParts`. The type checker finds both equal to
      § Public API, and the function that `createAsk` returns equal to `ConsentCommandIo["ask"]`.
- [ ] TQ2 (takes over CC1 for this code) A test that reads the module's source files, tests left out, finds only imports of the module's own files, no computed import, and none of `process.`,
      `console.`, `fetch(`, `globalThis`, `getBuiltinModule`, `import.meta`, `Date.now` and `new Date()`. `src/terminal/terminal.ts` is the only one with a timer.
- [ ] TQ3 Of all files in `src`, `tests` and `scripts` outside the module, tests and `tests/` left out, exactly those of a fixed list import a file of `src/terminal`, and each imports only `index.ts`. The list is
      `src/consent-command/main.ts`. A later task whose SPEC names one more entry file adds that file, and nothing wider.
- [ ] TQ4 (takes over CC20) A hidden question gives Q1 to Q6 and Q12: the line is returned, and only the prompt and one line break are written. Each row of the table in § A hidden line behaves as described,
      also when a piece of the input ends anywhere, between the bytes of one character too. Lines of 16384 and 16385 characters behave as in § A hidden line, also when Backspace follows the longer one.
- [ ] TQ5 (takes over CC37) Every way in which a question can end gives the answer of § Terminal, for a hidden and a visible question: Enter; in each of steps 2, 4 and 6 an aborted `signal` and the end, an
      `error` event and a `close` event of the input; a `setRawMode` that throws or makes the input give an `error` event; and a `write` that throws. After each of them the last call of `setRawMode` was with
      false (unless `setRawMode` is what fails), the input is paused, the listeners of the question are gone, and `ask` has not rejected. A question after a stop, or after an end or error of the input that
      came during or between questions, gives null at once, writes nothing and does not call `setRawMode`. An input without `setRawMode` gives null and no prompt.
- [ ] TQ6 (takes over CC38) What is typed before the prompt is dropped (Q9), and so are the other lines of a paste, in the same piece or in later ones less than 100 ms apart (Q8, Q10). None of it answers the
      next question or is written. The prompt is not written before the input has been quiet for 100 ms, and `ask` does not resolve earlier than 100 ms after the last piece, unless the input ends or fails.
      Raw mode is on while anything is dropped.
- [ ] TQ7 (takes over CC39) A visible question gives Q7 and Q11: the prompt is written after raw mode went off, a line in several pieces is joined, and control characters in it stay. A line break is
      written only when the question ends without Enter.
- [ ] TQ8 Property tests (fast-check, fixed seed) check every invariant below.
- [ ] TQ9 The consent command uses this code and behaves as before. `src/consent-command/main.ts` imports `../terminal/index.js`, and no other source file of that module contains the names `createAsk`,
      `TerminalParts`, `QUIET_INPUT_MS` or `MAX_HIDDEN_LINE_LENGTH`, or a timer. Its criteria CC1 to CC19 and CC21 to CC36 still pass, with their test files unchanged except for
      `consent-command.exports.test.ts` (CC1 and CC31), which changes only as § Existing rules and tests that change says.

## Progress / hand-off (written by /end-session)
- **Phase and state:** spec phase done; waits for the spec gate.
- **Done:** `src/terminal/SPEC.md` (new): the public API, the rules and limits of a question, TQ1 to TQ9, the invariants, Q1 to Q12, the approved tests that the move changes, the places in the SPEC and the
  `CLAUDE.md` of the consent command that it makes wrong, and § Out of scope. `src/terminal/CLAUDE.md` (new). Two lines in `src/loan-command/SPEC.md` point to it. Commit: `T148: hand-off spec`.
- **Next step:** the spec gate, then T149.
- **Failing checks:** none known, and none were run: no code changed. The list of affected tests comes from reading and searching the code. The move was not tried out, because this role may not write a copy of the
  code, also not in a temporary directory; one try to start the existing tests was refused. The test blocks were counted in the source.
- **Files changed:** `src/terminal/SPEC.md`, `src/terminal/CLAUDE.md`, `src/loan-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- A module of its own is the best way to share the questions, as `src/loan-command/SPEC.md` § Open questions recommends: exporting them from the consent command would load the code for the aggregator in the
  loan command, and a second copy would have to be kept equal by hand [U].
- The module is named `terminal` [U].
- The risk is security, because the consent command reads the pasted address with this code [U].

Decided in the spec phase, without an interview:
- 9 criteria, so the task is not split. TQ4 to TQ7 take over CC20 and CC37 to CC39, TQ1 to TQ3 the part of CC1 and CC31 about this code. The examples keep the numbers Q1 to Q12. [U]
- `createAsk` writes out the type of the function it returns, and the module exports no third name for it. A test compares it with `ConsentCommandIo["ask"]`. [U]
- Only entry files may import the module, by a fixed list in a test, as SR1 does for the secrets. That is as strict as the present check, which allows one file. T150 adds the second. [U]
- CC1 and CC31 will allow `main.ts` of the consent command one more index file, `src/terminal/index.ts`, in place of the module's own `terminal.ts`. No other file of that module may import it, and TQ2 repeats
  every refusal of CC1 for the moved code. So no approved criterion gets weaker. T149 makes the change; nothing in the SPEC of the consent command changed here. [U]
- That the old code is gone is tested by its names in the source files, not by asking whether the file exists: `pnpm test:prove` cannot remove a file. The review of T149 checks that the file is deleted. [V] (read
  in `scripts/prove-tests.mjs`)
- The helper `tests/helpers/terminal.ts` imports the public API instead of loading a file by its path. The path was needed only because the code was internal. [U]
- Four things that the code already does are now written down: Ctrl+C also ends a line that is too long with null (an approved test checks it), a visible line is read as UTF-8, the module has no limit of its own
  for a visible line, and `createAsk` adds three listeners that stay. § What the caller must do collects what the entry file and the command already do. [V] (read in the code and the tests)
- The two cases that T078 left open stay open, with the present behaviour described, because deciding them would change approved tests beyond the move. They are a follow-up. [U]
- `src/loan-command/SPEC.md` changed in two lines that are no criteria: the follow-up line now names T148 and T149, and the open question about the shared module is decided. [U]
- No fact, config option, dependency or ADR was added, and no decision reserved for the owner came up. [U]
