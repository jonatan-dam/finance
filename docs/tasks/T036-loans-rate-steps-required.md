---
id: T036
title: "Loans: make rate steps required in the schedule"
module: loans
type: bug
risk: money
spec: src/loans/SPEC.md#rate-changes-within-a-schedule
allow_deps: false
paths: []
created: 2026-12-17
---
## Goal

Make `LoanSchedule.rateSteps` a required field in `src/loans/types.ts`, as the SPEC's
`LoanSchedule` type already states (§ Rate changes within a schedule). T035 left it optional because
the approved tests read it with `?.` and `??`, and lint (`no-unnecessary-condition`) fails on them once
the field is required. The tests phase amends those reads, and the exports type test then checks the
required form only. Behaviour does not change: `loanScheduleFromConfig` already always sets the field.

## Acceptance criteria (copied from the approved SPEC section)
From `src/loans/SPEC.md` § Acceptance criteria › Required `rateSteps` (T036); the table of amendments
is in § Rate changes within a schedule › Required `rateSteps` (T036).

- [ ] R1 Required type: the exports type test checks `Equal<Pick<LoanSchedule, "rateSteps">,
      { readonly rateSteps: readonly RateStep[] }>` and the unchanged `Omit<LoanSchedule, "rateSteps">`
      check. Both hold; the first fails to compile if the field is optional, writable or of another type.
      The `NonNullable` check is gone.
- [ ] R2 No optional reads: no test file under `src/loans/` and no file in `tests/helpers/` reads
      `rateSteps` with `?.` or `??`. The five amendments in the table of § Required `rateSteps` are made
      as stated.
- [ ] R3 Behaviour unchanged: every T012, T017, T033, T034 and T035 test passes. The tests changed by R2
      assert the same values as before, and V1–V12 give the same rows and steps.
- [ ] R4 Runtime checks kept: the K14 test "every ok result has rateSteps as an array" and the
      `Array.isArray` check in `stepsOf` are still present and pass.
- [ ] R5 Approved tests: the tests phase changes only the expressions in the R2 table and the comments
      that describe the field as optional. If any other approved test fails, the tests phase stops and
      reports it.
- [ ] R6 Checks: `pnpm check` passes with the field required (type check, lint including
      `@typescript-eslint/no-unnecessary-condition`, all tests). No `eslint-disable` comment and no type
      cast on `rateSteps` is added.
- [ ] R7 Code: `src/loans/types.ts` declares `readonly rateSteps: readonly RateStep[]` without `?`, and
      no other file under `src/` changes. K17's export list still passes unchanged.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; blocked at the tests gate, which reported that the changed
  tests pass (see "Gate conflict"). Three retry sessions changed no test (see "Retry session",
  "Second retry session" and "Third retry session"; commits "T036: hand-off tests (retry, no test
  change)", "(second retry, no test change)", "(third retry, no test change)"). Not code-first (only `SPEC.md` changed under `src/` on the branch
  before this phase).
- **Done (tests phase, commit "T036: hand-off tests"):** the five amendments in the SPEC table, as
  stated, plus the T035 comment above the exports test. Interface stub: `src/loans/types.ts` now
  declares `readonly rateSteps: readonly RateStep[]` as in the SPEC type; the old comment above it
  (why it stayed optional) is left for the implement phase to drop. Per test file:
  - `src/loans/schedule-from-config.exports.test.ts`: R1 (`Pick<LoanSchedule, "rateSteps">` equals
    `{ readonly rateSteps: readonly RateStep[] }`; `Omit` check unchanged; `NonNullable` check gone).
    Without the stub it fails `pnpm typecheck` (TS2322 at line 76); with the stub it passes.
  - `src/loans/schedule-from-config.rate-changes.test.ts`: R2 (lines 59, 188, 243 without `??`/`?.`),
    R3, R4 (K14 test kept). Without the stub: type errors at lines 63, 188, 243 (`rateSteps` possibly
    `undefined`); with it, passes.
  - `src/loans/schedule-from-config.rate-changes.properties.test.ts`: R2 (`stepsOf` returns
    `value.rateSteps`), R4 (`Array.isArray` check kept). Without the stub: type error at line 301.
  - R5: no other test line changed; `tests/helpers/` unchanged. A repository search finds no `?.`/`??`
    read of `rateSteps` in `src/loans/*.test.ts` or `tests/helpers/`.
- **Verified (with the stub):** `pnpm typecheck` passes; `eslint src/loans tests/helpers` is clean
  (`Array.isArray` on the required field is not flagged by `no-unnecessary-condition`); all 20 loans
  test files (536 tests) pass; `pnpm fixtures:check` passes.
- **Gate conflict (decision, [U]):** the runner's tests gate needs `pnpm typecheck` to pass *and* the
  changed tests to fail at runtime. No set of changes meets both for a type-only bug. First attempt:
  tests only, `types.ts` unchanged; the pre-commit hook rejected that commit because the type check
  fails at the five amended expressions, and hooks may not be skipped. So the tests phase also changed
  the declaration in `types.ts` to the SPEC type (a stub the role may write). Now everything compiles
  and passes, and the gate's "new tests must fail" check will fail. The red signal was the five type
  errors before the stub, each for the right reason (field optional). The owner decides whether to
  approve on this evidence.
- **Retry session (2026-12-17, decision, [U]):** the runner restarted the tests phase straight after
  the hand-off, because its gate found the changed tests passing. This session changed no test file.
  Re-checked: `pnpm typecheck` passes, the three changed files pass (70 tests), and `eslint src/loans
  tests/helpers` is clean. No test was added just to fail the gate. The SPEC's out-of-scope list rules
  out "Tests outside the R2 table" (and R5 says the same), and the R2 expressions only compile with the
  field required. So the gate cannot pass in this phase, and in this session it will also report "no test
  file was added or changed". The owner has to approve the tests gate by hand or change the gate rule
  for type-only bugs.
- **Second retry session (2026-12-17, decision, [U]):** the runner started the tests phase a third
  time. No test file changed. Re-checked: `pnpm typecheck` passes, the full suite passes (151 files,
  5556 tests), and a search finds no `?.`/`??` read of `rateSteps` in `src/loans` or `tests/helpers`.
  Adding a test only to make the gate fail would break R5, so none was added. Further retries will
  give the same result; the owner must approve the gate by hand.
- **Third retry session (2026-12-17, decision, [U]):** the runner started the tests phase a fourth
  time. No test file changed, for the same reason (R5). Re-checked: `pnpm typecheck` passes, the full
  suite passes (151 files, 5556 tests), and the only `?.`/`??` reads of `rateSteps` under `src/loans`
  and `tests/helpers` are in the SPEC's amendment table. The tests gate needs a manual approval
  (`approvals.log` has no T036 tests entry yet); restarting the phase will not change the result.
- SPEC-QUESTION: for a task whose only behaviour is a type, how should the tests gate accept the tests,
  given that it needs a passing type check and a runtime failure?
- **Next step:** owner reviews the gate conflict and approves or rejects the tests gate. The implement
  phase is then only: drop the "stays optional" comment above `rateSteps` in `src/loans/types.ts`, and
  run `pnpm check` (R6).
- **Failing checks:** none locally (typecheck, loans tests, fixtures:check pass). The runner's tests
  gate will report that the changed tests pass.
- **Files changed:** `src/loans/schedule-from-config.exports.test.ts`,
  `src/loans/schedule-from-config.rate-changes.test.ts`,
  `src/loans/schedule-from-config.rate-changes.properties.test.ts`, `src/loans/types.ts`,
  `docs/tasks/T036-loans-rate-steps-required.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Type `bug`: the code type deviates from the SPEC, which already says the field is required; no new
  SPEC behaviour is expected [U].
- Risk `money`: the change is type-only, but it touches the loan schedule result [U].
- The approved tests to amend are the reads of `rateSteps` with `?.`/`??` in
  `schedule-from-config.rate-changes.test.ts` and `schedule-from-config.rate-changes.properties.test.ts`,
  the type check in `schedule-from-config.exports.test.ts`, and any such reads in `tests/helpers/`
  (the spec phase confirms the list) [U].
- Out of scope: any change to how rate steps are computed [U].
- Spec phase, 2026-12-17: the reads to amend are confirmed as four expressions (rate-changes test
  lines 59, 188, 243; properties test line 301) plus the exports type check (line 76), at commit
  `d02d501`. `tests/helpers/` builds `rateSteps` but never reads it optionally, so no helper changes
  [V: repository search at `d02d501`].
- The exports test checks the exact required form, `Pick<LoanSchedule, "rateSteps">` equal to
  `{ readonly rateSteps: readonly RateStep[] }` [U: decision, spec interview 2026-12-17].
- The runtime checks that `rateSteps` is an array stay (K14 test and `stepsOf`); only the `??`
  fallback goes [U: decision, spec interview 2026-12-17].
- The tests phase may also update the comments in the amended files that describe the field as optional;
  nothing else [U: decision, spec interview 2026-12-17].
- `Array.isArray` on a required field is not flagged by `no-unnecessary-condition` [L]; R6 checks it.
- No ADR: a type fix that brings the code in line with the SPEC, no lasting design decision.
- Tests phase, 2026-12-17: the tests phase changed the `rateSteps` declaration in `src/loans/types.ts`
  to the SPEC type. The SPEC gives that change to the implement phase, but the pre-commit type check
  rejects the amended tests without it [U: decision, tests phase].
- `Array.isArray(value.rateSteps)` on the required field is not flagged by
  `no-unnecessary-condition` [V: local `eslint src/loans tests/helpers` with the field required,
  2026-12-17].
- No new facts and no config option.
