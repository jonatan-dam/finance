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
- **Phase and state:** tests phase (reopened): all tests are written. P1 and P2 of `docs/tasks/T032-plan.md`
  are resolved: the planner-web tests exist, and the two scripts are in `package.json`. The dispute about
  `planner-web.exports.test.ts` is settled by the amendment of W1 below. No implementation code exists.
- **Next step:** the tests gate, then the plan phase checks the plan against the new tests.
- **Not checked, for the gate and the implementer:** the bodies of the new tests have never run past the
  missing files. Expected page values and planner errors (W43) come from the SPECs, not from a run. If one
  contradicts the SPEC, dispute it.
- **Done in the reopened tests phase** (planner-web; helper `tests/helpers/startup.ts`, which loads `run.ts`
  and `demo.ts` by path and throws "not implemented" while they are missing; it also checks W39 and the
  stdout invariant on the output of every run):
  - `planner-web.exports.test.ts`: W1 amended. The "no main.ts yet" test is gone, the import rule has the
    startup exceptions, and `process` and the clock are allowed in the entry files only. Two tests fail: who
    imports the startup files, and the four new constants.
  - `planner-web.startup.test.ts`: W33, W34, W35, W44, Y1, Y10. Fails: no `run.ts`.
  - `planner-web.startup-errors.test.ts`: W37–W40, Y2–Y8, step order, the startup invariants. Fails: same.
  - `planner-web.startup-link.test.ts`: W41, W42. Fails: same.
  - `planner-web.startup-tables.test.ts`: W43, Y9. Fails: same.
  - `planner-web.startup-store.test.ts`: constants, key overwritten, pinned source, stop order. Fails: same.
  - `planner-web.startup-command.test.ts`: W36, and the demo as a child process. Fails: no entry files.
  - `planner-web.demo.test.ts`: W45. Fails: no `demo.ts`; the check of the two scripts passes already.
- SPEC-QUESTION: § Demo gives no message for a source file without the synthetic marker. The test wants the
  result 1 and some line with the prefix `finance: `; the plan's D14 proposes a text.
- Not tested: that a second stop signal ends the process at once (no reliable moment to send it).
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
- **Failing checks:** `vitest run src/planner-web`: 97 failed, 647 passed; every failure is a missing file or
  constant [V: run 2026-12-16]. The earlier T032 test files fail as "not implemented" too. Three lint errors
  were fixed after that run; the body of the hand-off commit has the results of the last type check, lint,
  format and fixture checks. `pnpm check` was not run.
- **Files changed:** reopened tests phase: `tests/helpers/startup.ts`, the eight planner-web test files above,
  `docs/STATUS.md`, this file. Implement phase: this file, `docs/STATUS.md`. Plan phase: `docs/tasks/T032-plan.md`, `docs/STATUS.md`, this file. Tests phase: the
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
