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
- **Phase and state:** spec phase done; waits at the spec gate.
- **Done:** § Startup has the flag in the command table, the check of the start, W36 and W45 amended, W104 to W106 and
  examples Y11 to Y13. The push command's SPEC and ADR 0017 refer to it. Commit `T063: hand-off spec`.
- **Next step:** after approval of the spec, the tests phase: change the tests of W36 and W45 so that they start the
  entry files with the flag and expect the new script texts, and add tests for W104 to W106. PE2 and PE6 in
  `src/push-command/` are the pattern.
- **Failing checks:** none known; no check was run beyond the commit hooks, because only documents changed.
- **Files changed:** `src/planner-web/SPEC.md`, `src/planner-web/CLAUDE.md`, `src/push-command/SPEC.md`,
  `docs/adr/0017-actual-process-limits.md`, `docs/STATUS.md`, this file.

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
