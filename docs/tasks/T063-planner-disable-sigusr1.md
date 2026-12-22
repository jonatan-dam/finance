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
(filled at the spec gate)

## Progress / hand-off (written by /end-session)
Not started.

## Decisions and assumptions (with labels)
- Module, type, risk and spec anchor were inferred from the title and the follow-up notes of T062, not asked [U].
- Both scripts get the flag. The demo holds only a random key and synthetic data, but the two entry files are kept
  alike [U].
- Open for the spec phase: whether `main.ts` and `demo-main.ts` refuse to start (exit 1) without the flag in
  `process.execArgv`, as `src/push-command/main.ts` does. Suggested: yes for `main.ts`, because a service manager can run
  `node` directly and would otherwise lose the protection without notice [U].
- The approved tests for W36 and W45 start the entry files, and W45 checks the exact script text. They follow the changed
  SPEC in the tests phase, not during implementation [U].
