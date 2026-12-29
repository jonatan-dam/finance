# Terminal: specification

Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.

## Purpose

A small module that asks one question in a terminal and reads one line, hidden or visible. The entry files of the commands use it for the function behind
their `ask`. It knows nothing about banks, loans or any other command: it gets a prompt and gives back a line, or null.

The code was built as `src/consent-command/terminal.ts` (T078). This SPEC (T148) took over its rules, limits, examples and known limits from
`src/consent-command/SPEC.md` § Terminal without a change in behaviour. T149 moves the code and the tests, and that section now points here.

## Public API (TypeScript signatures)

<a id="terminal"></a>

### Terminal

`src/terminal/index.ts` exports exactly the function `createAsk` and the type `TerminalParts`.

```ts
/** What the questions need of the process. */
export type TerminalParts = {
  /** `process.stdin`. Without `setRawMode` it is not a terminal, and every answer is null. */
  readonly input: NodeJS.ReadableStream & { readonly setRawMode?: (on: boolean) => unknown };
  /** `process.stdout`; gets the prompts and line breaks, never what is typed. */
  readonly output: Pick<NodeJS.WritableStream, "write">;
  /** Aborted at the first stop signal; ends an open question with null. */
  readonly signal: AbortSignal;
  /** Called when Ctrl+C is read as a character; the entry file aborts `signal` with it. */
  readonly interrupt: () => void;
};

/** Makes the function behind `ask`. That function never rejects and is called for one question at a time. */
export function createAsk(
  parts: TerminalParts,
): (prompt: string, options: { readonly hidden: boolean }) => Promise<string | null>;
```

The type of the returned function is the same as that of `ConsentCommandIo["ask"]`. It is written out here, so that the module imports nothing from a command.
A command whose own `ask` takes only a prompt gets it from its entry file, which adds `{ hidden: false }`.

An entry file calls `createAsk` once for its input. The function adds one listener each for `end`, `error` and `close`, which stay until the process ends: they notice an
input that ends between two questions.

#### A question

In raw mode the terminal shows nothing that is typed and gives every key as a character, Ctrl+C too. In normal mode it shows what is typed, edits the line
itself, and turns Ctrl+C into SIGINT.

A question goes through these steps. The input is paused before and after it, so it never keeps the process alive.

1. When `signal` is aborted already, or the input has ended or failed at any time before, the answer is null at once. Nothing is written, and the mode is not
   touched.
2. Raw mode goes on. Everything that was typed or pasted before the question is dropped, until the input has been quiet for 100 ms.
3. For a visible question raw mode goes off again. The prompt is written as it is, without a line break after it.
4. One line is read, by the rules below.
5. When the question has ended, a line break is written, unless the terminal has shown the Enter of a visible line itself.
6. Raw mode is on. Everything that is left is dropped, again until the input has been quiet for 100 ms. Then raw mode goes off, and `ask` resolves.

So only the first line of a paste is an answer. The rest never answers a later question, is not shown and does not reach the shell. A key that is held down
makes steps 2 and 6 longer.

#### A hidden line

It is read in raw mode, and nothing typed is written:

| Read | Effect |
|---|---|
| Enter: a carriage return or a line feed | ends the line; the text can be empty |
| Backspace: U+0008 or U+007F | removes the last code point, if there is one |
| Ctrl+C: U+0003 | calls `interrupt`; the answer is null |
| Ctrl+D: U+0004 | with nothing in the line the answer is null; else it is ignored |
| any other control character (category Cc) | is dropped, the character alone |
| anything else | is added to the line |

- The bytes are read as UTF-8. A character that is cut between two pieces is read whole, and bytes that are not valid become U+FFFD.
- Once the line has more than 16384 characters (as `length` counts), its answer is an empty text, whatever follows before Enter, except that Ctrl+C still gives null. It
  is not kept in memory, but read to its end. Exactly 16384 characters are given unchanged.
- The module does not turn on the marks that some terminals put around a paste. When they come anyway, or an arrow key is pressed, the rest of the mark stays in
  the line. The command must check the text it gets; the consent command refuses such a text and asks again.

#### A visible line

It is read in normal mode, also as UTF-8. The answer is the text before the first line break, with nothing else removed. The terminal handles Backspace, Ctrl+D and the
longest line (about 4095 bytes on Linux [L]); the module sets no limit of its own.

#### The end of a question without an answer

`signal` is aborted, or the input ends, fails or is closed. The answer is null, also when a part of a line was typed, and every later question gives null too. Raw mode
is put off in each case.

- After a stop, step 6 is still done. In step 2 a stop skips steps 3 to 5.
- Ctrl+C in step 2 or 6, or after Enter in the same piece, calls `interrupt` too. In step 2 the answer is then null. In step 6 the answer stays, and the command reads
  for itself whether a stop has come.
- After an end or an error of the input there is nothing left to drop: raw mode goes off at once. When it comes in step 6, a line that was read before stays the
  answer.
- When raw mode cannot be turned on, or `setRawMode` or `write` throws, that counts as an error of the input. So a hidden line is never read while the terminal
  shows it.

#### What the caller must do

- Ask one question at a time: wait for the answer before the next question.
- Give a prompt without control characters other than line breaks. The module writes the prompt as it is and does not check it. A text from outside, such as the name of an account,
  is cleaned before it gets into a prompt.
- Abort `signal` in `interrupt`. In raw mode Ctrl+C is a character and not a signal, so without this the command would go on.
- Treat null as a stop, never as an empty answer.

#### Imports and use

- The module imports only its own files: no other module of the app, no package and no `node:` built-in. It does not use the global `process`, `console`, `fetch`,
  `globalThis`, `import.meta` or the real clock. Streams and the signal are arguments. `src/terminal/terminal.ts` is the only file with a timer.
- Only the entry files `main.ts` of commands and tests import it, and only through `index.ts`. The entry file of the consent command is the first (T149), that of the loan command
  the second (T150). A command's own function gets `ask` injected and never imports this module.
- Nothing typed is logged, stored or written by the module.

#### Known limits

- A paste whose pieces come more than 100 ms apart, for example over a slow connection, can leave some characters for the shell. A piece that comes after the next prompt can then be
  read as its answer [U].
- When the process stands still for over 100 ms right after a question starts, a line typed early can still answer it [L].
- Only SIGKILL can leave the terminal in raw mode [L, not tried]. Node.js itself puts the terminal back when the process ends in raw mode [L, tried].
- What is typed on a visible line can stay in the scroll-back of the terminal.

Tried on a pseudo-terminal with Node.js 26.13.1 on Linux on 2026-12-26 [L] (T078): a hidden line of 9000 bytes arrives whole, in pieces of at most 4095; steps 2 and 6 drop
earlier typing and the other lines of a paste, also a line without Enter; without step 6 such a line is left for the shell after a stop signal; and Ctrl+D on an empty
visible line ends the input for good.

## Acceptance criteria

T148 writes no code; T149 meets these criteria by moving the code. Tests use fake streams and a fake clock (`tests/helpers/terminal.ts`). No test needs a real terminal: that
is `src/consent-command/SPEC.md` § Check by hand. Q1 to Q12 are the examples below, with the numbers they have in the SPEC of the consent command.

- [ ] TQ1 (with TQ2 and TQ3, takes over the part of CC31 about `terminal.ts`) `src/terminal/index.ts` exports exactly `createAsk` at run time and, with the types counted, exactly `createAsk` and `TerminalParts`. The type checker finds both equal to
      § Public API, and the function that `createAsk` returns equal to `ConsentCommandIo["ask"]`.
- [ ] TQ2 (takes over CC1 for this code) A test that reads the module's source files, tests left out, finds only imports of the module's own files, no computed import, and none of `process.`,
      `console.`, `fetch(`, `globalThis`, `getBuiltinModule`, `import.meta`, `Date.now` and `new Date()`. `src/terminal/terminal.ts` is the only one with a timer.
- [ ] TQ3 Of all files in `src`, `tests` and `scripts` outside the module, tests and `tests/` left out, exactly those of a fixed list import a file of `src/terminal`, and each imports only `index.ts`. The list is
      `src/consent-command/main.ts` and, added by T150 (`src/loan-command/SPEC.md` LE1), `src/loan-command/main.ts`. A later task whose SPEC names one more entry file adds that file, and nothing wider.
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

## Invariants

Property tests with fake streams, a fake clock, and generated texts with control characters and characters of several bytes. They are those of `src/consent-command/SPEC.md`
§ Invariants, "Entry file (T078)", for `terminal.ts`:

- The answer to a question does not depend on how the bytes are cut into pieces that follow each other directly.
- What is written is exactly the prompt, or nothing, and then at most one line break. Nothing of the input is written.
- `ask` never rejects. When it has resolved, raw mode is off and the input is paused.
- For any two questions in a row, no byte that came before the second prompt is in the second answer.
- A hidden answer holds no control character and has at most 16384 characters.

## Synthetic examples

Fake streams. `⏎` is a carriage return, `|` is the border between two pieces of the input that follow each other directly, and the prompt is `P: `. All input comes after the
prompt unless stated.

| # | Question | Input | Answer | Written |
|---|---|---|---|---|
| Q1 | hidden | `https://app.exa`\|`mple/x⏎` | `https://app.example/x` | `P: `, a line break |
| Q2 | hidden | `abé`, Backspace, Backspace, `c⏎` | `ac` | as Q1 |
| Q3 | hidden | the first byte of `é`\|its second byte, `⏎` | `é` | as Q1 |
| Q4 | hidden | `ab`, Ctrl+C | null; `interrupt` was called once | as Q1 |
| Q5 | hidden | `a`, Ctrl+D, Backspace, Ctrl+D | null; `interrupt` was not called | as Q1 |
| Q6 | hidden | 16385 times `x`, `⏎` | the empty text | as Q1 |
| Q7 | visible | `1` and a line feed | `1` | `P: ` |
| Q8 | hidden, then visible | `one⏎two`\|`⏎three`; 200 ms after the second prompt `2` and a line feed | `one`; then `2` | `P: `, a line break, `P: ` |
| Q9 | visible | `y` and a line feed before the question; `n` and a line feed after the prompt | `n` | `P: ` |
| Q10 | visible, then visible | `1`, a line feed\|`2`, a line feed; after the second prompt `s` and a line feed | `1`; then `s` | `P: `, `P: ` |
| Q11 | visible | `ab`, then the signal is aborted | null | `P: `, a line break |
| Q12 | hidden | `⏎` | the empty text | as Q1 |

## Config options

None. Two technical constants of the module, in `src/terminal/limits.ts` and not exported by `index.ts`. They are sizes of the program itself and not rates or limits from outside, so they are not
read from `data/`:

| Constant | Value | Meaning |
|---|---|---|
| `QUIET_INPUT_MS` | 100 | how long the input must be quiet before a prompt and before the end of a question, in milliseconds |
| `MAX_HIDDEN_LINE_LENGTH` | 16384 | the longest hidden line that is an answer, in characters |

## Existing rules and tests that change

T149 makes all of these changes, and no other task does. They were found by reading the code, the tests and the documents; nothing was moved or run for it (T148).

### Approved tests and helpers

"Blocks" are the calls of `it` and `it.each`. Each moved file keeps all of them, with the same inputs and the same expected values. Only what the table names may differ: a criterion id in a title or comment
(CC20 becomes TQ4, CC37 TQ5, CC38 TQ6, CC39 TQ7), the task and the paths in the comments, and the section names.

| Approved file | Blocks | Change |
|---|---|---|
| `src/consent-command/terminal.hidden.test.ts` | 15 | moves to `src/terminal/`; nothing else |
| `src/consent-command/terminal.drops.test.ts` | 9 | moves to `src/terminal/`; nothing else |
| `src/consent-command/terminal.ends.test.ts` | 13 | moves to `src/terminal/`; nothing else. The two checks that accept two results stay as they are (§ Open questions) |
| `src/consent-command/terminal.properties.test.ts` | 3 | moves to `src/terminal/`; same seed, number of runs and kinds that must occur |
| `src/consent-command/terminal.visible.test.ts` | 8 | moves to `src/terminal/`. The test of the types compiles its text as `src/terminal/terminal-types.virtual.ts`, takes `createAsk` and `TerminalParts` from `./index.js` and `ConsentCommandIo` from `../consent-command/index.js`. The expected types stay the same |
| `tests/helpers/terminal.ts` | none | imports `createAsk` from `src/terminal/index.ts`, now that it is a public API, instead of loading `terminal.ts` by its path when the tests run. The constant `TERMINAL`, the type `CreateAsk` and the import of `ConsentCommandIo` go. `installTerminal()` still gives every test a fake clock, and making a `FakeTerminal` without it still fails. The fake streams and every `expect` stay as they are |
| `src/consent-command/consent-command.exports.test.ts`, "CC31 the entry file main.ts" | 3 | in the list of allowed imports and in the title, `../terminal/index.js` takes the place of `./terminal.js`. New: `main.ts` does import it |
| the same file, "CC31 terminal.ts" | 3 | the check of exports and imports moves to `src/terminal/terminal.exports.test.ts` (TQ1, TQ2). The check of who imports it moves there too (TQ3), and still names exactly one file. The check of the timers stays, with `main.ts` as the only file; that of `src/terminal/terminal.ts` is in TQ2 |
| the same file, "CC1" | 6 | no change. The six allowed index files stay the same, so no file but `main.ts` may import `src/terminal`. The checks for imports, computed imports, `process.`, `console.`, `fetch(`, `globalThis`, `getBuiltinModule`, `import.meta` and the real clock no longer read `terminal.ts` there; TQ2 repeats each of them for `src/terminal` |

New: `src/terminal/terminal.exports.test.ts` (TQ1 to TQ3) and, in `consent-command.exports.test.ts`, the check of TQ9 that the code is not in the consent command any more. That check reads the text of the source files and does
not ask whether a file exists: `pnpm test:prove` lays files over the repository and cannot remove one. That `src/consent-command/terminal.ts` is deleted, and not left empty, is checked in the review of T149.

No other approved test names the moved file or its constants. The tests of the entry file (`entry.*.test.ts`) run a copy of all of `src`, so the copy has `src/terminal` too. When an approved test outside this table fails, T149 stops
and reports it.

### Code

`src/consent-command/terminal.ts` becomes `src/terminal/terminal.ts`, with its types in `src/terminal/types.ts`, and the two constants move from `src/consent-command/limits.ts` to `src/terminal/limits.ts`. The step "Load"
of `src/consent-command/main.ts` takes `createAsk` from `../terminal/index.js`. `package.json` does not change.

### Places in the SPEC and the CLAUDE.md of the consent command

The spec phase of T149 has made these changes in `src/consent-command/SPEC.md`:

| Place | Change |
|---|---|
| § Imports and disk, first paragraph | the list of index files gets `src/terminal`, only for the entry file `main.ts` |
| § Imports and disk, last paragraph | `main.ts` imports `src/terminal/index.ts` instead of this module's `terminal.ts`; the sentences about `terminal.ts` go; `main.ts` is the only file with a timer |
| § Entry file, "Files loaded" | this module's `index.ts`, and the index files of `src/terminal` and of the adapter |
| § Entry file, table of the fields, `ask` | `createAsk` of `src/terminal` |
| § Terminal | becomes a short pointer to this SPEC and keeps its anchor. Two things stay there, because they are about this command: the paragraph that its prompts hold no control character but line breaks, now as the reason why it meets § What the caller must do; and that a text with the rest of a paste mark is refused and asked for again |
| CC1, "Amended by T078" | `terminal.ts` is not named any more; the exception is `main.ts` only |
| § Acceptance criteria, "Entry file (T078)", introduction | Q1 to Q12 go from "Also CC21 for …", and so does the sentence about the tests of `terminal.ts` |
| CC20, CC37, CC38 and CC39 | each becomes one line that names its successor: TQ4, TQ5, TQ6 and TQ7. The ids are not used again |
| CC31 | no change in its text; what it allows `main.ts` to import follows from § Imports and disk |
| § Invariants, "Entry file (T078)" | the property tests of `terminal.ts` go, with a pointer to § Invariants here; the part about `main.ts` stays |
| § Synthetic examples, "Entry file (T078)" | the table Q1 to Q12 and the paragraph above it go, with a pointer |
| § Config options, technical constants | the 16384 characters of a hidden line and the 100 ms go |
| § Out of scope, line of T078 | says that CC20, CC37 to CC39 and Q1 to Q12 have moved here |
| § Out of scope, "Not planned here" | the lines about paste marks and other keys, and about a test with a real terminal, go: they are in § Out of scope here |
| § Open questions, "Settled in T078" and "Whether 100 ms is enough" | go: they are in § Known limits and § Open questions here. That H1 and H6 look at them stays in § Check by hand |

And these in `src/consent-command/CLAUDE.md`:

| Place | Change |
|---|---|
| § Imports, "May import" | adds `src/terminal/index.ts`, only in `main.ts` |
| § Imports, "Only `main.ts` uses …" | `src/terminal/index.ts` instead of `terminal.ts`; the sentence about its streams goes |
| § Imports, last bullet | the part about who imports `terminal.ts` goes |
| § Entry file, heading | without `terminal.ts` |
| § Entry file, the bullet about stop signals | Ctrl+C in raw mode is reported by `src/terminal` |
| § Entry file, "Nothing typed is written …" and "Only the first line of a paste …" | go, with a pointer to `src/terminal/CLAUDE.md`, which has both rules |

Outside the consent command, `src/loan-command/SPEC.md` § Out of scope already points here (T148). Its § Imports and disk and its `CLAUDE.md` are about files other than the entry file and stay right; T150
writes what its entry file may import.

## Out of scope

Later pieces, in this order:

- Follow-up task: Terminal: move the questions of the consent command to their own module (T149). TQ1 to TQ9, with the changes above.
- Follow-up task: Loan command: entry file and script (T150). It uses `createAsk` and adds its `main.ts` to the list of TQ3.
- Follow-up task: Terminal: settle the two cases that the tests leave open (§ Open questions), and make their tests accept one result only.

Not planned:

- Any change in behaviour: another kind of question, a choice from a list, a default answer, another limit, or a time limit for an answer.
- Reading the marks that some terminals put around a paste, and editing a hidden line with other keys than Backspace.
- Checking or cleaning the prompt or the answer: that is the work of the command.
- An automated test with a real terminal: it needs a package or a program outside Node.js.
- One shared file for the start check, the resolve hook and the signals of the entry files.
- Other output of the commands. They write their lines through their own `out` and `err`.

## Open questions

None of them blocks T149: the code keeps what it does now.

- Whether a line break is written when the input ends or fails in step 2, before the prompt [U: decision]. The rules above say it only for a stop. The code writes nothing [V, read from the code], and the tests
  accept both. Recommended: nothing is written, as for a stop.
- Whether a hidden line stays the answer when the `write` of the line break after its Enter throws [U: decision]. The rules above settle this only for step 6. In the code the line stays the answer [V, read from the
  code], and the tests accept the line and null. Recommended: the line stays the answer.
- Whether 100 ms is enough on the terminal that the user of the app has [U]. H1 and H6 of `src/consent-command/SPEC.md` § Check by hand look at it.
