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

- **Phase and state:** plan done; waiting at the plan gate.
- **Done:** `docs/tasks/T008-plan.md` (4 steps), committed as "T008: hand-off plan".
- **Next step:** after the plan gate passes, a mechanic session runs the plan from step 1 (add the flag
  to `tsconfig.json`).
- **Failing checks:** none run (this session made only plan and doc changes).
- **Files changed:** `docs/tasks/T008-plan.md`, `docs/tasks/T008-erasable-syntax-status.md`,
  `docs/STATUS.md`.
- SCOPE: `docs/STATUS.md` is not in this chore's `paths:`, but the goal and an acceptance criterion
  require it. The plan assumes the mechanic role may write it; the gate should confirm.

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
