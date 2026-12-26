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
From `src/consent-command/SPEC.md` § Acceptance criteria, "Entry file (T078)". Section names and example numbers are those of that
SPEC. Also CC21 for E1 to E7 and Q1 to Q12. CC2 to CC30 still hold.

Tests of `main.ts` start it as a child process with pipes, from an unrelated working directory and with `--disable-sigusr1`
unless stated. No test may reach the aggregator, and the repository's own facts name it. So a test starts the repository's own
`main.ts` only for a command that sends no request (CC19, CC32). Every other test starts a **copy** with a synthetic facts file and
a server on localhost, with "the closing server" and "the silent server" of `src/import-command/SPEC.md` § Acceptance criteria,
"Entry file (T081)". Tests of `terminal.ts` use fake streams. No test needs a real terminal.

- [ ] CC19 Started without `--disable-sigusr1`, also with the flag only in `NODE_OPTIONS` or only after the program file, the
      command gives 1, an empty stdout and on stderr only `finance consent: start Node.js with --disable-sigusr1`. This also
      holds with a wrong argument, without `FINANCE_CONFIG`, and in a directory that holds no file of the app but `main.ts`.
- [ ] CC31 (amends CC1) `src/consent-command/main.ts` exists, exports nothing and is imported by no file. It imports only what
      §Imports and disk names for it. Every other file of the module still meets CC1, and `index.ts` exports no new name.
      `package.json` has the script `finance:consent` with exactly `node --disable-sigusr1 src/consent-command/main.ts`, no
      other changed script and no new dependency.
- [ ] CC32 The repository's own `main.ts`: `status` gives E3, also with `/dev/null` as standard input; when the reading end of
      stdout is closed before the first line, its exit code is still 0. `give bank-b` gives E4. A wrong argument and an unset
      `FINANCE_CONFIG` each give 1 with the message of §Messages. `revoke bank-b` with a secrets directory inside the repository
      gives 1 and only the message of `formatSecretError` for that directory, so the repository's own facts file was found and
      its six facts have the right form. No case has a `call` line.
- [ ] CC33 A copy with the closing server gives E5: exit code 2, and the server got one connection. A copy without
      `data/facts.json` gives 1 and `facts: cannot be read` for `revoke bank-b`, also when the working directory has a valid
      `data/facts.json`. A copy without the link to the packages, and one without `src/store`, give 1, an empty stdout and on
      stderr only `finance consent: unexpected error`, with no path.
- [ ] CC34 While the first request of `status --check` waits for the silent server, each of SIGINT, SIGTERM and SIGHUP, sent
      once, gives E6. The same holds when all three are sent every few milliseconds until the first `call` line is on stderr
      (E7). The process is gone within 5 s after its last line. SIGUSR1 at that moment opens no inspector, and the command goes
      on; the same check on a small test program that runs without the flag does see an inspector. A SIGTERM that comes while the
      files are loaded gives 1, `stopped by a signal` and no connection.
- [ ] CC35 In a copy whose module index file is a stand-in for `runConsentCommand`, the stand-in gets exactly the fields of
      `ConsentCommandIo`, with the values of §Entry file: `args`, `env`, `repoDir`, `factsPath`, `now`, `sleep` and `http` as
      IE11 of the import command checks them; two calls of `randomBytes(32)` give 32 bytes each, and they differ; `stopped()` is
      false before a SIGTERM and true after it. With pipes, `interactive` is false and `ask` gives null. The results 0, 1 and 2
      each become the exit code. 1 MiB of lines written just before the result arrives whole, and an open timer of 60 s and an
      open standard input do not keep the process alive for 5 s.
- [ ] CC36 In a copy whose stand-in also makes the pipes look like a terminal while it is loaded (`isTTY` true on both,
      `setRawMode` a function that takes notes), `interactive` is true, and it is false when only one of the two has `isTTY`. A
      hidden `ask` gives the line that the test writes, and its text is not in stdout or stderr. The character U+0003 in a hidden
      line gives null and makes `stopped()` true, without a signal to the process. A SIGTERM during a hidden and during a visible
      `ask` gives null, and the last call of `setRawMode` was with false.
- [ ] CC20 A hidden question with fake streams gives Q1 to Q6 and Q12: the line is returned, and only the prompt and one line
      break are written. Each row of the table in §Terminal behaves as described, also when a piece of the input ends anywhere,
      between the bytes of one character too. Lines of 16384 and 16385 characters behave as in §Terminal, also when Backspace
      follows the longer one.
- [ ] CC37 Every way in which a question can end gives the answer of §Terminal, for a hidden and a visible question: Enter; in
      each of steps 2, 4 and 6 an aborted `signal` and the end, an `error` event and a `close` event of the input; a `setRawMode`
      that throws or makes the input give an `error` event; and a `write` that throws. After each of them the last call of
      `setRawMode` was with false (unless `setRawMode` is what fails), the input is paused, the listeners of the question are
      gone, and `ask` has not rejected. A question after a stop, or after an end or error of the input that came during or
      between questions, gives null at once, writes nothing and does not call `setRawMode`.
- [ ] CC38 What is typed before the prompt is dropped (Q9), and so are the other lines of a paste, in the same piece or in
      later ones less than 100 ms apart (Q8, Q10). None of it answers the next question or is written. The prompt is not written
      before the input has been quiet for 100 ms, and `ask` does not resolve earlier than 100 ms after the last piece, unless the
      input ends or fails. Raw mode is on while anything is dropped.
- [ ] CC39 A visible question gives Q7 and Q11: the prompt is written after raw mode went off, a line in several pieces is
      joined, and control characters in it stay. A line break is written only when the question ends without Enter.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 6 steps of `docs/tasks/T078-plan.md` are built, without a deviation.
- **Done in the implement phase:** the questions in a terminal (`terminal.ts`, two constants), the entry file `main.ts` and the
  script `finance:consent` (one added line in `package.json`, lockfile unchanged). Commits: `T078: questions in a terminal,
  visible and hidden`, `T078: entry file of the consent command`, `T078: script finance:consent`, `T078: hand-off implement`.
- **Open, for the user of the app:** the check by hand (H1 to H7) under "Before first use", after T082 is merged.
- **Done in the plan phase:** the plan. Its two open questions are the SPEC-QUESTION lines below, both built as recommended.
  Commit: `T078: hand-off plan`.
- **Done in the spec phase:** the SPEC and the module's `CLAUDE.md`. Commit: `T078: hand-off spec`.
- **Done in the tests phase:** the tests of CC19, CC20 and CC31 to CC39, the examples E1 to E7 and Q1 to Q12, and the invariants.
  Commit: `T078: hand-off tests`. No stub was written: `index.ts` and `types.ts` do not change, `main.ts` exports nothing, and
  this role may not write `terminal.ts`. The tests load `terminal.ts` when they run, and fail with `not implemented` until then.
  - `src/consent-command/consent-command.exports.test.ts` (changed): CC31 (`main.ts` and `terminal.ts`: exports, imports, who
    imports them, timers). The import tests of CC1 now leave out `main.ts` only, and also refuse `import.meta` and the real clock.
  - `src/consent-command/entry.start.test.ts`: CC19, CC32, CC33, and the signal during loading of CC34; E1 to E5.
  - `src/consent-command/entry.signals.test.ts`: the rest of CC34; E6 and E7.
  - `src/consent-command/entry.stand-in.test.ts`: CC35 and CC36.
  - `src/consent-command/terminal.hidden.test.ts`: CC20; Q1 to Q6 and Q12.
  - `src/consent-command/terminal.visible.test.ts`: CC39; Q7 and Q11; the types of `terminal.ts`.
  - `src/consent-command/terminal.ends.test.ts`: CC37.
  - `src/consent-command/terminal.drops.test.ts`: CC38; Q8 to Q10.
  - `src/consent-command/terminal.properties.test.ts`: the property tests of § Invariants, "Entry file (T078)".
  - `tests/helpers/terminal.ts` (fake streams and clock) and `tests/helpers/consent-entry.ts` are new. In
    `tests/helpers/import-entry.ts` a copy can be of another module, and in `tests/helpers/push-entry.ts` standard input can be a
    pipe. Neither changes an existing test.
  - CC21 has no test of its own: the names of the tests hold the examples. No new fixture file; the facts files that the tests
    write carry `"_synthetic": true`.
- **Proof:** `Proof: 171 tests in 9 files pass with the throwaway implementation. Shown to fail: 165 on the stubs, 0 on 10
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 6.` Each fault was noticed. Six tests take
  over 1 s (at most 6.2 s, SIGUSR1), because they wait for real time limits; each has a limit of 120 s.
- **Not covered by a test:** the `package.json` half of CC31 (the exact script `finance:consent`, no other changed script, no new
  dependency). The proof cannot change `package.json`, so such a test cannot be proven. **The review checks the script by reading
  it.** B15 pins the dependencies.
- **Next step:** the review and the security pass.
- **Failing checks:** `pnpm test`, inside the AI sandbox only: 9 tests of B11 and B14 (known, they need a run outside it); the
  other 10350 pass, among them all 794 of this module. `pnpm check` was not run as one command, but each of its nine parts was.
  `pnpm test:tools` as a whole failed here: the temporary file system has almost no free inodes, because of directories left by
  tests of earlier sessions. Run in smaller pieces, all its tests pass (114, 310 and 50). The other seven parts pass.
- **Files changed in the implement phase:** `src/consent-command/limits.ts`, `src/consent-command/terminal.ts`,
  `src/consent-command/main.ts`, `package.json`, `docs/STATUS.md`, this file.

SPEC-QUESTION: Is a line break written when the input ends or fails before the prompt (step 2), or is not a terminal? § Terminal says only for a stop that step 5 is skipped. The tests accept both. Recommended: no, nothing is written, as for a stop.
SPEC-QUESTION: Does a hidden line stay the answer when the write of the line break after its Enter throws (step 5)? § Terminal settles this only for step 6. The tests accept the line and null; later questions give null. Recommended: the line stays the answer, as in step 6.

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

Decided in the spec phase, without an interview. "Tried" means on a pseudo-terminal with small programs, with Node.js 26.13.1 on Linux
on 2026-12-26; nothing was sent anywhere.
- There are 11 criteria of its own (CC19, CC20, CC31 to CC39), so the task is not split. [U]
- Ctrl+C in raw mode calls `interrupt`, a function that `main.ts` passes in. It aborts the same `AbortController` as the signal
  handlers, and `stopped()` reads that. One mechanism also covers a signal that comes while the files are loaded. [U]
- A visible question is read in the normal mode of the terminal, from the stream itself. Its text is not cleaned: a line with only a
  control character must not become an empty answer, because that takes a suggestion. [U]
- Only the first line answers. What comes before the prompt or is left after the answer is dropped, until the input has been quiet
  for 100 ms, with raw mode on. Dropping only the rest of the same piece is not enough: later pieces would be shown, and could
  answer the next question. [L] (tried: without this a half-typed line is left for the shell after a stop signal, with it nothing is)
- 100 ms is a choice: long enough for the pieces of a local paste, and hardly noticed. A constant of the module, not config. [U]
- The command does not turn on the marks around a paste and does not read them. Control characters in a hidden line are dropped one
  by one. When marks come anyway, the text is refused and asked for again. [U]
- **Corrected:** the task file said that nothing removes control characters from an account's name. The adapter does, since T070:
  categories C, Zl and Zp (`src/adapters/enable-banking/SPEC.md` § Consent, "Account details", and `details.ts`). So `terminal.ts`
  writes the prompt as it is. [V] (read from the code)
- The command ends with `process.exit` after its output is written, as the import command does and the push command does not. A
  request that timed out, or the standard input, then cannot keep it alive. [L] (`src/import-command/SPEC.md` § Entry file, step 6)
- `NODE_TLS_REJECT_UNAUTHORIZED` and `NODE_DEBUG` stay a requirement for whoever starts the command. T082 adds the check to both
  entry files, because its task file says so. It must be merged before first use of this command too. [U]
- No test uses a real terminal: that needs a package or a program outside Node.js. CC36 tests the wiring with pipes that look like a
  terminal, and § Check by hand covers the rest. [U]
- Step H7 is new, and H1 now pastes a wrong text of two lines, to see the two new rules on a real terminal. [U]
- No ADR: ADR 0017 and ADR 0020 already decide the flag and the order of the sessions. No new fact or config option. [V]
- What is left open: a paste whose pieces come more than 100 ms apart (§ Open questions of the SPEC). [U]

Decided in the tests phase, unattended:
- The line break that `terminal.ts` writes is one line feed, as in the prompts and in `out`. [U]
- "The listeners of the question are gone" means that no more listeners are left than `createAsk` had added before the first
  question. It needs some of its own, to see an end or error between questions. [U]
- A `close` event between two questions counts like an end: every later question gives null. [U] (§ Terminal, "is closed")
- The tests allow a prompt or an answer to come up to 50 ms later than the 100 ms of quiet input, never earlier. [U]
- "The input is paused" is not asked of a stream that was destroyed: Node.js then ignores `pause()`. [V] (tried on 26.13.1 on
  2026-12-26)
- A carriage return in a visible line is not tested: the terminal gives it as a line feed in normal mode. [L]

Decided in the plan phase, unattended:
- The two SPEC-QUESTION lines are built as recommended: nothing is written without a prompt, and a line that was read stays the
  answer. The tests accept both. [U]
- A visible line ends at a line feed or a carriage return. Normally the terminal gives only line feeds. [L]
- When the process stands still for over 100 ms right after a question starts, a line typed early can still answer it. Accepted,
  because nothing else runs while a question is open. [L]
- The plan was not tried as code: this role writes only plan files, and running small programs was refused. [V]

## Before first use
The check by hand of `src/consent-command/SPEC.md` § Check by hand, done by the user of the app in a terminal and a browser, with the
aggregator's test bank, a test store and a test config. It does not hold back the merge. Never by an AI session or a test.
Generic results only: `ok`, or what went wrong. Never a host, address, id, key, path or real value.

| Step | Date | Result |
|---|---|---|
| H1 first consent, with a wrong text of two lines pasted first | | |
| H2 `status --check` | | |
| H3 renewal | | |
| H4 Ctrl+C at the first linking question | | |
| H5 `revoke`, then `status` | | |
| H6 the terminal and the shell history after each step | | |
| H7 Ctrl+C at the hidden question | | |

T082 is merged before this check: it makes the command refuse two unsafe environment variables.
