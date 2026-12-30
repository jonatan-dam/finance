# src/loan-command

Purpose: Composition root for the balances of the loans: config, facts, the two store secrets and the store; shows the newest balance of each loan next to its
forecast, and enters or withdraws a balance after questions in the terminal. T144 is the spec, T146 built the function, and T150 specifies and builds the entry file behind `pnpm finance:loans`.
Read SPEC.md first. Public API: `src/loan-command/index.ts` (nothing else is imported from outside).

## Invariants
- `runLoanCommand` never rejects. Exit codes: 0 shown or stored; 1 refused at the start, or an exception before anything was stored; 2 a loan with `error`, or an
  entry that was not stored. A large difference, `no forecast` and `no balance` never change the code.
- What an entry holds, which one counts and how it is compared belongs to `src/loans`: never repeat or adjust it here. This module computes no amount.
- Nothing is stored without the exact answer `yes` after the summary. One command adds at most one entry; it never changes or deletes one.
- A day or an amount is never taken from an argument, a file or a pipe: only from a question in a terminal.
- An amount that can be read in two ways is refused, never guessed (SPEC § Questions, Amount). A point or comma never separates groups.
- A balance that cannot be compared is named as such, with its reason; never as within tolerance.
- Stored entries that are not valid or cannot be read are an error for that loan: never skipped, and nothing is added to them.
- Without `--show-amounts`, `show` prints loan ids, fixed words, kinds, reasons and codes only: never an amount, a day, a rate or a fact id. The option is refused when stdout is
  not a terminal, before the config is read.
- A line on stderr never holds a stored or typed amount or day, nor any other answer. A refusal never repeats an argument.
- Never a nickname, lender, secret or path in the output (only the lines of `formatConfigIssues` name the config file).
- Today is the calendar day in `sync.timezone`, read once per command from the injected `now`.
- It contacts no bank and no Actual server and opens no port.
- Money is integer øre; never a float for money. Amounts are printed with core's `toDecimalString`.
- No rate, limit or tax literal in code; read it from data/ by fact id. Show a fact's label as it is stored.
- No real data. Synthetic fixtures only, each with "_synthetic": true.

## The command `payments` (SPEC § Payments, specified by T152, built by T164)
- It only reads, and computes no amount: finding, dividing, missing days and totals belong to `src/loans`.
- Of each account the imported day is read before the records, so that an import at the same time never makes a payment look missing.
- A loan whose account was not imported or cannot be read is `payments unknown`: never shown with a number, nor as a loan without payments. Without days that the records cover, `missing` is `unknown`, never 0.
- An estimate is always called one, and a payment without one has its reason. An unclear record is never given to a loan.
- Unclear records and missing payment days never change the exit code; only a line with `error` gives 2.
- Never shown: a record id, a description, an account number or account id, a payment reference, another party's name, a value of a detection rule. Without `--show-amounts` also no amount, day or year.

## The command `year-end` (SPEC § Year-end check, specified by T166; no code yet)
- It only reads, asks for two figures, and stores nothing: not the figures and not the result. It computes no amount: the comparison is `checkLoanYear` of `src/loans`.
- The arguments are the year and the loans that one pair of figures is for. The command never guesses or completes that group. A figure is never an argument.
- An empty answer means that the figure is not there: null, never 0. An amount that is unknown is `unknown`, never 0, and has no difference.
- Of what is typed, the result shows only the year, the loan ids and the two usable figures, in the form of the app and on stdout. A stop signal counts until `stopped()` was read after the last answer: `nothing was compared`, code 2.
- A year that is not over in `sync.timezone`, and a loan in the group whose stored balances cannot be read, are refused before a question is asked. Everything is read before the first question.
- Always shown: that the amounts are of whole loans, that the interest is estimated, every gap, the day of each balance, the later records, the fees, and the rates with their labels. A difference is app minus tax return, and is never called large or fine.
- The search for payments has all configured loans whose account was read, also those outside the group. Only a line with `error`, or an end without a comparison, gives 2.

## Imports
- For `year-end` (SPEC § Year-end check) also `checkLoanYear` of `src/loans/index.ts`; the approved import test follows in the tests phase of its code task.
- May import: `src/core/index.ts`, `src/config/index.ts`, `src/facts/index.ts` (only `loadFacts` and types), `src/secret-refs/index.ts` (only in `start.ts`),
  `src/store/index.ts` (only `openStore` and types), `src/loans/index.ts` (only `createLoanBalance`, `readLoanBalances`, `compareLoanBalances` and types).
- For `payments` (SPEC § Payments, T164) also `src/ingest/index.ts` (only `storedRecords`, `storedImportedTo` and types), and of `src/loans/index.ts` also `findLoanPayments`, `divideLoanPayments`,
  `missingLoanPayments` and `totalLoanPayments`. The approved import test follows in the tests phase of T164.
- No package, no `node:` built-in, no global `process`, no timer, no `fetch`, no real clock. Only the entry file `main.ts` may import `src/terminal/index.ts`, `node:module` and `node:path`, and use the global
  `process`, `import.meta` and the real clock; of the app it imports only that file and this module's index file. It has no timer and no `fetch` either.
- Nothing imports this module but its tests and its entry file. Nothing imports `main.ts`.

## Entry file `main.ts` (SPEC § Entry file, T150)
- It refuses to start without `--disable-sigusr1` in `process.execArgv`, before anything else (ADR 0017), and right after that when `NODE_DEBUG` is set, whatever the value.
- Only `isTTY` exactly `true` counts as a terminal: of stdout for amounts, of stdin and stdout both for questions.
- The first stop signal, or Ctrl+C as a character, ends the open question for good. The handlers stay until the end and later signals have no effect. `show` goes on after a signal. A stop after the `yes` leaves the entry
  stored completely or not at all.
- It ends with `process.exit`, but only after both outputs have taken every line or have failed. A closed output never ends the process halfway.
- It holds no logic of loans, balances or arguments. The rules for what is typed at a question are in `src/terminal/CLAUDE.md`.
- The check by hand (SPEC § Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/loan-command`
