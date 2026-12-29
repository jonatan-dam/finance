# src/terminal

Purpose: asks one question in a terminal and reads one line, hidden or visible. The entry files of the commands use it for the function behind their `ask`.
The SPEC is from T148. T149 moves the code here from `src/consent-command/terminal.ts`, without a change in behaviour.
Read SPEC.md first. Public API: `src/terminal/index.ts` (nothing else is imported from outside).

## Invariants
- Nothing typed is written, logged or stored by the module. The output gets the prompt and line breaks only.
- A hidden line is never read unless raw mode is on, and raw mode is off after every question, however it ends.
- Only the first line of a paste answers. What came before the prompt or is left after the answer is dropped, so it never answers another question or reaches the shell.
- `ask` never rejects. Null means a stop or the end of the input, never an empty answer. After that every question gives null.
- Ctrl+C in raw mode is a character, not a signal: the module calls `interrupt`, and the entry file aborts the signal with it.
- The input is paused before and after a question, so it never keeps the process alive.
- The prompt is written as it is. The caller gives one without control characters but line breaks.
- The module knows no command: no text, limit or rule that belongs to one of them.
- A change in behaviour changes every command that asks questions. It needs a task of its own.
- No real data. Tests use invented texts, fake streams and a fake clock; never a real terminal.

## Imports
- May import: nothing but its own files. No other module, no package, no `node:` built-in.
- No global `process`, `console`, `fetch`, `globalThis`, `import.meta` or real clock. Streams and the signal are arguments. Only `terminal.ts` has a timer.
- Only the entry files `main.ts` of commands and tests may import this module, through `index.ts`. The test of TQ3 has the exact list; a new entry file is added by the task whose SPEC names it.

The check by hand in a real terminal is done by the user of the app, never by an AI session (`src/consent-command/SPEC.md` § Check by hand).

Test only this module: `pnpm test -- src/terminal`
