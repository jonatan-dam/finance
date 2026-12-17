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
- **Phase and state:** plan phase done. `docs/tasks/T036-plan.md` is ready for the plan gate. The
  tests gate was passed before this phase (the runner started the plan phase).
- **Done (plan phase, commit "T036: hand-off plan"):** a 3-step plan. (1) In `src/loans/types.ts`,
  replace the stale "stays optional" comment above `rateSteps` (lines 87–89) with a trailing comment
  in the style of the other fields; keep `readonly rateSteps: readonly RateStep[]`. (2) Use
  `git diff main --stat -- src` to confirm that no other `src/` file changed, and grep to confirm that
  no `?.`/`??` read of `rateSteps` is left. (3) `pnpm test -- src/loans`, then `pnpm check`.
- **Earlier phases:** the tests phase (commit "T036: hand-off tests") made the five amendments in the
  SPEC table, and also the declaration stub in `types.ts`, because the pre-commit type check rejected
  the amended tests without it. Three tests-phase retries changed nothing (the gate cannot see a
  runtime failure for a type-only bug).
- **Next step:** plan gate; then the implement phase follows `docs/tasks/T036-plan.md`.
- **Failing checks:** none known (with the stub, typecheck, loans tests, eslint on `src/loans` and
  `tests/helpers`, and fixtures:check passed in the tests phase).
- **Files changed (this session):** `docs/tasks/T036-plan.md`,
  `docs/tasks/T036-loans-rate-steps-required.md`, `docs/STATUS.md`.
- SPEC-QUESTION (still open, for the owner): how should the tests gate accept tests for a task whose
  only behaviour is a type, when it needs a passing type check and a runtime failure?
- Owner item: the `src/loans/SPEC.md` status line for T036 (line 9) still says "draft, awaiting spec
  gate"; role sessions may not edit it.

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
