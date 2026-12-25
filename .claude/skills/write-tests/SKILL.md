---
name: write-tests
description: Tests phase for one task - write failing tests and interface stubs from the approved SPEC. Started by the task runner.
disable-model-invocation: true
arguments: [id]
argument-hint: "<task-id>"
---

# Write tests for task $id

Write tests from the approved SPEC's acceptance criteria and invariants **only**. The type check
must pass, and `pnpm test:prove` must show that every new test can pass and can fail. The only
implementation code is a throwaway one in `.scratch/`, which nobody else sees.

## 1. Read

- The task file `docs/tasks/$id-*.md` (not the `-plan.md`) and its `spec:` anchor in
  `src/<module>/SPEC.md`. That SPEC section is the only source of truth.
- `src/<module>/CLAUDE.md`, existing tests in the module, `tests/golden/README.md` if relevant.

## 1a. If the code came first

The code exists already if the task has `type: tests-only`, or if
`git diff --name-only main...HEAD -- src` lists source files other than tests, `index.ts`,
`types.ts` and `.md` files (a reopened tests gate). Then write no stubs, do not change `index.ts`
or `types.ts` (the runner rejects that), and write no throwaway implementation: the tests pass on
the existing code, and faults show that they can fail. If a correct test fails on the existing code,
that is a bug: keep the test, and end as blocked with the bug as the reason.


## 2. Write

- **Interface stubs** in `src/<module>/index.ts` and `src/<module>/types.ts`: the public API
  exactly as the SPEC's TypeScript signatures, each function body
  `throw new Error("not implemented")`. No logic.
- **Property tests** with fast-check for every invariant (for example: adding then subtracting
  returns the original; results are always integers). Keep runs deterministic: fixed seed or
  default settings, no time or randomness outside fast-check.
- **Example and golden tests** (vitest) for every acceptance criterion and synthetic example,
  including boundaries: zero, negative, thresholds, empty input, invalid input. For each limit: the
  last accepted and the first refused input.
- Generators reach the ends of what the SPEC allows and never go outside it. A test that loops, returns
  early or covers several kinds counts each kind and requires at least one. A test that the proof calls
  slow gets a time limit of its own.
- Name each test after the criterion it covers, so a reviewer can map tests to the checklist.
- Fixtures go in `fixtures/` and golden files in `tests/golden/`, each with `"_synthetic": true`
  and invented values. Expected values for rates or limits come from data/ by fact id, or from a
  synthetic golden file; never from memory.

## 3. Prove the tests

The runner repeats this proof before the tests gate. `.scratch/` is gitignored, and the runner
deletes it before the next phase.

1. Unless 1a applies, write the simplest implementation that follows the SPEC in
   `.scratch/impl/<same path as in the repository>`, for example `.scratch/impl/src/core/index.ts`.
   It is laid over the repository in a temporary copy. It need not be fast or tidy, but do not bend it
   to a test: if a test fails on an implementation that follows the SPEC, the test is wrong.
2. A test that already passes on the stubs (unchanged behaviour), and every test when 1a applies,
   needs a fault in `.scratch/broken.json` that makes it fail. One fault may cover many tests:
   `[{"name": "rounds down", "file": "src/core/x.ts", "find": "<text that occurs once>", "replace": "<fault>"}]`
   Make the faults realistic: a wrong sign, boundary, rounding, order or missing check. A test that no
   fault in `src/` can break (it checks only its own helper) cannot be proven: end as blocked and name
   it, and the owner decides at the gate.
3. If only a type changes, add `"signal": "types"` to a fault that restores the wrong type: the type
   check must then fail in the test file.
4. `pnpm test:prove` must print `Proof: ...`. `NOT PROVEN` names what is missing. It also runs lint
   and all other tests with the throwaway implementation. If an approved test in another file then
   fails, the change makes that test wrong: correct it if the SPEC requires that, and say so in Progress.
5. `pnpm typecheck` and `pnpm fixtures:check` must pass.

Do not describe the throwaway implementation in Progress, a commit or your reply: the planner and the
implementer work from the SPEC and the tests only. If you run out of turns, commit the tests and end as
partial; `.scratch/` is still there for the next session.

## 4. Record and finish

In the task's "Progress / hand-off" section, list each test file with one line: which acceptance
criteria it covers. Add the `Proof:` line. Ambiguities go in as
`SPEC-QUESTION: <question> Recommended: <answer>` lines; what is reserved for the owner never gets one.
Then run `/end-session $id`.
