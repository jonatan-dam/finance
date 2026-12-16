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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Decided by the owner on 2026-12-16, for the spec phase to write into the SPEC [V]:
  1. The 100-character limit on labels and on the scenario `name` counts UTF-16 code units.
  2. The planner-web SPEC is aligned in wording only: it uses the same unit, and it says that the page
     trims a name before the planner checks it. The planner itself counts the text as given.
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
