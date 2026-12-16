---
id: T032
title: "Planner-web: main.ts and resolving named secret references"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#local-server
allow_deps: false
paths: []
created: 2026-12-16
---
## Goal
Add `src/planner-web/main.ts`, the composition root that starts the local planner page with one
command. It loads the config, facts and withholding rules, builds the ports with store's `openStore`
and `createBaselineSource`, calls `start()` and then `startServer`, as described in § Startup of the
SPEC. This needs a rule, which no SPEC has yet, for resolving `secret:<name>` references to values:
where values come from, which module resolves them, and how it fails closed without showing a value.
With the command in place, the pages can be viewed in a browser for the first time, with synthetic
data only.

## Acceptance criteria (copied from the approved SPEC section)
Draft, awaiting the spec gate. The full text and the examples are in the SPECs; this is the checklist.

`src/planner-web/SPEC.md` § Startup (T032):
- [ ] W1 (amended) Exports unchanged; imports as listed, with the exceptions for `run.ts`, `demo.ts` and
      the two entry files.
- [ ] W33 A valid setup on a terminal prints one link, which works; a login prints the next one.
- [ ] W34 A scenario saved in one run is listed in the next.
- [ ] W35 A stop closes the server and the store, with the result 0.
- [ ] W36 The command works as a child process: any working directory, `SIGTERM`, `SIGINT`, exit codes.
- [ ] W37 Each startup error gives 1, the stated message and nothing on stdout.
- [ ] W38 All missing or bad secrets are listed by name; no store file before step 7.
- [ ] W39 No config, secret, baseline or scenario value and no token on stderr.
- [ ] W40 An unexpected exception gives a fixed message and 1.
- [ ] W41 The link file has mode `0o600`, follows each login and is deleted at the stop.
- [ ] W42 A second run never replaces the first one's link; other files are never replaced.
- [ ] W43 Withholding tables and rules: warnings, and what still works without them.
- [ ] W44 One JSON log line per request on stderr.
- [ ] W45 The demo uses synthetic data in its own temporary directory and deletes it.

`src/secret-refs/SPEC.md` § Resolving references:
- [ ] SR1 Exports and boundaries. SR2 Directory checks. SR3 Text and trailing line break. SR4 File modes.
- [ ] SR5 Missing and special files. SR6 Size and encoding. SR7 Invalid references. SR8 Paths. SR9 Keys.
- [ ] SR10 Messages without values. SR11 No cache, no writes. SR12 Examples.
- [ ] SR13 A secrets directory inside the repository is refused, also through a symbolic link.

`src/store/SPEC.md` § Access link file:
- [ ] AL1 Exports. AL2 Create with mode `0o600`. AL3 Replace. AL4 Never replace anything else.
- [ ] AL5 Write failure. AL6 Remove. AL7 Arguments and messages.

`src/config/SPEC.md` § Access link file:
- [ ] LF1 Optional absolute path. LF2 Rejected values. LF3 Example config and the approved tests.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase stopped with a test dispute; the task is **blocked**. No code was
  written. P1 and P2 of `docs/tasks/T032-plan.md` are still open:
  - P1 The planner-web tests (W1 amended, W33–W45) are **not written**, and the frozen
    `planner-web.exports.test.ts` forbids what the SPEC requires (see the dispute).
  - P2 W45 needs two scripts in `package.json`, which no role may write while `allow_deps` is false [V:
    `.claude/roles.json`].
- TEST-DISPUTE: `src/planner-web/planner-web.exports.test.ts` > "there is no main.ts yet (follow-up task)":
  § Startup of the SPEC requires `main.ts`. Two more tests in that file contradict the amended W1: "every
  import is an own file, ../{core,config,planner}/index.js, node:http or node:crypto" forbids the imports that
  `run.ts` needs, and "no computed import, global fetch, process, global randomness or global clock" forbids
  `process` in the entry files. They pass now only because those files do not exist [V: run 2026-12-16].
- **Next step (owner):** the runner reopens the tests gate after this dispute. Do not approve it as it stands:
  the tests must be written first. Run `pnpm task unblock T032 tests`, and commit the two script lines from
  the plan (P2) on the task branch. The tests session does "Next step (tests)" below and removes the dispute
  line once it is resolved. Before implementation, check the plan against the new tests.
- **Done in the implement phase** (commit `T032: hand-off implement`): checked that P1 and P2 are still open,
  and recorded the dispute. The parts with tests (config, store, secret-refs) were not started either: once
  code is on the branch, a reopened tests phase may not change any `index.ts` or `types.ts` [V: plan, Risks].
- **Done in the plan phase** (commit `T032: hand-off plan`): the plan. No code or tests changed.
- **Done in the tests phase** (commit `T032: hand-off tests`; interface stubs in `src/secret-refs`,
  `src/store` and the optional field in `src/config/types.ts`):
  - `src/config/config.access-link-file.test.ts`: LF1–LF3. Fails: the field is an unknown key, and the
    example config has none.
  - `src/store/access-link-file.test.ts`: AL1–AL7, examples 1–5, the property. Fails: not implemented.
  - `src/secret-refs/secret-refs.directory.test.ts`: SR2, SR13, S9, S10. Fails: not implemented.
  - `src/secret-refs/secret-refs.values.test.ts`: SR3–SR9, SR11, SR12 (S1–S8). Fails: not implemented.
  - `src/secret-refs/secret-refs.messages.test.ts`: SR10. Fails: not implemented.
  - `src/secret-refs/secret-refs.properties.test.ts`: the invariants, and SR7 "no file is opened"
    (`node:fs` with a record of opened paths). Fails: not implemented.
  - `src/secret-refs/secret-refs.boundaries.test.ts`: SR1. Only "who imports it" fails (no `run.ts`); the
    static checks pass against the stubs and guard the implementation.
  - The type-only test of AL1 passes against the stubs too.
- **Next step (tests):** a fresh tests session writes the planner-web tests, then ends the phase:
  1. `src/planner-web/planner-web.exports.test.ts`: amend W1 for the new imports, drop "there is no
     main.ts yet", allow `process` and `Date.now` in the two entry files only, and add the four new
     constants to the `limits.ts` check.
  2. A helper `tests/helpers/startup.ts` and new tests for W33–W45, Y1–Y10 and the two startup
     invariants. This role may not create `run.ts` or `demo.ts`. So declare `RunIo` and `DemoIo` in the
     helper, load the files with a dynamic import, and throw "not implemented" when a file is missing.
  3. Setup idea: `fixtures/config/valid.json` (income year 2030) on a free port below 32768; a data
     directory from `fixtures/planner/data.json`, `fixtures/facts/data/tax/2030.json` and pins for a zip
     from `tests/helpers/tables.ts`; markers in every secret, path and label, checked after each run.
     `openFilesUnder` in `tests/helpers/files.ts` shows whether the store is closed.
  4. The key overwritten with zeros and the store constants can be seen by wrapping `openStore` with
     `vi.mock`. The demo reads its sources from `repoDir`, so a temporary `repoDir` can have a free port.
- **Failing checks:** in the implement phase only `planner-web.exports.test.ts` was run (it passes), and
  `pnpm check` was not run. From the tests phase: `pnpm test` fails in the new test files only, as intended.
  `pnpm fixtures:check` passes. `pnpm typecheck` had one error in the boundaries test; it was corrected
  afterwards, and the commit was made only after a clean type check.
- **Files changed:** implement phase: this file, `docs/STATUS.md`. Plan phase: `docs/tasks/T032-plan.md`, `docs/STATUS.md`, this file. Tests phase: the
  test files above, `src/config/types.ts`, `src/config/config.planner.test.ts`,
  `src/config/config.planner-types.test.ts`, `src/store/index.ts`, `src/store/types.ts`,
  `src/secret-refs/index.ts`, `src/secret-refs/types.ts`, `tests/helpers/files.ts`,
  `tests/helpers/secret-refs.ts`, `docs/STATUS.md`, this file.
- SPEC-QUESTION: LF3 says that the approved T014 tests pass unchanged, but two of them cannot: PL1 wants
  exactly five keys in the example config's `planner_web`, and PL14 wants exactly five fields in
  `PlannerWebConfig`. Both were changed only to allow `access_link_file`. The tests gate should confirm.
- SPEC-QUESTION: W1 says that no other file imports `run.ts`, `demo.ts` or an entry file. Read as: `run.ts`
  only from `main.ts` and `demo.ts`, `demo.ts` only from `demo-main.ts`, and the entry files from nowhere.

## Decisions and assumptions (with labels)
- Module, type and spec anchor inferred from the title and the SPEC. Risk is security [V: decision,
  owner chose]: the task handles secrets and the access link, and starts a network listener.
- No new dependency is expected [U].
- The design of `main.ts` stays as approved in T007: it is not exported, and it exits with an error
  when the config has no `planner_web` section. If the withholding rules cannot be loaded,
  `withholdingRules` is null [V: SPEC § Startup, § Config options].
- Settled in the spec phase (the owner chose the first six at the interview) [V: decision]:
  - D1 Secrets are files in the directory `FINANCE_SECRETS_DIR`, resolved by a new module that only
    entry points import (ADR 0012).
  - D2 A secret file that other users can access, or the group can write, is refused.
  - D3 The access link goes to a terminal, else to the private file `planner_web.access_link_file`, else
    the start is refused. A normal stop deletes the file (ADR 0010 amendment).
  - D4 Missing or invalid withholding tables give a warning, and the page starts.
  - D5 The commands are `pnpm finance:web` and `pnpm finance:demo`.
  - D6 The demo makes a temporary directory with synthetic data and deletes it.
  - D7 Proposed as defaults at the interview; the answer named only the commands, so the spec gate
    confirms them [U: decision]: the store key is 64 hex digits and never created by the app; exit code 0
    after a stop and 1 after a startup error; one JSON log line per request on stderr.
  - D8 The new module is `src/secret-refs`, not `src/secrets`, because `.gitignore` ignores every
    directory named `secrets` [V: `.gitignore`].
  - D9 Without tables, the withholding rules are still built, so percentage cards work. They are null
    only when the rules themselves cannot be built [U: decision].
  - D10 The store arguments are constants in `limits.ts`: 1 000 ms, 262 144 and 1 048 576 bytes
    [U: decision].
  - D11 A secrets directory inside this repository is refused, whatever its name [V: decision, owner
    chose].
- Plan phase: the design decisions D1–D14 of `T032-plan.md` are numbered separately from this list. Its D14
  settles two demo cases that the SPEC leaves open [U: decision].
- Tests use synthetic secrets and temporary files only, never real credentials or data.
- Out of scope: building the baseline from stored data, TLS, and any proxy, VPN or service manager
  setup [V: SPEC § Out of scope].
