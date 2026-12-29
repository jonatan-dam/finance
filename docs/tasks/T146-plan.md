# Plan: T146 Loan command: enter, withdraw and show loan balances

Source: `src/loan-command/SPEC.md` § Loan command, § Acceptance criteria (LC1 to LC12), § Invariants, § Synthetic examples (K1 to K16).
Approved tests, frozen: the ten test files in `src/loan-command/`, `tests/helpers/loan-command.ts`, and SR1 in
`src/secret-refs/secret-refs.boundaries.test.ts`.

State at plan time [V] (local run, 2026-12-29): 204 tests fail. 194 are in `src/loan-command`, 1 is SR1, and 9 are in `src/actual-sync`,
which fail in the AI sandbox only (`docs/STATUS.md`). `amount.test.ts` and `day.test.ts` fail while they load, so their 79 tests count as skipped.

The module follows the form of `src/consent-command` (`command.ts`, `arguments.ts`, `start-steps.ts`, `output.ts`), but imports nothing from it.

## Steps (at most 7)
1. The two pure functions and the constants: `amount.ts`, `day.ts`, `limits.ts`. Done when `amount.test.ts` and `day.test.ts` are green.
   - `limits.ts`: 3 answers per question, 64 characters for an amount, a store key of 32 bytes, a busy timeout of 1 000 ms and `maxScenarioBytes`
     262 144, the last two as in `src/consent-command/limits.ts`. All are technical constants, not facts.
   - `parseKroner`: `trim()`, then the length, then one anchored pattern: digits without separators, or groups of three with one of the four
     spaces between them, and optionally a comma or point with exactly two digits. Write the spaces as `\u` escapes and the digits as `[0-9]`. Only then remove the
     spaces, turn the comma into a point and call `parseMoney`; any error gives null. No `Number` and no arithmetic.
   - `dayIn`: `Intl.DateTimeFormat` with `calendar: "gregory"` and `numberingSystem: "latn"`, and `formatToParts`, as in `src/alerts/days.ts`. Refuse
     a UTC year below 1969 or NaN before formatting, because the formatted year has no era; then a local year outside 1970 to 9999. Every
     `RangeError` has a fixed text and no `cause`. Pad the month and the day to two digits.
2. The start of a command and its frame: `arguments.ts`, `output.ts`, `start.ts`, `command.ts`, `index.ts`. Done when LC2, the refusals of LC3, the
   failures of steps 3 to 7 in LC4 for `enter` and `withdraw`, and SR1 are green.
   - `arguments.ts`: a union of `usage`, `show` (with `amounts`), `enter` and `withdraw` (with `loanId`). Compare the number of arguments exactly.
   - `output.ts`: the fixed lines of § Messages, the four prompts, the prefix `finance loans: ` and a writer that ignores an exception. No
     function for a line on `err` takes an amount, a day or an answer.
   - `start.ts`: steps 3 to 7 in the order of the SPEC, each as `MoneyResult<T, readonly string[]>`. It is the only file that imports
     `src/secret-refs`. The key lives in one function: `await openStore(...)` inside `try`, `key.fill(0)` in `finally`. `withdraw` never calls
     `loadFacts`. `show` without a loan ends before the facts.
   - `command.ts`: arguments, terminal, start, the work, and `closeQuietly` in a `finally`. One `catch` around everything writes `unexpected error`
     without reading the exception, and gives 2 when a field `adding` of the run is true, else 1.
   - `index.ts` becomes `export { runLoanCommand } from "./command.js"` and the type. `types.ts` stays as it is.
3. Reading and comparing: `balances.ts`, `lines.ts`, `show.ts`. Done when `show.test.ts`, the invariants of `show` and the `show` tests of
   `store-use.test.ts` are green.
   - `balances.ts`: `list` with an exception counted as `storage`, then `readLoanBalances`. It returns the documents and the balances, or `storage` or
     `stored-invalid`.
   - The comparison takes the balances and the index of one of them, calls `compareLoanBalances` with at most two and uses the last element.
     Only this call has a `catch`, for `RangeError`; any other exception goes on to `command.ts`.
   - `lines.ts` returns for each loan `plain`, `added` and `rates` apart. `show` writes `plain`; with amounts it writes `plain + added` and then
     `rates`. So a line without the option cannot hold an amount, a day or a fact id. Reasons come from `kind`, and `reason` or `field`; the rate from
     `factId`, or `prefix` when there is none.
   - `show.ts` makes all lines before it writes the first, and gives 2 when a loan has an error. It calls neither `now`, `stopped` nor `ask`.
4. The questions: `questions.ts`. Done when types and lint pass; step 5 brings its tests to green.
   - One function asks once: when `stopped()` is true it gives null without calling `ask`; then `ask`; then `stopped()` again; then `trim()`.
   - One function asks at most 3 times with a check that gives a value or a message. It writes the message after each unusable answer, also the third.
   - Neither function catches an exception.
5. Entering and withdrawing: `change.ts`, and its two cases in `command.ts`. Done when `pnpm exec vitest run src/loan-command src/secret-refs` is green.
   - Step 8 of the start first: the stored balances, and for `withdraw` at least one that counts. Then `now()` once and `dayIn`, and then the first question.
   - The day is checked with `createLoanBalance(loan, day, null, today)`, whose error gives the message. For `withdraw`, the check that a balance counts for
     the day comes after that.
   - The summary of `enter` compares within `readLoanBalances([...documents, document])`. The replaced amount and the newer day come from the balances
     as they were read at the start. An error of `createLoanBalance` or `readLoanBalances` here is thrown with a fixed text.
   - The summary is written with `io.out` directly, so that an exception ends the command with 1. `<loan>: stored` uses the safe writer.
   - After `yes`: set `adding`, call `add` once, and write the result. Nothing is between the last `stopped()` and `add` that can wait or throw.
6. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first part that fails. When B11 and B14 stop it, run the later parts by themselves (`test:tools`, `test:golden`,
     `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - `git diff --stat 4f7df41` shows no change to a test, a helper, a SPEC, `package.json` or another module.

## Files to touch
- `src/loan-command/index.ts`: the re-export instead of the stub.
- `src/loan-command/amount.ts`, `day.ts`, `limits.ts`: new; the pure functions and the constants.
- `src/loan-command/arguments.ts`, `output.ts`, `start.ts`, `command.ts`: new; the start, the messages and the frame.
- `src/loan-command/balances.ts`, `lines.ts`, `show.ts`: new; reading, comparing and showing.
- `src/loan-command/questions.ts`, `change.ts`: new; the questions, `enter` and `withdraw`.
- `docs/tasks/T146-loan-command-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/loan-command/types.ts`, every SPEC, module `CLAUDE.md`, test and helper, `package.json`, and all other modules.

## Acceptance criteria
- [ ] LC1 Exports, imports, no global `process`, `fetch` or timer, `start.ts` in SR1: met by steps 2 to 5, checked by
      `loan-command.exports.test.ts` and `src/secret-refs/secret-refs.boundaries.test.ts`. No new dependency: checked by step 6 (`git diff`) and B15 of `src/actual-sync`.
- [ ] LC2 Wrong arguments give 1 and the usage line: met by step 2, checked by `start.refusals.test.ts`.
- [ ] LC3 The terminal is checked before anything is read; plain `show` needs none: met by steps 2, 3 and 5, checked by `start.refusals.test.ts`.
- [ ] LC4 Failures of steps 3 to 8, in their order, with the store closed: met by steps 2, 3 and 5, checked by `start.refusals.test.ts` and `store-use.test.ts`.
- [ ] LC5 `show` with K1, K3 and K4 and each `no forecast`: met by step 3, checked by `show.test.ts`.
- [ ] LC6 `show --show-amounts` with K2 to K4 and the rate lines: met by step 3, checked by `show.test.ts`.
- [ ] LC7 K14, K15 and loans that are not in the config: met by steps 2 and 3, checked by `show.test.ts`.
- [ ] LC8 Amounts, K16: met by steps 1, 4 and 5, checked by `amount.test.ts` and `enter.test.ts`.
- [ ] LC9 Days, K9 and `dayIn`: met by steps 1, 4 and 5, checked by `day.test.ts`, `enter.test.ts` and `withdraw.test.ts`.
- [ ] LC10 `enter` with K5, K7, K9 and K13, and the write lock: met by step 5, checked by `enter.test.ts`.
- [ ] LC11 `withdraw` with K8: met by step 5, checked by `withdraw.test.ts`.
- [ ] LC12 Ending without storing, exceptions and every invariant: met by steps 1 to 5, checked by `ending.test.ts`, `store-use.test.ts`,
      `loan-command.properties.test.ts`, `amount.test.ts` and `day.test.ts`.

## Risks
- Security, amounts or days in a file: a line of plain `show` or on `err` with one of them would go into a log. Mitigation: `plain` and `added` are apart
  from the start (step 3), and no function for an `err` line takes such a value (step 2).
- Security, the store key: a return or an exception between reading the key and `openStore` must not leave it in memory. Mitigation: one function with
  `finally`, and nothing between reading the key and the `try`.
- Storing without consent, or a wrong exit code: `adding` set too early gives 2 for an entry that was never tried, and too late gives 1 for one
  that may be stored. Mitigation: set it directly before the call of `add`; `ending.test.ts` and `store-use.test.ts` check both sides.
- A `catch` for `RangeError` that is too wide would hide one from `dayIn` or from another fault as `out-of-range`. Mitigation: it is only around `compareLoanBalances`.
- The import test searches the source for words, also in names and strings: `process`, `fetch`, `console` and `new Date` fail it. Mitigation: use other words
  in names and messages. Comments are not searched.
- `pnpm check:fast`, and so the Stop hook, stays red until step 5, because the tests of all steps share one helper. That is expected; judge a step by the
  tests it names.
- The test of the write lock waits for the busy timeout of 1 000 ms. A longer timeout would make it slower, not wrong. [L]
- The SPEC does not say whether a question may be shown when `stopped()` is already true. Decided: `ask` is not called, as the test phase recommended; the
  tests accept both. [U]

## Open questions
None

## Check commands
- After each step: `pnpm typecheck` and `pnpm exec vitest run` with the test files that the step names; `pnpm check:fast` from step 5.
- `pnpm check` before `/end-session`.
