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

- [x] P34 Plan validation: a label of 50 × 😀 (100 code units) is accepted, and the same text plus `x`
      (101 code units, 51 code points) gives `invalid-plan` with rule `label` and the label's path.
      This holds for incomes, debts, fixed costs and categories, from `evaluateScenario` for a baseline
      and from `applyChanges`.
- [x] P35 Scenario document: with the same two texts, the `label` of `add-loan`, `add-income` and
      `add-fixed-cost`, and the `name`, each parse unchanged with the first and give exactly one issue,
      at that field's path, with the second.
- [x] P36 The length invariant holds as a property test over generated strings of 0 to 110 code units
      that mix characters of one and of two code units, for a plan label, a document label and the
      `name`.
- [x] Examples E31 and E32 of the SPEC pass as tests (P22).

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement done: all 3 steps of `docs/tasks/T029-plan.md` are finished.
- **Done** (commit "T029: name the length unit in the label rule comment"): only the comment on
  `isLabel` changed; no behaviour change.
- **Proof that the tests can fail** (plan step 1) [V: local run 2026-12-16]: with `isLabel` temporarily
  counting code points, 16 of the 65 tests in the two T029 test files failed:
  - P34 (7): the 101-unit label for incomes, debts, fixed costs and categories; the labels added by
    `add-loan`, `add-income` and `add-fixed-cost`.
  - P35 (4): the 101-unit label of `add-loan`, `add-income` and `add-fixed-cost`; the 101-unit name.
  - P36 (3): the properties for a plan label, a document label and the name.
  - E31 (1) and E32 (1): the cases with `x` added.

  The change was undone before any commit: `git diff --exit-code src/planner` was clean and all 65
  tests passed.
- **Open questions:** none.
- **Next step:** review of the branch against the SPEC and plan (`/review-task T029`).
- **Failing checks:** none; `pnpm check` passes.
- **Files changed:** `src/planner/rules.ts`, `docs/tasks/T029-planner-name-label-length.md`,
  `docs/STATUS.md`.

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
- Decided in the plan session on 2026-12-16 [L]: the only lasting code change is the comment on
  `isLabel`, which names the unit. The approved tests already pin the behaviour.
