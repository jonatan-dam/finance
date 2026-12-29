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
From `src/terminal/SPEC.md` § Acceptance criteria, approved in T148 and unchanged. Section names and Q1 to Q12 are those of that SPEC.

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
- **Phase and state:** implement phase done. All 3 steps of `docs/tasks/T149-plan.md` are finished, without a deviation.
- **Done in the implement phase:** the code is moved. Commit: `T149: move the questions in a terminal to src/terminal`. Compared with the old code, only comments, imports and the written-out return type
  differ. `src/consent-command/terminal.ts` is gone from git and from the disk. All 819 tests in the 33 files of the two modules pass.
- **Done in the plan phase:** the plan. Commit: `T149: hand-off plan`.
- **Done in the tests phase:** the approved tests and the helper are moved and changed by the table in `src/terminal/SPEC.md` § Approved tests and helpers; the stub and the new tests are written. Commit: `T149: hand-off tests`.
  - `src/terminal/terminal.exports.test.ts` (new): TQ1, TQ2, TQ3.
  - `src/terminal/terminal.hidden.test.ts` (moved, 15 blocks): TQ4.
  - `src/terminal/terminal.ends.test.ts` (moved, 13 blocks): TQ5.
  - `src/terminal/terminal.drops.test.ts` (moved, 9 blocks): TQ6.
  - `src/terminal/terminal.visible.test.ts` (moved, 8 blocks): TQ7, and the types of TQ1.
  - `src/terminal/terminal.properties.test.ts` (moved, 3 blocks): TQ8.
  - `src/consent-command/consent-command.exports.test.ts` (changed): TQ9, with CC1 and CC31. The other test files of that module are unchanged and cover the rest of TQ9.
  - `tests/helpers/terminal.ts` (changed): takes `createAsk` from `src/terminal/index.ts`. Every `expect` and the fake streams are as before.
- Proof: 136 tests in 7 files pass with the throwaway implementation. Shown to fail: 124 on the stubs, 5 on 20 deliberate faults, 0 by the type check only. Not checked (names that existed before): 7. Slow
  (over 1 s): none.
- **Next step:** the code review and the security review. No test can check that `src/consent-command/terminal.ts` is gone and not only empty, so the review repeats that check.
- **Failing checks:** in `test`, 9 tests of B11 and B14 in `src/actual-sync` (2 files), which are recorded as failing in the AI sandbox only; this branch does not change that module. The other 15686 tests
  pass. `pnpm check` would stop there, so its parts were run separately, and `test` as two halves. `typecheck`, `lint`, `format:check`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and
  `public:check` pass.
- **Files changed in the implement phase:** `src/terminal/terminal.ts` (moved from `src/consent-command`), `src/terminal/limits.ts`, `src/terminal/index.ts`, `src/consent-command/limits.ts`,
  `src/consent-command/main.ts`, `docs/STATUS.md`, this file.
- **Files changed in the plan phase:** `docs/tasks/T149-plan.md`, `docs/STATUS.md`, this file.
- **Files changed in the tests phase:** the test files and the helper above, `src/terminal/index.ts` and `src/terminal/types.ts` (stub and types), `docs/STATUS.md`, this file. The five moved files are gone from
  `src/consent-command`.

## Decisions and assumptions (with labels)
- The old file is removed instead of being kept as a re-export, so that there is one place to import from [U].
- When an approved test outside the table of T148 fails, the session stops and reports it [U].

Decided in the spec phase, without an interview:
- TQ1 to TQ9 are taken over from T148 word for word. 9 criteria, so the task is not split. [U]
- The SPEC and the `CLAUDE.md` of the consent command changed only where the two lists of T148 say. CC1 no longer names `terminal.ts`; CC20 and CC37 to CC39 are pointers to TQ4 to TQ7; no other criterion
  of that module changed, except that the introduction of § Entry file no longer counts CC20 among those that still hold. [U]
- The two cases that the tests leave open (`src/terminal/SPEC.md` § Open questions) stay open here, as T148 decided. The code keeps what it does. [U]
- The number of test blocks in the table of T148 agrees with the source: 15, 9, 13, 3 and 8 in the five files of `terminal.ts`, and 6, 3 and 3 in the exports test. [V] (counted in the code)
- No fact, config option, dependency or ADR was added, and no decision reserved for the owner came up. [U]

Decided in the tests phase:
- `main.ts` may import the module as `../terminal/index.js` only, not with the ending `.ts`, because TQ9 names that text. [U]
- The names of TQ9 are looked for in the whole text of each file, comments too, as the criterion says "contains". Timers are looked for in the code without comments, as before. [U]
- The two comments about the cases that are not settled now point to § Open questions of the SPEC instead of an earlier task file. Both checks still accept two results. [U]

Decided in the plan phase:
- The code is moved with `git mv` and not written again, and all parts of the move are one commit. Only comments, imports and the written-out return type change. [U]

## Before first use
- Repeat the checks of `src/consent-command/SPEC.md` § Check by hand that are about typing and pasting in a terminal, as no automated test uses a real terminal.
