# Plan: T159 Tables command: read the config and the facts and download the tables

Source: `src/tables-command/SPEC.md` § Tables command, WT1 to WT12, § Invariants and E1 to E12, and `src/facts/SPEC.md` § Pinned tables. Approved tests,
frozen: the ten test files listed in the Progress section of the task file, and everything in `tests/helpers/`.

State at plan time [V] (local run, 2026-12-29): `pnpm test src/tables-command src/facts src/planner-web/planner-web.startup` runs 729 tests in 27 files:
184 fail, 512 pass and 33 are skipped, because of the two stubs and the missing files `output.ts` and `limits.ts`. `pnpm typecheck` and `pnpm lint` pass.

## Steps (at most 7)
1. The shared reader: new file `src/facts/pinned-tables.ts`, and `src/facts/index.ts`. Done when `pnpm test src/facts` is green, except the one test that
   finds `tax.text_tables` in `src/planner-web/run.ts` (step 2).
   - Move the logic of `pinnedSource` from `src/planner-web/run.ts`: only facts whose status is not `unknown`, the address up to the first `\s`, sizes by
     `/^[0-9]+$/` and `Number`.
   - New: the six facts are read in the order of the SPEC table, and the first bad one gives `{ kind: "no-pinned-values", id }`.
   - Find facts through `allFacts`, not `getFact`, which throws for an id that is not there. An empty text is a value, so compare with `undefined`.
   - `index.ts`: `export { pinnedTables } from "./pinned-tables.js"`; remove the stub and its type import.
2. The page uses it: `src/planner-web/run.ts`. Done when `pnpm test src/facts src/planner-web/planner-web.startup` is green.
   - Remove `pinnedSource`, `DECIMAL_DIGITS` and the imports `allFacts` and `PinnedTablesSource`. `loadTables` calls `pinnedTables(data.facts, year)` and
     gives `fail(pinned.error.kind)`, so the warning stays `no-pinned-values`. The fact id does not go into the page's message.
3. The constants and every line: new files `src/tables-command/limits.ts` and `src/tables-command/output.ts`. Done when `pnpm typecheck` passes and
   `pnpm test src/tables-command/output.test.ts` is green.
   - `limits.ts`: `FETCH_TIMEOUT_MS` 120000 and `MAX_REDIRECTS` 3, with a comment that they are technical limits, not facts.
   - `output.ts`: the prefix, `safeWriter` as in `src/backup-command/output.ts`, the fixed messages, the line for pinned values, the two lines of
     § Output, and `tablesErrorLine`. From `src/store` and `src/facts` it imports types only.
   - `tablesErrorLine`: a `switch` over `error.kind` without `default`, so that a new kind in `src/store` is a type error here. The seconds come from
     `FETCH_TIMEOUT_MS`. `<actual>` is `more` when it is not a safe integer.
4. The comparison of the directories: new file `src/tables-command/repository.ts`. Done when `pnpm typecheck` passes; the tests reach it in step 6.
   - The same small pure function as `src/backup-command/repository.ts`: split on `/` only, drop empty segments and `.`, compare from the start. No `node:path`.
5. Steps 1 to 6 of the SPEC: new file `src/tables-command/start.ts`. Done when `pnpm typecheck` passes.
   - One function takes `args`, `env`, `repoDir` and `factsPath` and gives the directory and the pinned values, or the lines of the refusal without the prefix.
   - Order: arguments; `configPathFromEnv` and `loadConfig`, with the text of `formatConfigIssues` split into lines; no `store.tables_dir`; directory in the
     repository; `loadFacts`, whose issues are dropped; `pinnedTables` with `tax.income_year`.
6. The function and the export: new file `src/tables-command/command.ts`, and `src/tables-command/index.ts`. Done when
   `pnpm test src/tables-command src/facts src/planner-web` is green, none skipped, and `pnpm check:fast` passes.
   - `runTablesCommand` is `async`. The two safe writers call `io.out` and `io.err` only when a line is written. Everything else, reading `io.args` and `io.env`
     included, runs in one `try`. The `catch` binds no exception, writes `unexpected error` and gives 1.
   - One awaited call: `fetchWithholdingTables(dir, source, { fetch: io.fetch, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS })`, with `dir` as it is
     in the config. A value gives its line on `out` and 0; an error gives `tablesErrorLine` on `err` and 2.
   - `index.ts`: a plain export and the type; remove the stub.
7. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `check` stops at the first failing part. Then run the later parts separately and report each result.
   - Confirm with `git diff` that this phase changed no test, helper, fixture, SPEC, fact or `package.json`.

## Files to touch
- `src/facts/pinned-tables.ts` (new): `pinnedTables`.
- `src/facts/index.ts`: a plain export in place of the stub.
- `src/planner-web/run.ts`: `pinnedTables` in place of its own reader.
- `src/tables-command/limits.ts` (new): the two technical constants.
- `src/tables-command/output.ts` (new): every line, `tablesErrorLine` and the safe writer.
- `src/tables-command/repository.ts` (new): the comparison of two directories as text.
- `src/tables-command/start.ts` (new): the refusals, the directory and the pinned values.
- `src/tables-command/command.ts` (new): `runTablesCommand`, the exit code and the handling of exceptions.
- `src/tables-command/index.ts`: a plain export in place of the stub.
- `docs/tasks/T159-tables-command-run.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: both `types.ts` files (done in the tests phase), every SPEC and module `CLAUDE.md`, `src/store`, `src/config`, `src/tax`, `data/`, `package.json`, and
every test file and helper.

## Acceptance criteria
WT1 to WT12 as in the task file. Test files without a directory are in `src/tables-command/`.
- [ ] WT1 Exports, types, imports, no global of the process, no new dependency: met by steps 3 to 6, checked by `tables-command.exports.test.ts`,
      `src/actual-sync/create-client.dependency.test.ts` and `pnpm typecheck`.
- [ ] WT2 `pinnedTables`, and the page uses it: met by steps 1 and 2, checked by `src/facts/facts.pinned-tables.test.ts`,
      `src/planner-web/planner-web.startup-pinned.test.ts` and, for W43, `src/planner-web/planner-web.startup-tables.test.ts` and
      `src/planner-web/planner-web.startup-store.test.ts`.
- [ ] WT3 Any argument is refused and not repeated: met by steps 5 and 6, checked by `run.refusals.test.ts`.
- [ ] WT4 No config, a config that is not valid, no directory: met by steps 5 and 6, checked by `run.refusals.test.ts`.
- [ ] WT5 The directory and the repository: met by steps 4 and 5, checked by `run.refusals.test.ts` and `run.properties.test.ts`.
- [ ] WT6 The facts, the pinned values, and the first of two causes: met by steps 1 and 5, checked by `run.refusals.test.ts`.
- [ ] WT7 A download, read and parsed again: met by step 6, checked by `run.download.test.ts`.
- [ ] WT8 A second command, and a changed file: met by step 6, checked by `run.download.test.ts`.
- [ ] WT9 The text of every error: met by step 3, checked by `output.test.ts`.
- [ ] WT10 Code 2 and an unchanged directory for each error: met by steps 3 and 6, checked by `run.errors.test.ts`.
- [ ] WT11 One call with exactly the arguments of the SPEC, never rejects, no marker in a line: met by steps 3 and 6, checked by `run.wiring.test.ts` and, after
      every command, `tests/helpers/tables-command.ts`.
- [ ] WT12 The examples, the invariants and the synthetic fixtures: met by steps 1 to 6, checked by `run.examples.test.ts`, `run.properties.test.ts`,
      `src/facts/facts.pinned-tables.test.ts` and `pnpm fixtures:check`.

## Risks
- Security: the function decides which address is asked and where a file is written. The address comes only from `pinnedTables`, the directory only from the config,
  and both go to `fetchWithholdingTables` unchanged, which checks scheme, host, size and checksums [V] (read in `src/store/args.ts` and `src/store/fetch.ts`).
- An error of `src/store` can hold a path and checksums. Only its kind, field, part, reason, sizes and status may reach a line. Only `output.ts` and
  `formatConfigIssues` build lines, so the security review has one new file to read for this.
- The page could change its behaviour in step 2. The rules are moved, not rewritten, and the approved tests of W43 stay as they are.
- `PinnedTables` and `PinnedTablesSource` are two types with the same fields, because `src/facts` may not import `src/store`. A field that is missing in the first
  is a type error at both calls [L] (structural typing).
- The import test reads the source text: a call written `fetch(` or the word `process` in code fails it [V] (read in `tables-command.exports.test.ts`). Pass
  `io.fetch` as a property only.
- `safeWriter`, the comparison of directories and the shape of a refusal are written again here, because the SPEC allows imports from only four modules
  [U: decision].
- A tables directory that is a symbolic link into the repository is not seen, as the SPEC says under its open questions [U].
- No new dependency, fact, config option or host; no rate, limit or tax value; no money.
- Only in the AI sandbox [L] (hand-offs of earlier tasks and of the tests phase, not run for this plan): some tests in `src/actual-sync` fail, and `format:check`
  reports placeholder files of the sandbox. Never stage those; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after each step, and the tests that the step names. Leave out `--` before the path.
- `pnpm check:fast` after step 6 (it cannot pass earlier).
- `pnpm check` before `/end-session`.
