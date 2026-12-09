---
id: T008
title: Enable erasableSyntaxOnly and refresh STATUS
module: facts
type: chore
risk: normal
allow_deps: false
paths:
  - tsconfig.json
created: 2026-12-09
---
## Goal

`facts:due` now runs `src/facts/due-main.ts` on Node's native type stripping, which only accepts
TypeScript syntax that can be erased. Set `erasableSyntaxOnly` in `tsconfig.json` so the type check
rejects anything else (enums, namespaces, parameter properties) before it breaks the entry at run time.
Then bring `docs/STATUS.md` up to date.

## Acceptance criteria

- [ ] `tsconfig.json` has `"erasableSyntaxOnly": true` in `compilerOptions`; no other change to it.
- [ ] `pnpm typecheck` and `pnpm -s facts:due` pass.
- [ ] `docs/STATUS.md` reflects the merged work and open items, at most 60 lines.
- [ ] `pnpm check` passes.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes (owner-only).

## Progress / hand-off (written by /end-session)

- **Phase and state:** implement done; ready for review and merge gate.
- **Done:** "T008: enable erasableSyntaxOnly" (one line in `tsconfig.json`); "T008: refresh STATUS"
  (merged list, open item for the stale `facts:due` wording, 60 lines).
- **Next step:** review, then merge gate.
- **Failing checks:** none. `pnpm check`, `pnpm typecheck` and `pnpm -s facts:due` exit 0.
- **Files changed:** `tsconfig.json`, `docs/STATUS.md`, `docs/tasks/T008-erasable-syntax-status.md`.
- SCOPE: `docs/STATUS.md` is outside `paths:` but the task requires it; the mechanic role may write it.

## Decisions and assumptions (with labels)

- `pnpm typecheck` with `--erasableSyntaxOnly` passed on the code at 2026-12-09 [V].
- `facts:due` in package.json, the runner and CI already moved to `src/facts/due-main.ts`, and the old
  script was removed, in an owner PR [V]. Same lines as before, now sorted by `next_check` as the SPEC
  requires.
- `src/facts/SPEC.md` (facts:due) and the comment at the top of `src/facts/due.ts` still name the
  removed script as the output format to match. Reword at the next spec gate for `src/facts` [L].
- The tests for the server URL and key in the config loader (T002 follow-up) are a separate task.
- Installed TypeScript is 6.0.3 [V]. `erasableSyntaxOnly` exists from 5.8 on [L].
- `pnpm facts:due` returns 0 when facts are due; only load issues (1) or a bad `FACTS_TODAY` (2)
  fail it, per `src/facts/due.ts` [V].
