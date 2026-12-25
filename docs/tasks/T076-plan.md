# Plan: T076 Store: named pipe as baseline, too large busy timeout, commit entries that are not objects

Source: `src/store/SPEC.md` § Scenarios, "Arguments" rule 1 and "Baseline" steps 1 and 2; § Import data, "Arguments". The approved
tests are frozen: every `*.test.ts` in `src/store/` and `tests/helpers/`.

State at plan time [V] (local run, 2026-12-25): 4 of 852 tests in `src/store` fail: S4 with `busyTimeoutMs` 2147483648 and with
2^53 − 1, Scenarios example 15, and S33 with a named pipe without a writer. The tests of gap 3 pass on the code as it is.

## Steps (at most 7)
1. Refuse a busy timeout that SQLite ignores: `src/store/args.ts`, `src/store/open.ts`. Done when
   `scenarios.arguments.test.ts` and `scenarios.repository.test.ts` pass.
   - `args.ts`: a named constant `MAX_BUSY_TIMEOUT_MS = 2_147_483_647`, with a comment that it is the largest value SQLite takes, that
     SQLite ignores a larger one without an error, and that it is not config and not a fact (T076).
   - `args.ts`: a new `checkBusyTimeout(n: unknown): void` that throws `RangeError` unless `n` is a safe integer from 0 to that constant.
     The message names `busyTimeoutMs` and the allowed range, never the value that was passed.
   - `open.ts`: call it in place of `checkNonNegativeSafeInteger`, at the same place in the order, before anything touches disk.
     Remove the import that is no longer used, and correct the comment above `PRAGMA busy_timeout`.
   - Leave `checkNonNegativeSafeInteger` as it is: `consents.ts` and `import-data.ts` use it for revisions and record positions,
     which have no such limit. Do not cut a large value to the limit.
2. Open the baseline without waiting: `src/store/baseline.ts`. Done when `baseline.test.ts` passes, with the pipe test well under its
   4 s limit.
   - In `readBaseline`, open with `O_RDONLY | O_NOFOLLOW | O_NONBLOCK`, as `access-link-file.ts` and `src/secret-refs/read.ts` do.
   - Change nothing else: the `isFile()` check on the open file already comes before the first read, and the file is always closed.
   - Say in a short comment that the flag is there so that a named pipe does not wait for a writer (T076).
3. Full check. Done when all of `src/store` passes and every part of `pnpm check` passes, except the sandbox-only failures in Risks.
   - Gap 3 needs no change of code: `prepareChanges` in `import-changes.ts` already refuses each case. Do not edit that file.
   - Format only the changed files: `pnpm exec biome format --write <files>`.
   - `git diff --name-only` for the session shows no test, helper, SPEC, `data/`, `package.json` or other module.

## Files to touch
- `src/store/args.ts`: the constant and `checkBusyTimeout`
- `src/store/open.ts`: the call, the import, one comment
- `src/store/baseline.ts`: one flag, one comment

## Acceptance criteria
- [ ] S4 `openStore` refuses the listed arguments, now also `busyTimeoutMs` 2147483648, and accepts 2147483647: met by step 1, checked
      by `scenarios.arguments.test.ts` (and example 15 in `scenarios.repository.test.ts`)
- [ ] S33 The listed paths give `unreadable`, now also a named pipe, without waiting and with the pipe still there: met by step 2,
      checked by `baseline.test.ts`
- [ ] IM6 Wrong arguments of `commit`, now also a `putRaw`, a `putBalance` or a record element that is not an object: the code already
      does this [V]; confirmed in step 3, checked by `import-data.arguments.test.ts` (and M10 in `import-data.test.ts`)

## Risks
- A caller that passes a larger busy timeout is refused from now on. None does: the three constants are 1000, and other tests use at
  most that. [V] (searched in `src/` and `tests/`)
- `O_NONBLOCK` could change the read of a regular file: on Linux it has no effect there [L]. The existing tests of files up to and
  over `maxBytes` cover it, and two other readers in this repository use the same flags.
- The limit of SQLite is a compiled-in integer size, tried with SQLite 3.54.1 [V]. A later version with another limit is not
  expected [L].
- B11 and B14 (9 tests in `src/actual-sync`) fail inside the AI sandbox only, also at plan time [V]. Any other failure counts.
- `pnpm test -- <path>` runs the whole suite [V] (seen at plan time). Without `--` the path does filter.

## Open questions
None

## Check commands
- During a step: `pnpm test src/store/<file>`; all of the module: `pnpm test src/store`
- pnpm check:fast after each step; pnpm check before /end-session. After step 1 the pipe test still fails, until step 2
