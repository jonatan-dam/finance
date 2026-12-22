---
id: T063
title: "Planner page: start Node.js with --disable-sigusr1"
module: planner-web
type: feature
risk: security
spec: src/planner-web/SPEC.md#startup
allow_deps: false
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
- **Phase and state:** tests phase blocked. All tests are written; the two changed scripts in `package.json` need the
  owner (SCOPE line below).
- **Done:** commit `T063: hand-off tests`. No stubs were needed, because the public API does not change. Test files:
  - `src/planner-web/planner-web.startup-flag.test.ts` (new): W104, W105 and W106, Y11 to Y13. Also from § Startup: the
    flag after the program does not count, and a copy of the entry file alone gives the same output.
  - `src/planner-web/planner-web.startup-command.test.ts` (changed): W36 and the demo's entry file of W45, now started
    with the flag. Its helper code moved to the helper below.
  - `src/planner-web/planner-web.demo.test.ts` (changed): W45, only the two expected script texts.
  - `tests/helpers/planner-entry.ts` (new): runs the entry files as child processes.
- **Proof:** for the first two files, run while the W45 script test had its old text: `Proof: 16 tests in 2 files pass
  with the throwaway implementation. Shown to fail: 9 on the stubs, 3 on 12 deliberate faults, 0 by the type check only.
  Not checked (names that existed before): 4.` With all three files as committed: `NOT PROVEN: 1 tests do not pass with
  the throwaway implementation`, which is only the W45 test of the two scripts in `package.json`.
- SCOPE: `package.json` must change two existing scripts (W45), and the workflow has no way to do that here. The proof
  cannot change `package.json`, so the correct W45 test fails in it. The runner also refuses changes to existing scripts
  after the implement phase without `allow_deps: true`. Proposal: the owner commits both lines on this branch and sets
  `allow_deps: true` in this file, although no dependency changes. The current entry files also run with the flag:
  - `"finance:web": "node --disable-sigusr1 src/planner-web/main.ts"`
  - `"finance:demo": "node --disable-sigusr1 src/planner-web/demo-main.ts"`
- **Next step:** after the owner's commit, `pnpm task unblock T063 tests`. That session runs `pnpm test:prove`, which
  should then pass for all three files [L, not run], and ends as done.
- **Failing checks:** `pnpm test:prove` as above. W104, W105 and the W45 script test fail on the current code, as
  intended. 9 tests of B11 and B14 fail in the AI sandbox only. Type check, lint and format of the changed files, and
  `pnpm fixtures:check` pass. The full `pnpm check` was not run.
- **Files changed:** the four files above, `docs/STATUS.md`, this file.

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
