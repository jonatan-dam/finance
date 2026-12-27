# Plan: T102 Check command: show the tax-card gap

Source: `src/check-command/SPEC.md` § Order of a command (steps 4, 8 and 9), § Output (Tax card), § Exit codes, § Failures, § Entry file
(step 4), CG1 to CG12, § Invariants and the examples K26 to K35. The code changes are in four files that exist: `types.ts`, `output.ts`,
`command.ts` and `main.ts`. No new file, dependency, config option, fact, outside host or listening port.

Approved tests, frozen: every `*.test.ts` in `src/check-command`, `src/push-command/push-command.chain.test.ts`,
`tests/helpers/check-command.ts`, `tests/helpers/check-entry.ts`, `tests/helpers/check-tax-card.ts`, `tests/helpers/check-transfers.ts`,
and the two files in `fixtures/check-command/`.

State at plan time [V] (local run, 2026-12-27): `pnpm typecheck` passes. 247 tests in `src/check-command` and 9 in
`src/push-command/push-command.chain.test.ts` fail. Outside them only 9 tests fail, in `src/actual-sync/create-client.download.test.ts`
and `src/actual-sync/create-client.offline-budget.test.ts`. Those are most likely the ones (B11 and B14) that the plan of T095 names as
failing in the AI sandbox only [L].

## Steps (at most 7)
1. The line of the tax card: `src/check-command/output.ts`. Done when
   `pnpm exec vitest run src/check-command/output.tax-card.test.ts src/check-command/output.test.ts src/check-command/output.transfers.test.ts`
   passes.
   - `TaxCardCheck` and `taxCardLine(check, showAmounts)` with the signatures of the SPEC. `TaxCardGap` comes with `import type`.
   - Pure, a `switch` over `check.kind` without a `default`, as in `transferLines`, so that a new kind fails the type check.
   - `gap`: `tax card: gap computed`; only with `showAmounts` go on with the year, the two interest amounts and the gap, each amount
     with `toDecimalString`. The end depends only on the sign of `gap`: above 0, below 0, or nothing for 0. No arithmetic on an amount,
     and no comparison of the two interest amounts.
   - `unknown`: the `kind` of the reason. Only `unknown-value`, and only with `showAmounts`, goes on with `, <source>`.
   - `error`: `tax card: error, <code>`. The type has no place for an issue or a path.
   - Update the comment at the top of the file: what a line holds without `showAmounts`.
2. The field `dataDir`: `src/check-command/types.ts` and `src/check-command/main.ts`, together. Done when `pnpm typecheck` passes, and
   `pnpm exec vitest run src/check-command/entry.stand-in.test.ts` too.
   - `types.ts`: remove the "?" and the sentence about the interface stub, so that the comment is that of the SPEC.
   - `main.ts`: compute the repository's directory once from `import.meta.dirname`, and give it as `repoDir` and, joined with `data`, as
     `dataDir`. Never the working directory. No new import, and no other change to the start checks or the outputs.
3. The tax card in the command: `src/check-command/command.ts`. Done when
   `pnpm exec vitest run src/check-command src/push-command/push-command.chain.test.ts --maxWorkers=6` is green.
   - One small function gives the `TaxCardCheck`: `loadData(io.dataDir)` once; when it is not `ok`, `error` with `data-not-loaded`;
     otherwise `taxCardGap(data.value, config.tax)` once. It never reads the error of `loadData`. It has no `try`: an exception must
     reach `runCheckCommand` and give `unexpected error`.
   - With no account: compute the tax card first, then write `no account is configured` and the line. The code is 2 for `error`, else 0.
     No secret is read and no store is opened.
   - With accounts: compute it after the store is closed, so after the `finally`, and before the first `out`. Its line comes after those
     of the transfers. The code is 2 when that of the check is 2 or the tax card is `error`.
   - Both branches make a complete `Report` and share the one loop that writes the lines.
   - `io.dataDir` is read nowhere else, and not before every refusal is ruled out.
   - Do not read `alerts.tax_card_gap_ore`. Update the comment of `runCheckCommand` to the text in the SPEC.
4. Full check: no further files. Done when every part of `pnpm check` passes, except the 9 tests of `src/actual-sync` in the sandbox.
   - Run the parts separately, as § Check commands lists, and report each result. In the sandbox `pnpm check` itself stops at
     `pnpm test`.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC or `package.json`.

## Files to touch
- `src/check-command/output.ts`: `TaxCardCheck` and `taxCardLine`.
- `src/check-command/types.ts`: `dataDir` is required.
- `src/check-command/main.ts`: gives `dataDir`.
- `src/check-command/command.ts`: loads `data/`, calls `taxCardGap`, the last line and the exit code, with and without accounts.
- `docs/tasks/T102-check-command-tax-gap.md` (Progress) and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] CG1 The field `dataDir`, the two new index files and no new export or dependency: met by steps 1 to 3, checked by
      `src/check-command/check-command.exports.test.ts`, `src/check-command/entry.stand-in.test.ts` and the `git diff` of step 4.
- [ ] CG2 The line without `showAmounts`: met by step 1, checked by `src/check-command/output.tax-card.test.ts`.
- [ ] CG3 The line with `showAmounts`: met by step 1, checked by `src/check-command/output.tax-card.test.ts`.
- [ ] CG4 Once, as the last line, and what `taxCardGap` gives: met by step 3, checked by `src/check-command/run.tax-card.test.ts`.
- [ ] CG5 No account in the config: met by step 3, checked by `src/check-command/run.tax-card.test.ts`,
      `src/check-command/run.refusals.test.ts` and `src/check-command/run.transfers.refusals.test.ts`.
- [ ] CG6 `data/` that cannot be loaded: met by steps 1 and 3, checked by `src/check-command/run.tax-card.data.test.ts`.
- [ ] CG7 The exit code: met by step 3, checked by `src/check-command/run.tax-card.test.ts`.
- [ ] CG8 No amount, year, source or direction that was not asked for: met by steps 1 and 3, checked by
      `src/check-command/run.tax-card.test.ts` and, after every command, by `tests/helpers/check-command.ts`.
- [ ] CG9 The two options are independent: met by steps 1 and 3, checked by `src/check-command/run.tax-card.test.ts`.
- [ ] CG10 Refusals come first, an exception from `io.dataDir`, unchanged files: met by step 3, checked by
      `src/check-command/run.refusals.test.ts`, `src/check-command/run.transfers.refusals.test.ts` and
      `src/check-command/run.tax-card.data.test.ts`.
- [ ] CG11 `main.ts` gives the directory `data` of its own repository: met by steps 2 and 3, checked by
      `src/check-command/entry.tax-card.test.ts`.
- [ ] CG12 The examples K1 to K35: met by steps 1 to 3, checked by `src/check-command/run.examples.test.ts`,
      `src/check-command/entry.start.test.ts`, `src/check-command/entry.tax-card.test.ts` and `pnpm fixtures:check`.
- [ ] The criteria of T090, T094 and T095 still hold: met by steps 1 to 3, checked by the other test files of `src/check-command` and by
      `src/push-command/push-command.chain.test.ts`.
- [ ] § Invariants that name the tax card: met by steps 1 to 3, checked by `src/check-command/run.tax-card.properties.test.ts`,
      `src/check-command/run.properties.test.ts` and `src/check-command/run.transfers.properties.test.ts`.

## Risks
- Privacy: the size, the direction, the year and the source can reach a log. Only `taxCardLine` builds the line, and everything after
  `gap computed` and `unknown-value` depends on `showAmounts`. CG2 and CG8 test it.
- Privacy: the issues of `loadData` hold paths of the machine [V] (read from `src/facts/load.ts`). `TaxCardCheck` cannot carry them, and
  the command does not read them. CG6 tests it with markers.
- Accuracy: too much and too little could be mixed up. A `gap` above 0 means that the card withholds too much [V] (read from
  `src/tax/types.ts`). The words follow that sign alone; CG3 and CG4 test both directions.
- Order: a line written before the tax card is computed would stay when an exception follows. Step 3 makes all lines first, also without
  an account; CG10 tests both.
- Security: the code that reads the store key and closes the store does not change. Computing the tax card after the `finally` keeps
  the store open no longer than now.
- `taxCardGap` throws `RangeError` only for amounts that `src/config` already refuses [V] (read from the task file and
  `src/tax/tax-card-gap.ts`). If it did happen, the result is `unexpected error` and 1.
- `pnpm check:fast`, and so the Stop hook, fails until step 3 is done, because almost every test of a command needs the last line. Do
  steps 1 to 3 in one session.

## Open questions
None

## Check commands
- The command that each step names, after that step; `pnpm check:fast` after step 3.
- Before `/end-session`, every part of `pnpm check`. Start these three at the same time, each as a command of its own; the limits on
  workers keep the two test runs from overloading the machine. Together the two test runs are the whole of `pnpm test`:
  - `pnpm exec vitest run src/check-command src/push-command --maxWorkers=4`
  - `pnpm exec vitest run --exclude "src/check-command/**" --exclude "src/push-command/**" --maxWorkers=4`
  - `pnpm typecheck`
- Then, also at the same time: `pnpm lint`, `pnpm format:check`, `pnpm test:tools`, `pnpm test:golden`, `pnpm fixtures:check`,
  `pnpm secrets:scan`, `pnpm public:check`.
- If a test of time or signals fails while other commands run, run its file once more alone and report both results.
