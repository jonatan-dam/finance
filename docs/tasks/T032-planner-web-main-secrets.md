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
- **Phase and state:** implement phase, blocked by the test dispute below. Steps 1–3 of the 7 in
  `docs/tasks/T032-plan.md` are done; steps 4–7 (everything in planner-web) are not started.
- TEST-DISPUTE: `src/secret-refs/secret-refs.properties.test.ts` > invariant: file modes > a file gives its
  value exactly when no bit of 0027 is set (and its owner may read it): the test cannot pass for a user
  other than root, whatever the implementation does. It generates modes without write permission for the
  owner, such as `0o400`, and then writes the same file again. `writeWithMode` writes before it changes the
  mode, so its `writeFileSync` fails with `EACCES` [V: stack trace, run 2026-12-16]. The SPEC rule is not in
  question. Possible repair: remove the file, or set its mode to `0o600`, before each new write.
- **Done:** `T032: add the optional access_link_file config field` (step 1), `T032: write and remove the
  private access link file` (step 2), `T032: resolve named secret references` (step 3).
- **Next step:** the tests phase repairs the disputed test only; no `index.ts` or `types.ts` needs a change.
  Then the implement phase goes on with plan step 4 (`limits.ts`, `run.ts`).
- **Not checked:** the bodies of the planner-web startup tests have still never run past the missing files,
  so more disputes are possible. Their expected values come from the SPECs.
- **Failing checks:** `vitest run src/config src/store src/secret-refs`: 2 failed, 1801 passed. One is the
  disputed test. The other is SR1 "who imports it", which needs `run.ts` (step 4). The planner-web startup
  tests still fail, since steps 4–7 are not done. Type check and lint pass. `biome ci` checked 328 files
  without a finding, but reported that it may not read `.mcp.json`, a placeholder that the command sandbox
  makes; whether `pnpm check` passes inside the sandbox despite that is [?]. `pnpm check` was not run.
- **Files changed:** `src/config/schema.ts`, `config/example.json`, `src/store/access-link-file.ts`,
  `src/store/index.ts`, `src/secret-refs/directory.ts`, `src/secret-refs/read.ts`,
  `src/secret-refs/messages.ts`, `src/secret-refs/index.ts`, `docs/STATUS.md`, this file.
- SPEC-QUESTION: § Demo gives no message for a source file without the synthetic marker. The test wants the
  result 1 and some line with the prefix `finance: `; the plan's D14 proposes a text.
- Not tested: that a second stop signal ends the process at once (no reliable moment to send it).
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
