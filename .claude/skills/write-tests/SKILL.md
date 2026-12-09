---
name: write-tests
description: Tests phase for one task - write failing tests and interface stubs from the approved SPEC. Started by the task runner.
disable-model-invocation: true
arguments: [id]
argument-hint: "<task-id>"
---

# Write tests for task $id

Write tests from the approved SPEC's acceptance criteria and invariants **only**. The type check
must pass and every new test must fail at runtime, for the right reason. No implementation code.

## 1. Read

- The task file `docs/tasks/$id-*.md` (not the `-plan.md`) and its `spec:` anchor in
  `src/<module>/SPEC.md`. That SPEC section is the only source of truth.
- `src/<module>/CLAUDE.md`, existing tests in the module, `tests/golden/README.md` if relevant.

## 1a. If the code came first

Run `git diff --name-only main...HEAD -- src`. If it lists source files other than tests,
`index.ts`, `types.ts` and `.md` files, implementation already exists (a reopened tests gate).
Then write no stubs and do not change `index.ts` or `types.ts`: the runner rejects that. The new
tests may pass. Say so in the Progress section.


## 2. Write

- **Interface stubs** in `src/<module>/index.ts` and `src/<module>/types.ts`: the public API
  exactly as the SPEC's TypeScript signatures, each function body
  `throw new Error("not implemented")`. No logic.
- **Property tests** with fast-check for every invariant (for example: adding then subtracting
  returns the original; results are always integers). Keep runs deterministic: fixed seed or
  default settings, no time or randomness outside fast-check.
- **Example and golden tests** (vitest) for every acceptance criterion and synthetic example,
  including boundaries: zero, negative, thresholds, empty input, invalid input.
- Name each test after the criterion it covers, so a reviewer can map tests to the checklist.
- Fixtures go in `fixtures/` and golden files in `tests/golden/`, each with `"_synthetic": true`
  and invented values. Expected values for rates or limits come from data/ by fact id, or from a
  synthetic golden file; never from memory.

## 3. Verify

1. `pnpm typecheck` must pass.
2. `pnpm test -- <each new test file>`: unless 1a applies, every new test must fail, and fail because of
   "not implemented" or a wrong value, not because of a syntax, import or fixture error.
   Fix any test that fails for the wrong reason, or that passes.
3. `pnpm fixtures:check` must pass.

## 4. Record and finish

In the task's "Progress / hand-off" section, list each test file with one line: which acceptance
criteria it covers and why it currently fails. Ambiguities go in as `SPEC-QUESTION: ...` lines.
Then run `/end-session $id`.
