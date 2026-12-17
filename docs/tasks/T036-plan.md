# Plan: T036 Loans: make rate steps required in the schedule

Spec: `src/loans/SPEC.md` § Rate changes within a schedule › Required `rateSteps` (T036), acceptance
criteria R1–R7. Type `bug`, risk `money`, `allow_deps: false`. The approved tests (the five amendments
made in the tests phase, commit "T036: hand-off tests") are frozen.

State at plan time [V: branch at `795a146`]: `src/loans/types.ts` line 90 already declares
`readonly rateSteps: readonly RateStep[];` (stub written by the tests phase). Lines 87–89 still carry
the T035 comment saying the field "stays optional". A search of `src/` and `tests/` (`.ts` files)
finds no `rateSteps?`, `rateSteps?.` or `rateSteps ??`. The only source producer is
`src/loans/schedule-from-config.ts:107–108`, which always sets the field. So the implement phase
is small: one comment edit and the full check.

## Steps (at most 7)

1. **Drop the stale comment**: `src/loans/types.ts`. Replace the three comment lines above
   `rateSteps` (lines 87–89, "New in T035 … stays optional … (task Decisions, implement phase)") with
   a trailing comment in the style of the other fields (lines 85–86), for example
   `// T035; required since T036, always set by loanScheduleFromConfig`. Optionally change the doc
   comment on line 83 to "(T034, amended by T035 and T036)", matching the SPEC type. Keep the declaration
   exactly `readonly rateSteps: readonly RateStep[];` with no `?`, no cast and no `eslint-disable`.
   Done when `git diff main -- src/loans/types.ts` shows only the `?` removal and the comment change.

2. **Confirm no other source change**: run `git diff main --stat -- src`. Expected: `types.ts`,
   `SPEC.md` (spec phase) and the three test files from the tests phase. Nothing else under `src/`. Do
   not touch `src/loans/index.ts`, `schedule-from-config.ts` or `row-rates.ts`. Also run
   `grep -rnE "rateSteps\s*(\?\?|\?\.)|rateSteps\?:" src tests --include=*.ts`, which must print
   nothing. Done when both commands give the expected output.

3. **Full check**: run `pnpm test -- src/loans` (all T012, T017, T033, T034, T035, T036 tests), then
   `pnpm check` (types, lint with `@typescript-eslint/no-unnecessary-condition`, all tests, golden,
   fixtures, secrets, public:check). Done when both pass. If lint flags `Array.isArray(value.rateSteps)`
   in `stepsOf`, or any approved test fails, stop and report it. Do not edit the test (R4, R5).

## Files to touch
- `src/loans/types.ts`: comment above `rateSteps` only. The declaration is already the SPEC type.
- `docs/tasks/T036-loans-rate-steps-required.md` (Progress) and `docs/STATUS.md`: hand-off only.

## Acceptance criteria
- [ ] R1 Required type (`Pick` equality holds, `Omit` check unchanged, no `NonNullable`): met by the
      tests phase plus the declaration kept in step 1. Checked by `pnpm typecheck` (inside `pnpm check`,
      step 3) on `src/loans/schedule-from-config.exports.test.ts`.
- [ ] R2 No optional reads in `src/loans` tests or `tests/helpers/`: met by the tests phase. Checked by
      the grep in step 2.
- [ ] R3 Behaviour unchanged (T012/T017/T033/T034/T035 tests, V1–V12): met by steps 1–2 (no logic
      change). Checked by `pnpm test -- src/loans` and `pnpm check` in step 3.
- [ ] R4 Runtime checks kept (K14 "every ok result has rateSteps as an array", `Array.isArray` in
      `stepsOf`): not touched by any step. Checked by `src/loans/schedule-from-config.rate-changes.test.ts`
      and `src/loans/schedule-from-config.rate-changes.properties.test.ts` in step 3.
- [ ] R5 Approved tests changed only as the R2 table says: tests phase. The implement phase edits no
      test. Checked by `git diff main --stat -- src` in step 2 (no test file beyond the three listed).
- [ ] R6 `pnpm check` passes; no `eslint-disable` and no cast on `rateSteps`: met by steps 1 and 3.
      Checked by `pnpm check` and by reading the `types.ts` diff.
- [ ] R7 `types.ts` declares `readonly rateSteps: readonly RateStep[]` without `?`; no other `src/`
      file changes; K17 export list unchanged: met by steps 1–2. Checked by the step 2 diff and
      `src/loans/schedule-from-config.exports.test.ts` (K17) in step 3.

## Risks
- **The tests phase already made the code change.** The stub in `types.ts` is the whole fix, so the
  implement diff is a comment only. That is expected and agreed in the task Decisions [V: task file,
  tests-phase decision]. The reviewer should judge the branch diff against `main`, not only the
  implement commit.
- **Lint on `Array.isArray` of a required field**: the tests phase ran eslint on `src/loans` and
  `tests/helpers` with the field required, and it was clean [V: task Decisions, 2026-12-17]. If
  `pnpm check` disagrees, stop and report it. Do not add a disable comment (R6).
- **SPEC status line**: `src/loans/SPEC.md` line 9 still says "draft, awaiting spec gate" for T036.
  The implementer may not edit the SPEC. Add it to "Waiting on the owner" in STATUS, like the earlier
  T032–T035 status lines [V: SPEC.md line 9].
- **Tests gate conflict**: the tests gate for a type-only bug cannot see a runtime failure (see
  Progress, SPEC-QUESTION). That is for the owner and the runner rules, not for this plan [U].
- No facts, no config option, no money arithmetic touched. No literal or øre risk.

## Check commands
- `pnpm check:fast` after step 1; `pnpm test -- src/loans` and `pnpm check` in step 3, before
  `/end-session`.
