---
id: T150
title: "Loan command: entry file and script"
module: loan-command
type: feature
risk: security
spec: src/loan-command/SPEC.md#entry-file
allow_deps: false
depends_on: [T145, T146, T149]
paths: []
created: 2026-12-29
source: roadmap G8
---
## Goal
The user of the app can enter, withdraw and show the balances of the loans with `pnpm finance:loans`. The spec phase first writes § Entry file in `src/loan-command/SPEC.md`: the steps of `main.ts`, what it may
import and use, and the check by hand. It follows § Entry file of `src/check-command/SPEC.md` and, for the questions and the stop signals, that of `src/consent-command/SPEC.md`. `main.ts` only gives
`runLoanCommand` (T146) the parts of the real process, with the questions of `src/terminal` (T149), and `package.json` gets the script. This is a follow-up task in § Out of scope there.

In scope:
- The start checks of the other commands: `--disable-sigusr1` (ADR 0017) and the environment variables that make Node.js write lines of its own.
- Every field of `LoanCommandIo` from the real process. `ask` shows what is typed. Amounts are shown only when stdout is certainly a terminal, and questions are asked only when stdin and stdout both are.
- Stop signals: one during a question ends it and stores nothing, and one after the `yes` leaves the entry stored completely or not at all, as § Stop signal says. The section also says what a signal does
  during `show` and while the files are loaded.
- The exit code, output that arrives whole, and a closed output that never ends the process halfway.
- Which approved tests of LC1 leave out `main.ts`, and nothing more than that.
- At most 12 acceptance criteria, with examples. Tests run the program with synthetic data in temporary directories.

Not in this task:
- Any change to what `runLoanCommand` does, asks, prints or stores (LC1 to LC12).
- `docs/runbooks/monthly-loan-balances.md`. It must be brought in line with the command, but no phase of this task may write it. The spec phase gives it a `Follow-up task:` line of its own, a chore, in
  § Out of scope.
- Showing the payments on a loan, and the year-end check. Each has a spec task of its own later.
- A service or a timer that starts the command, a reminder, a page, and any new dependency or config field.

## Acceptance criteria (copied from the approved SPEC section)
From `src/loan-command/SPEC.md` § Acceptance criteria, "Entry file (T150)". "A copy", "a stand-in" and "the terminal copy" are explained there. K1 to K16 and N1 to N10 are the examples of that SPEC. LC2 to LC12 still hold.

- [ ] LE1 (amends LC1) `src/loan-command/main.ts` exists, exports nothing and is imported by no file. It imports only what § Imports and disk names for it, has no computed import, no timer and no `fetch`. `index.ts` exports no new name. The test-writer changes these approved
      tests and nothing else in them: in `src/loan-command/loan-command.exports.test.ts` the test of every import ("every import is a file of the module or one of the six index files …") and the test of the global `process`, `fetch`, timers, console and clock ("no file uses the global
      process …") leave out `main.ts`; in `src/terminal/terminal.exports.test.ts` the list of TQ3 gets `src/loan-command/main.ts`. `package.json` has the script `finance:loans` with exactly `node --disable-sigusr1 src/loan-command/main.ts`, no other changed script and no new
      dependency; that part is checked in the review.
- [ ] LE2 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the command gives N1. This also holds with a wrong argument, without `FINANCE_CONFIG`, with `NODE_DEBUG=http` (N3), and in a directory that holds no
      file of the app but `main.ts`.
- [ ] LE3 With the flag and with `NODE_DEBUG` set to `http`, `tls`, `undici` or an empty text, the command gives N2. This also holds with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`. With
      `NODE_TLS_REJECT_UNAUTHORIZED` set to `0`, `show` with the setup of K4 gives its result.
- [ ] LE4 The repository's own `main.ts` gives the stdout, stderr and exit code of K4 (`show`) and K15. Each of these gives 1, an empty stdout and its message of § Messages: no arguments, an unset `FINANCE_CONFIG`, and a secrets directory inside the repository. A copy gives K1 with
      code 0, and K14 without its option with code 2. A copy without `data/facts.json` gives 1 and `facts: cannot be read`, also when the working directory has a valid `data/facts.json`. A copy without the link to the packages, one without `src/loans` and one without `src/terminal` give 1, an empty stdout and on
      stderr only `finance loans: unexpected error`, with no path.
- [ ] LE5 With pipes, the repository's own `main.ts` gives N4 and N5, and `withdraw loan-c` gives `withdraw needs a terminal` in the same way. N5 also holds with stdout as a regular file, which stays empty, and as `/dev/null`. When the store path names no file, none has been made. In stand-ins that
      set `isTTY` while they are loaded, `stdoutIsTerminal` is true only when that of stdout is exactly `true`, and `interactive` only when those of stdin and stdout both are. `false`, `1`, `"true"` and an unset value are tried on each of the two, with `true` on the other.
- [ ] LE6 The terminal copy gives K2 with `show --show-amounts`. It gives N6, N7 (K7) and N8 (K8): exactly the stated stdout, so nothing typed is repeated but in the summary; the store holds exactly one entry more, the stated document; and the last call of `setRawMode`
      was with false. An amount pasted with a second line after it in one piece gives the result of the first line alone.
- [ ] LE7 In the terminal copy with the setup of K5, each of SIGINT, SIGTERM and SIGHUP, sent while each of the three prompts of `enter` waits, gives exit code 2, `loan-c: nothing was stored` as the only line on stderr, and a stdout that ends with that prompt and one line break
      (N9). The same holds for the end of the input at each prompt, when a part of a line was typed before the signal, and when all three signals are sent directly after each other. The character U+0003 in the same piece as an answer, after its line feed, gives code 2 and
      `loan-c: nothing was stored`, also after `yes`, and no further prompt. Each time the stored entries are unchanged, the last call of `setRawMode` was with false, and the process is gone within 5 s although the test keeps its standard input open (but for the case in which it ends).
- [ ] LE8 In the terminal copy with the setup of K5, SIGTERM is sent at 10 or more moments, spread from the writing of the `yes` to the usual end of the command. Each time exactly one of two things holds: stdout ends with `loan-c: stored`, stderr is empty and the store holds the document of K5
      as its one new entry; or stderr is `loan-c: nothing was stored` and the stored entries are unchanged. The code is 0 or 2 accordingly, unless the signal came after that line and ended the process. With SIGKILL at the same moments the store holds the earlier entries
      unchanged and the document of K5 or no new entry, with the document whenever stdout has `loan-c: stored`, and a next `show` gives code 0.
- [ ] LE9 The repository's own `main.ts` gets SIGTERM at 10 or more moments, spread over a whole `show` with the setup of K4. Each time the result is that of K4, or the signal ended the process, stderr is empty and stdout is empty or that of K4. The stored entries are unchanged,
      and the next `show` gives K4. In the terminal copy a SIGTERM that comes while the files are loaded gives N10 for `enter loan-c`, and for `show` with the setup of K4 the result of K4.
- [ ] LE10 While a stand-in waits, SIGUSR1 opens no inspector: stderr has no `Debugger listening`, the process listens on no port, and it goes on and ends by itself with the result of the stand-in. The same check on a small test program that runs without the flag does see an inspector, so
      the test can fail. Both use a free inspector port.
- [ ] LE11 When the reading ends of stdout and stderr are closed before the first line, K4 with `show` still gives 0, K14 without its option gives 2 in a copy, and no arguments gives 1. In the terminal copy with the setup of K5, when both are closed after the prompt of the confirmation and `yes` is
      written then, the code is 0 and the store holds the document of K5 as its one new entry.
- [ ] LE12 A stand-in gets exactly the fields of `LoanCommandIo`: `args` are the arguments given, `env` has a variable set by the test, `repoDir` is the directory of the copy, `factsPath` is `data/facts.json` in it, `now()` is the time between the start and the end of the process and later at a later
      call, and `stopped()` is false before a SIGTERM and true after it. With pipes, `ask` gives null and writes no prompt. The results 0, 1 and 2 each become the exit code. When it writes 1 MiB of lines to `out` and to `err` just before its result, every line arrives, also with a slow
      reader, and an open timer of 60 s and an open standard input do not keep the process alive for 5 s. Every fixture carries `"_synthetic": true` where it has a place for it.

## Progress / hand-off (written by /end-session)
- **Phase and state:** merge gate: status written as merged
- **Done:** all 4 steps of the plan, without deviations: `src/loan-command/main.ts` and the script `finance:loans` (commit "T150: add the entry file of the loan command and its script"). The two modules pass (517 tests), and `entry.signals.test.ts` passed three times more on its own.
- **Tests (approved, frozen):** LE1 to LE12. No stub was needed: `index.ts` and `types.ts` do not change, and there is no stub of `main.ts`, so its tests fail with "not implemented" until it exists.
  - `src/loan-command/entry.imports.test.ts`: LE1 (`main.ts` exists, exports nothing, its imports, no timer, no `fetch`, imported by no file).
  - `src/loan-command/entry.start.test.ts`: LE2, LE3, LE4, LE5 with pipes, a regular file and `/dev/null`, and LE11 with both outputs closed before the first line (N1 to N5, K1, K4, K14, K15).
  - `src/loan-command/entry.stand-in.test.ts`: LE5 (the values of `isTTY`), LE10 and LE12. The test of `stopped()` also sends each stop signal once more: later signals have no effect (§ Entry file, "Stop signals").
  - `src/loan-command/entry.questions.test.ts`: LE6, LE7 and LE11 with both outputs closed after the last prompt (K2, N6 to N9).
  - `src/loan-command/entry.signals.test.ts`: LE8 and LE9 (N10), each with 12 moments.
  - `src/loan-command/loan-command.exports.test.ts` (approved, LC1): only the two tests that LE1 names leave out `main.ts`. Titles and rules are unchanged.
  - `src/terminal/terminal.exports.test.ts` (approved, TQ3): the list gets `src/loan-command/main.ts`.
  - Helpers: `tests/helpers/loan-entry.ts` is new. `loan-command.ts` exports one function more, and `runWithStdoutTo` of `check-entry.ts` takes the entry file as an optional argument.
- **Proof:** 131 tests in 7 files pass with the throwaway implementation. Shown to fail: 117 on the stubs, 4 on 4 deliberate faults, 0 by the type check only. Not checked (names that existed before): 10. Slow (over 1 s): six tests, each with a time limit of its own; the longest takes 12 s.
  An earlier run with 20 faults noticed every one of them; the list was then cut to 4 to keep the proof short.
- **Not tested here:** the script `finance:loans` and the dependencies in `package.json` (LE1: checked in the review), and that fixtures carry `"_synthetic": true` (LE12: the config and the facts come from helpers that set it; there is no new fixture file).
- **Next step:** the review and the security pass. After the merge, the check by hand (under "Before first use") and the chore for the runbook.
- **Failing checks:** `pnpm test`: 9 of 15811 tests fail, all in B11 and B14 of `src/actual-sync`, which `docs/STATUS.md` lists as failing in the AI sandbox only; this task changes nothing there. So `pnpm check` cannot pass as one command in the sandbox. Its parts were run
  separately, and all others pass: `typecheck`, `lint`, `format:check` (it names one placeholder file of the sandbox, exit code 0), `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`.
- **Files changed:** `src/loan-command/main.ts`, `package.json`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The script is named `finance:loans`, as `src/loan-command/SPEC.md` § Out of scope says [U].
- LC1 (approved in T144) is loosened by LE1, for `src/loan-command/main.ts` only. Two of its tests leave that file out: the test of every import, and the test of the global `process`, `fetch`, timers, console and clock.
  Reason: `main.ts` gives `runLoanCommand` the parts of the real process, so it must use `process`, `import.meta`, the present time, `node:module`, `node:path` and the index file of `src/terminal`, all of which LC1 refuses. LC1 was written before an entry file
  existed, and `src/loan-command/CLAUDE.md` left it to this task to say what that file may use. What stays: every other file of the module keeps all of LC1, the other tests of LC1 still read `main.ts`, and LE1 checks its exact imports and that it has no computed import, no timer and no `fetch`. CC31, CE1 and BE1
  did the same for the entry files of the consent, check and backup commands [U].
- TQ3 (approved in T148) is loosened by LE1: its fixed list of files that may import `src/terminal` gets one more, `src/loan-command/main.ts`. Reason: `enter` and `withdraw` ask questions in a terminal, and `src/terminal` was made a module of its own so that both entry files use
  the same code. The other way is a second copy of the code that handles pasted text and stop signals. TQ3 itself says that a later task whose SPEC names one more entry file adds that file, and nothing wider. What stays: the list is still exact, and each file on it
  imports only `index.ts` [U].
- The runbook is a task of its own, because only a chore that names the file may change it [U].
- The stop signals have handlers from before the files are loaded until the end, as in the consent command. So `show` goes on after a signal and ends by itself. Otherwise `main.ts` would have to read the arguments [U].
- Later stop signals have no effect, because one Ctrl+C may arrive twice through `pnpm` [U].
- Of the variables that make Node.js write lines of its own, only `NODE_DEBUG` is refused, as in the check and backup commands. `NODE_DEBUG_NATIVE` is a requirement for whoever starts the command, as there [U].
  `NODE_TLS_REJECT_UNAUTHORIZED` is not checked, because the command makes no connection [U].
- `isTTY` must be exactly `true` for questions too; the consent command takes any true value there. This is the stricter of the two ways [U].
- The end is that of the consent command: `process.exit` after both outputs are written, because standard input can be open [U].
- The examples with questions run in a copy with a fixed clock, so that they reuse K5, K7 and K8, whose amounts were computed before. The real clock is tested by LE12 [U].
- 12 criteria, not split: the entry file is one small file that cannot be merged in parts [U].
- LE7, U+0003 after the line feed of an answer: the tests expect no line break after the prompt, by step 5 of `src/terminal/SPEC.md` § A question, because the terminal has shown that Enter itself [U].
- LE8 and LE9: a signal that finds the process gone is not counted as one of the 12 moments, and that moment is tried again. LE8 sends one signal more, as soon as `loan-c: stored` is there, so that both outcomes always occur [U].

## Before first use
The check by hand H1 to H7 of `src/loan-command/SPEC.md` § Check by hand, by the user of the app, in a real terminal and with an invented config and store. Results: `ok` or a generic description, never an amount, a day, a loan id or a path.

| # | Result | Date |
|---|---|---|
| H1 | ok | 2026-12-31 |
| H2 | ok | 2026-12-31 |
| H3 | ok | 2026-12-31 |
| H4 | ok | 2026-12-31 |
| H5 | ok | 2026-12-31 |
| H6 | ok | 2026-12-31 |
| H7 | ok | 2026-12-31 |
