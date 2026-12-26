---
id: T083
title: "Import command: tests remove their temporary directories"
module: import-command
type: tests-only
risk: security
spec: src/import-command/SPEC.md#import-command-t080
allow_deps: false
depends_on: [T080]
paths: []
created: 2026-12-26
source: tests phase of T082
---
## Goal
The tests of the import command remove every temporary directory that they make. Today seven test files make directories with
`setUp` (`tests/helpers/consent-give.ts`, which calls `tempDir` of `tests/helpers/files.ts`) and never call `removeTempDirs`. One
full test run leaves 783 directories with about 9700 files and folders behind. After many runs the temporary directory has no
room for new files, and tests of other modules then fail without a fault in the code.

The seven files, all in `src/import-command/`: `run.banks.test.ts`, `run.examples.test.ts`, `run.failures.test.ts`,
`run.input.test.ts`, `run.output.test.ts`, `run.properties.test.ts` and `run.refusals.test.ts`.

The change in each file is the import of `removeTempDirs` from `tests/helpers/files.ts` and one line `afterEach(removeTempDirs);`,
as in the tests of the consent command (`src/consent-command/give.examples.test.ts`).

Not in this task:
- A change to code of the app, a SPEC, a test's name, input or expected result, or a helper.
- Directories that stay behind when a test run is killed.
- Deleting directories of earlier runs.
- A general check that every test file cleans up.

## Acceptance criteria (copied from the approved SPEC section)
The SPEC does not change: IC1 to IC12 of `src/import-command/SPEC.md` still hold. These criteria are about the tests only.

- [ ] TD1 Each of the seven files calls `removeTempDirs` after each test. No test is added, removed, renamed or loosened, and all
      tests of the seven files pass.
- [ ] TD2 After `pnpm test -- src/import-command/run` with `TMPDIR` set to a new empty directory, that directory holds no entry
      whose name starts with `finance-`. The same holds after a run of all tests that ends by itself.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase done; waits for the tests gate.
- **Done** (commit `T083: hand-off tests`): each of the seven files imports `removeTempDirs` and has one line
  `afterEach(removeTempDirs);` (TD1). No test is added, removed, renamed or changed. The files cover the same criteria as before:
  - `run.banks.test.ts`: IC6, IC7, IC8. `run.examples.test.ts`: IC12, and N9 for IC11. `run.failures.test.ts`: IC11.
  - `run.input.test.ts`: IC4, IC5. `run.output.test.ts`: IC9, IC10. `run.refusals.test.ts`: IC2, IC3.
  - `run.properties.test.ts`: the invariants of the SPEC.
- Proof: 161 tests in 7 files pass on the existing code. Shown to fail: 0 on the stubs, 141 on 2 deliberate faults, 0 by the type
  check only. Not checked (names that existed before): 20. Slow (over 1 s): two tests of `run.properties.test.ts` (3.0 s and 2.2 s).
- **TD2, measured by counting `finance-*` in the default temporary directory, not with a `TMPDIR` of its own** (see Decisions):
  - A run of all tests that ended by itself: 0 before, 0 after.
  - Control: the proof also runs the seven files as they were before the change. After it there were 783, so the count does see them.
  - A run of only the seven changed files after that: still 783, so it left none.
- **Next step:** the tests gate. There is no code to write in this task.
- **Failing checks:** none from this task. In a run of all tests only the known B11 and B14 (sandbox) fail. `pnpm typecheck`,
  `pnpm fixtures:check` and `pnpm format:check` pass; lint passes as part of the proof.
- **Files changed:** the seven test files above (all in `src/import-command/`), `docs/STATUS.md`, this file.
- **For T082:** `.scratch/` still held what the blocked proof of T082 needs. It was moved to `.scratch/T082/`, unchanged. The runner
  deletes all of `.scratch/` when the next phase starts, so the next tests session of T082 may have to write it again.

## Decisions and assumptions (with labels)
- The seven files are the only source of the directories that stay behind: a run of all tests left 783, and the seven files, each
  run alone with its own `TMPDIR`, left 783 together. [V] (measured on 2026-12-26)
- The change is enough and breaks no test: with `afterEach(removeTempDirs)` added from outside through a setup file, all 161 tests
  of the seven files passed and no directory was left. [V] (measured on 2026-12-26)
- No test can check TD2: a test that looks for left-over directories checks only the test code, and no fault in `src/` can make
  it fail. TD2 is checked by a run with its own `TMPDIR`; the result goes in Progress. TD1 is checked by reading. [U]
- The import of the helper needs the same `eslint-disable-next-line no-restricted-imports` comment as the other helper imports in
  these files. [V] (read from the files)
- `pnpm test:prove` needs at least one proven test in every changed file, also when no test is new. Two faults in
  `src/import-command/command.ts` cover all seven files: 0 and 2 swapped after `outcomes.some(needsAttention)`, and `refused`
  giving 2 in place of 1. [V] (tried in a scratch copy on 2026-12-26: the proof passed, and no directory was left)
- Recommended: one line per file and no hook inside `tests/helpers/files.ts`. A hook there would also reach test files that keep one
  directory for several tests. [U]
- `risk: security`, because `normal` is not allowed for this module; the change itself touches no code of the app. [U]
- No new dependency, config option, fact, outside host or listening port. [U]

Decided in the tests phase:
- TD2 was checked in the default temporary directory, which held no `finance-*` entry before the run. A run with `TMPDIR` set needs
  an approval that an unattended session cannot get. The control in Progress shows that the count is a valid measure. [V] (measured
  on 2026-12-26)
- `pnpm test -- src/import-command/run` runs all tests, not only the seven files; `pnpm exec vitest run src/import-command/run` runs
  only those. [V] (seen on 2026-12-26)
- The 783 directories that the control left were not deleted: deleting directories of earlier runs is not in this task. Every proof
  before the merge leaves as many again, because it runs the old files too. [U]
