# Plan: T029 Planner: define how name and label length is counted

The behaviour is already on `main`, and the approved tests pass on it. The implement phase therefore
shows that the tests can fail, and corrects one comment. Source of truth: `src/planner/SPEC.md`
§ Rules (plan validation rule 1), § Scenario document and § Name and label length (T029). The spec and
tests gates are approved [V: `pnpm task status`, 2026-12-16].

Checked on 2026-12-16 [V: code read, local run]:
- `isLabel` in `src/planner/rules.ts` is the only length rule. `plan.ts` uses it for plan labels, and
  `document.ts` for document labels and the `name`. It compares the string's `length`.
- The full test run passes (4076 tests), the two T029 test files included (65 tests).
- The tests cover P34–P36, E31 and E32 with no gap found.
- `pnpm test -- <file>` ran all 105 test files. `pnpm exec vitest run <file>` runs only the named ones.

## Steps (at most 7)

1. Show that the tests can fail: `src/planner/rules.ts`, temporarily. In `isLabel`, compare
   `Array.from(value).length` (code points) instead of `value.length`, and run the T029 tests (see
   Check commands). Note the failing tests, then undo the edit by hand. Done when P34, P35, P36, E31
   and E32 each had a failing test under the change, and after the undo
   `git diff --exit-code src/planner` is clean and the tests pass. If one of the five did not fail,
   write `TEST-DISPUTE:` in Progress and do not edit the test.
2. Name the unit in the comment: `src/planner/rules.ts`. The comment on `isLabel` says "1 to 100
   characters"; make it say UTF-16 code units, counted as given (SPEC § Plan validation, rule 1).
   No code changes. Done when the diff of `src/` in this session is that comment only.
3. Full check and hand-off: run `pnpm check`, tick P34–P36 and the E31/E32 line in the task file, write
   Progress with the failing tests seen in step 1, update `docs/STATUS.md`, then `/end-session T029`.
   Done when `pnpm check` passes and the session's diff holds only the files below.

## Files to touch
- `src/planner/rules.ts`: the comment on `isLabel`. The change in step 1 must not be in the commit.
- `docs/tasks/T029-planner-name-label-length.md`: acceptance ticks and Progress.
- `docs/STATUS.md`: current task line.

No test, helper, fixture, SPEC, type or public export changes. `src/planner-web` has no code; its SPEC
text was changed in the spec phase.

## Acceptance criteria
"Length" is `src/planner/planner.label-length.test.ts`; "examples" is
`src/planner/planner.examples.test.ts`. The code meets all of them today.
- [ ] P34 plan labels, four collections, `evaluateScenario` and `applyChanges`: shown able to fail in
      step 1, confirmed in step 3, checked by length.
- [ ] P35 document labels and the `name`: steps 1 and 3, checked by length.
- [ ] P36 length invariant as property tests: steps 1 and 3, checked by length (three properties).
- [ ] E31 and E32 (P22): steps 1 and 3, checked by examples.

## Risks
- The temporary change in step 1 could be left behind. Mitigation: the `git diff --exit-code` check in
  that step, and the T029 tests in `pnpm check`, which fail on it.
- Only the tests with the 101-unit text and the property tests should fail in step 1; the tests that
  accept 100 code units pass under both units, so their passing is not a dispute [L].
- The tests passed before implementation, so the usual proof that they test something is missing until
  step 1 is done. The reviewer should look for its result in Progress.
- The SPEC status lines for T029 still say "draft, awaiting spec gate". The implementer does not edit
  the SPEC; a later status-sync chore can correct them [L].
- No fact, rate, limit from `data/`, tax value, money or new dependency is involved [V: SPEC sections].
  The 100 in `rules.ts` is a text length, not a financial limit.

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`
- T029 tests only:
  `pnpm exec vitest run src/planner/planner.label-length.test.ts src/planner/planner.examples.test.ts`
