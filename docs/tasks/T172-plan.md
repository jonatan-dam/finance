# Plan: T172 Config: let the planner page use a baseline from stored data

Source: `src/config/SPEC.md` § Stored baseline option (OB1 to OB12) and its approved tests. The type and its comments in `src/config/types.ts` are there already; the tests are frozen.
Missing are the schema of the option and one rule in `rules.ts`. `load.ts` needs no change: it returns `planner_web` as parsed and freezes it with everything inside.

## Steps (at most 7)
1. The option in the schema: `src/config/schema.ts`. Done when `pnpm typecheck` passes and, in the new test files, only tests that expect an issue at `planner_baseline` for a missing section still fail.
   - Above `plannerWeb`, two constants: the largest age 3650 and the default 45. Their comments say that they are choices of the app (SPEC § Stored baseline option, T172), not a bank's limit, a rate or a tax value.
     Do not reuse `MAX_FETCH_DAYS` or `MAX_IMPORT_AGE_DAYS`: they belong to other fields.
   - A `storedBaseline` strict object with `old_after_days`: the existing helper `int(1, <largest>, <message>)` with `.default(<default>)`. Fixed messages, in the style of the others:
     "old_after_days must be an integer from 1 to 3650" and "stored_baseline must be an object with at most old_after_days".
   - In `plannerWeb`: `stored_baseline: storedBaseline.exactOptional()`, with no default on the object, so an absent key stays absent. A short comment there: `null` and `false` are rejected, never read as "off".
2. The section that the option needs: `src/config/rules.ts`. Done when all tests in `src/config` pass.
   - Beside the checks for sections that another one needs: when `planner_web` is an object that has the key `stored_baseline` (`isObj`, `has`), and the input has no `planner_baseline`, add one `invalid-schema` issue at
     `planner_baseline`, with the fixed message "required when planner_web.stored_baseline is present". Look only at the key, not at its value.
   - `const plannerWeb` stands just below those checks; move it up instead of reading the field twice.
   - Leave the checks of `planner` and `reconcile` as they are: `reconcile` is not asked for when `planner_baseline` is missing. Name T172 in the comment above the checks.
3. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff --stat 2bc11d5 -- src tests fixtures config` names only `src/config/schema.ts` and `src/config/rules.ts`.

## Files to touch
- `src/config/schema.ts`: two constants, the object `storedBaseline`, one field in `plannerWeb`.
- `src/config/rules.ts`: one check, and `plannerWeb` declared earlier.
- `docs/tasks/T172-config-stored-baseline-option.md` (Progress, Decisions) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts`, `load.ts`, `index.ts`, any SPEC, any test, helper or fixture, `config/example.json`, `src/planner-web`, `data/`, `package.json`.

## Acceptance criteria
- [ ] OB1 Only the PL14 check changed among the approved tests: done in the tests phase, kept by step 3, checked by `config.planner-types.test.ts` and the `git diff` of step 3.
- [ ] OB2 Absent, the option is not filled in: met by step 1, checked by `config.stored-baseline.test.ts`.
- [ ] OB3 `{}` gives 45, and the rest is the same: met by step 1, checked by `config.stored-baseline.test.ts`.
- [ ] OB4 Accepted ages: met by step 1, checked by `config.stored-baseline.test.ts`.
- [ ] OB5 Refused ages, one issue each: met by step 1, checked by `config.stored-baseline.test.ts`.
- [ ] OB6 The option must be an object: met by step 1, checked by `config.stored-baseline.test.ts`.
- [ ] OB7 Unknown and misspelled keys, and `baseline_path_ref` still required: met by steps 1 and 2, checked by `config.stored-baseline.test.ts`.
- [ ] OB8 Without the section `planner_baseline`: met by step 2, checked by `config.stored-baseline.test.ts`.
- [ ] OB9 The section, `reconcile` or `planner` with a problem of its own: met by steps 1 and 2, checked by `config.stored-baseline.test.ts`.
- [ ] OB10 No other rule: met by steps 1 and 2, checked by `config.stored-baseline.test.ts`.
- [ ] OB11 All problems together, and no value in a text: met by steps 1 and 2, checked by `config.stored-baseline.test.ts`.
- [ ] OB12 Type, freezing and properties: the type is there already, the rest is met by steps 1 and 2, checked by `config.stored-baseline-types.test.ts`, `config.stored-baseline.test.ts` and
      `config.stored-baseline.properties.test.ts`.

## Risks
- Two issues for one wrong age: `z.int` can report a value both as no safe integer and as too large. `dedupeIssues` merges issues only when the message is the same, so the helper `int` with its one message is needed [V] (read in
  `schema.ts` and `issues.ts`). OB5 checks it with 9007199254740992 and 0.5.
- A value in a message: every message is a fixed text, and an unknown key goes through `safeKey` as before [V]. OB11 checks it.
- The numbers 3650 and 45 look like limits in code. The SPEC says that they are choices of the app, so no fact id is needed [U].
- An option that is turned on does nothing on the page yet. The SPEC says so, and the page's code is a later task.
- Before any code, the new tests have 69 failures, and the other config tests pass (2238) [V] (run in the plan phase). Outside `src/config`, only B11 and B14 fail (9 tests, in `src/actual-sync/create-client.offline-budget.test.ts` and
  `create-client.download.test.ts`), as `docs/STATUS.md` says of the AI sandbox [V]. Report them as such; no other failure is expected.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14 and does not reach the parts after the tests [V] (read in `package.json`). Run those parts by themselves too.
- `docs/STATUS.md` has 60 lines [V]. Change lines at `/end-session`, do not add any.

## Open questions
None

## Check commands
- After each step: `pnpm exec vitest run src/config` (about 5 s) and `pnpm typecheck`, at the same time. `pnpm test -- src/config` ran the tests of every module in the plan phase, about 40 s [V].
- After step 2: `pnpm check:fast`.
- Before `/end-session`: every part of `pnpm check`. Parts that do not depend on each other can run at the same time: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan`,
  `pnpm public:check`; then `pnpm test`, `pnpm test:tools` and `pnpm test:golden`.
