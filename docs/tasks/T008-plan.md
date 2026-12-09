# Plan: T008 Enable erasableSyntaxOnly and refresh STATUS

## Steps (at most 7)
1. Set the flag: `tsconfig.json`. Add `"erasableSyntaxOnly": true` to `compilerOptions`, for example
   next to `verbatimModuleSyntax` and `isolatedModules`. Change nothing else in the file. Done when
   `git diff tsconfig.json` shows exactly one added line, plus a trailing comma on the line before it
   if the new line goes last.
2. Check the type check and the entry: no file changes. Run `pnpm typecheck` and `pnpm -s facts:due`.
   Done when both exit 0. `facts:due` exits 0 even when facts are due; only load issues (1) or a bad
   `FACTS_TODAY` (2) fail it. If `typecheck` reports TS1294 (syntax not allowed under
   `erasableSyntaxOnly`), stop and record it in Progress. Rewriting code is outside this chore's
   `paths:`.
3. Refresh `docs/STATUS.md`: in "Current task", T008 is in progress or done (as at hand-off), and
   the merged list still covers T001 (#8), T002 (#11), the runner hardening (#12), the `facts:due`
   switch (#13) and the T008 task file (#14). Keep "Next 3 tasks" (T003, T004, the config server
   URL/key test task), "Waiting on the owner", "Assumptions to watch" and "Upcoming fact triggers"
   as they are unless something has changed. Add one open item: reword `src/facts/SPEC.md`
   (facts:due) and the header comment in `src/facts/due.ts`, which still name the removed script,
   at the next spec gate for `src/facts` [L]. Set "Last updated" to the session date. Done when
   `wc -l docs/STATUS.md` is at most 60 and the text names nothing about the owner.
4. Full gate: run `pnpm check`, then `git status` / `git diff --name-only main...HEAD`. Done when
   `pnpm check` exits 0 (including `format:check` on `tsconfig.json` and `public:check`) and the only
   changed files are `tsconfig.json`, `docs/STATUS.md` and the T008 task/plan files.

## Files to touch
- `tsconfig.json`: one new `compilerOptions` entry, `"erasableSyntaxOnly": true`.
- `docs/STATUS.md`: refresh (the role may write it, and the task asks for it; it is not in the chore's
  `paths:`).
- `docs/tasks/T008-erasable-syntax-status.md`: Progress only, written by `/end-session`.

## Acceptance criteria
- [ ] `tsconfig.json` has `"erasableSyntaxOnly": true` in `compilerOptions`; no other change: met by
  step 1, checked by `git diff tsconfig.json`.
- [ ] `pnpm typecheck` and `pnpm -s facts:due` pass: met by step 2, checked by both commands (exit 0).
- [ ] `docs/STATUS.md` reflects the merged work and open items, at most 60 lines: met by step 3,
  checked by reading it and `wc -l docs/STATUS.md`.
- [ ] `pnpm check` passes: met by step 4, checked by `pnpm check`.
- [ ] Nothing under `scripts/`, `.github/` or `.claude/` changes: met by step 4, checked by
  `git diff --name-only main...HEAD` (and the guard hook).

## Risks
- The flag rejects existing code (enums, namespaces, parameter properties): the task file records
  that `tsc --erasableSyntaxOnly` passed on 2026-12-09 [V], and a grep of `src/` for `enum`,
  `namespace` and parameter properties found none on the same day [V]. If code merged since then
  fails, stop and open a follow-up task; do not edit code in this chore.
- TypeScript version: the installed version is 6.0.3 [V]. The flag exists from 5.8 on [L], so no
  dependency change is needed.
- `tests/**` and `vitest.config.ts` are also covered by the tsconfig and so by the flag. Approved tests
  are frozen; if one fails the flag, stop and report it rather than edit it [L], since none are
  expected to.
- STATUS line budget: the file has 58 lines now [V]. Adding the open item means making another line
  shorter or merging two (for example, the two Dependabot lines under "Waiting on the owner").
- `docs/STATUS.md` is outside the chore's `paths:`, but the goal and an acceptance criterion require
  it, and the mechanic role may write it. Recorded here so the plan gate can confirm it.
- Public repository: STATUS text stays generic (no owner banks, loans, dates or hosts).

## Check commands
- `pnpm check:fast` after step 1; `pnpm typecheck` and `pnpm -s facts:due` in step 2; `pnpm check`
  before `/end-session`.
