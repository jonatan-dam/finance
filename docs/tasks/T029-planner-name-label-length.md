---
id: T029
title: "Planner: define how name and label length is counted"
module: planner
type: feature
risk: normal
spec: src/planner/SPEC.md#scenarios
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
The planner limits labels and scenario names to 100 characters, but the SPEC does not say what a
character is. State in `src/planner/SPEC.md` that the length is counted in UTF-16 code units, as the
code already does, and add boundary tests with text where code units and code points differ. Make the
name rule in `src/planner-web/SPEC.md` use the same unit. No behaviour change is intended.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner/SPEC.md` § Name and label length (T029). 😀 is U+1F600: one code point, two UTF-16
code units.

- [ ] P34 Plan validation: a label of 50 × 😀 (100 code units) is accepted, and the same text plus `x`
      (101 code units, 51 code points) gives `invalid-plan` with rule `label` and the label's path.
      This holds for incomes, debts, fixed costs and categories, from `evaluateScenario` for a baseline
      and from `applyChanges`.
- [ ] P35 Scenario document: with the same two texts, the `label` of `add-loan`, `add-income` and
      `add-fixed-cost`, and the `name`, each parse unchanged with the first and give exactly one issue,
      at that field's path, with the second.
- [ ] P36 The length invariant holds as a property test over generated strings of 0 to 110 code units
      that mix characters of one and of two code units, for a plan label, a document label and the
      `name`.
- [ ] Examples E31 and E32 of the SPEC pass as tests (P22).

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests written and passing. Blocked at the runner's tests postcondition: it wants
  new tests to fail, and these pass because the behaviour is already on `main` and T029 changes none.
- **Done** (commit "T029: hand-off tests"):
  - `src/planner/planner.label-length.test.ts` (new): P34 (the four collections, and labels added by
    changes), rule 1's "counted as given", P35, and P36 as three property tests.
  - `src/planner/planner.examples.test.ts`: E31 and E32 (P22).
  - `tests/helpers/planner.ts`: the two boundary texts as shared constants. No stubs were needed.
- **Why nothing fails:** the label rule compares the string's `length`. No test was made to fail
  artificially. The 101-unit text has 51 code points, so a rule counting code points would accept it.
- **Not verified:** that the tests fail when the rule counts code points; the role guard blocked a run on
  a changed temporary copy. The implement phase should do it as in T028: in `isLabel`
  (`src/planner/rules.ts`) temporarily count code points, see P34, P35, P36, E31 and E32 fail, restore.
- **Second tests session (2026-12-16):** compared the tests with P34–P36, E31 and E32 and found no gap; no
  test file changed. The type check, fixtures check and `pnpm check` pass.
- **Third tests session (2026-12-16, a runner restart):** same comparison, same result: no gap, no test
  file changed. The type check, all tests and the fixtures check pass; `pnpm check` was not run again.
- **Next step:** the owner reviews the tests, then runs `pnpm task unblock T029 "[tests]"` and
  `pnpm task approve T029 tests`; the plan phase follows. The runner restarts this phase up to three
  times (`handoff_restarts_max`), and no restart can meet the postcondition: the runner can be stopped.
  If a fresh tests session starts anyway, it changes nothing and ends.
- **Failing checks:** none.
- **Files changed:** `src/planner/planner.label-length.test.ts`, `src/planner/planner.examples.test.ts`,
  `tests/helpers/planner.ts`, `docs/tasks/T029-planner-name-label-length.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Decided by the owner on 2026-12-16, for the spec phase to write into the SPEC [V]:
  1. The 100-character limit on labels and on the scenario `name` counts UTF-16 code units.
  2. The planner-web SPEC is aligned in wording only: it uses the same unit, and it says that the page
     trims a name before the planner checks it. The planner itself counts the text as given.
- Decided by the owner in the spec session on 2026-12-16 [V]: the planner-web SPEC says that labels
  typed in the change forms are trimmed like names. This goes one step beyond item 2 above. It is SPEC
  text only: `src/planner-web` has no code, so its changed rule and W13 are tested by the task that
  builds the page, not here.
- The code puts no check on invalid Unicode (an unpaired surrogate counts as one code unit); the SPEC
  now says so, unchanged [V: code read 2026-12-16].
- The label test in `src/planner/rules.ts` compares the string's `length`, which counts UTF-16 code
  units, so the rule should need SPEC text and tests only [V: code read 2026-12-16].
- This settles the SPEC-QUESTION on the name and label length in
  `docs/tasks/T027-planner-open-spec-questions.md` [V].
- Reason for the choice: the HTML `maxlength` attribute also counts UTF-16 code units, so a form and
  the planner would agree [L].
- Suggested tests [L]: 50 emoji of two code units each are accepted, and the same text with one more
  letter is rejected, for a label in plan validation and in the scenario document, and for a `name`.
- Out of scope [L]: Unicode normalisation, counting what a reader sees as one character, the id rule
  (ASCII only), and any planner-web code.
- Type is feature, not spec-only, because the tests phase is needed; risk is normal, because no amount,
  rate or tax value is touched [U].
- The skill's "code came first" case looks only at code changed on the branch, so it does not cover this
  task; the new tests pass all the same [V: runner code read 2026-12-16].
- The property tests build each text to a chosen number of code units and compare with that number, not
  with the string's `length`, so they do not repeat the code's own rule [L].
