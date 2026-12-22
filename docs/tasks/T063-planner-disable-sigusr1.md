---
id: T063
title: "Planner page: start Node.js with --disable-sigusr1"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#startup
allow_deps: true
paths: []
created: 2026-12-22
---
## Goal
Start the planner page with `--disable-sigusr1`, so that another process of the same user cannot open the Node.js
inspector in it by sending SIGUSR1 (ADR 0017). The page's process holds the store key, and the library's process during
a push runs as the same user. The scripts `finance:web` and `finance:demo` get the flag, and a test shows that SIGUSR1
opens no inspector in the running page. This is needed before first use of the push command.

The spec phase updates §Startup of `src/planner-web/SPEC.md` (the command table, W36, W45 and the note on starting `node`
directly) and the notes on this follow-up in `src/push-command/SPEC.md`, decides whether the entry files refuse to start
without the flag, and stops at the spec gate.

Not in this task:
- Checking for `--inspect` and similar options, or for `NODE_OPTIONS` that turn the inspector on.
- Other Node.js commands of the repository, such as `build:client` and `facts:due`, which hold no secrets.
- A service file or other installation files.
- Moving the resolve hook or signal handling of the entry files to a shared file.

## Acceptance criteria (copied from the approved SPEC section)
From `src/planner-web/SPEC.md` § Acceptance criteria, Startup. Tests run the entry files as child processes.

- [ ] W36 (amended by T063) The command itself, run as a child process with `--disable-sigusr1`, a valid
      setup and a link file, starts from another working directory, stops on `SIGTERM` and on `SIGINT` with
      exit code 0, and exits with code 1 when `FINANCE_CONFIG` is not set.
- [ ] W45 (amended by T063; only the changed part) `package.json` has the two commands exactly as in the table of
      § Startup, with `--disable-sigusr1`, and no new dependency. The demo's entry file, run as a child process with
      the flag, works as before.
- [ ] W104 `main.ts` with the valid setup and a link file, but without `--disable-sigusr1`, gives exit code 1,
      an empty stdout, and on stderr exactly the line `finance: start Node.js with --disable-sigusr1`. There
      is then no link file and no store file. The same holds with the flag only in `NODE_OPTIONS`. Without
      `FINANCE_CONFIG` the output is the same, so this check comes first.
- [ ] W105 `demo-main.ts` without the flag, and with the flag only in `NODE_OPTIONS`, gives the same exit code
      and output as in W104, and its temporary root stays empty.
- [ ] W106 While the page of `main.ts` runs with the flag, SIGUSR1 opens no inspector: stderr has no `Debugger
      listening`, and the process listens on the page's port only. The page still answers a request after
      it, and SIGTERM then ends it with exit code 0. The same check on a small test program without the flag
      does see an inspector, so the test can fail. Both use a free inspector port, so that tests at the same
      time do not disturb each other.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests phase blocked by the runner's path check, not by the tests, which are written and proven.
- SCOPE: the runner compares the branch with the commit where the tests phase started. The owner's commit
  `T063: start the planner scripts with --disable-sigusr1` is after that commit, so its `package.json` change counts as
  the test-writer's and every tests session is refused. Undoing the change makes the W45 script test, and so the proof,
  fail. The test-writer may not change `package.json`, the runner or its state.
- **Done:** three commits `T063: hand-off tests`. The last two sessions changed no test, only repeated the proof and
  checks. No stubs were needed, because the public API does not change. Test files:
  - `src/planner-web/planner-web.startup-flag.test.ts` (new): W104, W105 and W106, Y11 to Y13. Also from § Startup: the
    flag after the program does not count, and a copy of the entry file alone gives the same output.
  - `src/planner-web/planner-web.startup-command.test.ts` (changed): W36 and the demo's entry file of W45, now started
    with the flag. Its helper code moved to the helper below.
  - `src/planner-web/planner-web.demo.test.ts` (changed): W45, only the two expected script texts.
  - `tests/helpers/planner-entry.ts` (new): runs the entry files as child processes.
- **Proof:** `Proof: 28 tests in 3 files pass with the throwaway implementation. Shown to fail: 9 on the stubs, 8 on 12
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 11.`
- The W45 test of the two script texts is one of the names that existed before, so the proof did not show that it can
  fail. It did fail before the scripts were changed, and passes now.
- **Next step:** the owner decides whether to go to the gate with `pnpm task unblock T063 '[tests]'`, then
  `pnpm task next`, which asks for the approval [L, read in the runner's code, not run]. This skips the runner's own
  repeat of its checks for this phase. They were run by hand in the last session, from the same start commit: the proof,
  `pnpm typecheck` and `pnpm fixtures:check` pass, and `package.json` is the only file outside the allowed paths.
  `pnpm task unblock T063 tests` does not help: it keeps the start commit. After the gate: the plan and implement
  phases, for the check of the start in `main.ts` and `demo-main.ts`. `package.json` needs no further change.
- **Failing checks:** the runner's path check, as above. The session before the last ran all tests: 18 of 8208 fail. 9
  are the tests of W104 and W105, as intended until the implementation. 9 are tests of B11 and B14, which fail in the AI
  sandbox only. It also ran all other steps of `pnpm check`, each on its own, and they passed.
- **Files changed:** the four files above, `package.json` (by the owner), `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor were inferred from the title and the follow-up notes of T062, not asked [U].
- Both scripts get the flag. The demo holds only a random key and synthetic data, but the two entry files are kept
  alike [U].
- The approved tests for W36 and W45 start the entry files, and W45 checks the exact script text. They follow the changed
  SPEC in the tests phase, not during implementation [U].

Spec phase (2026-12-22):
- `main.ts` and `demo-main.ts` both refuse to start (exit 1) without the flag in `process.execArgv`, before anything
  else. A service that runs `node` directly has to add the flag [U: decision, owner].
- The flag in `NODE_OPTIONS` alone is refused, as in the push command. It does stop SIGUSR1 from opening the inspector,
  but it is not in `process.execArgv` [L, tried on Node.js 26.13.1 with a small program].
- The message has the page's own prefix: `finance: start Node.js with --disable-sigusr1` [U: decision].
- W106 sends SIGUSR1 only to the page of `main.ts`. For the demo, W45 and W105 show that it has the flag [U: decision].
- ADR 0017 is amended with one sentence; no new ADR. 3 new and 2 amended criteria, so no split.
- No new public fact, config option or dependency.

Tests phase (2026-12-22):
- The W45 script test keeps its exact check with the new texts, instead of leaving the scripts to the review as T062 did,
  because it is an approved test and the criterion says "exactly" [U: decision].
- W106 waits at least 1 s after SIGUSR1, and at least five times as long as the program without the flag needed to open
  its inspector in the same test, as in PE6 [U: decision]. It passed 6 times in a row [L].
- With the flag, Node.js does not run a SIGUSR1 handler of the program either [L, tried on Node.js 26.13.1]. The faults
  for W106 therefore open an inspector or one more port at the start, not on the signal.
