# Plan: T025 Sync SPEC status lines and facts references after T023-T024

Type chore, module core (nominal), risk normal, `allow_deps: false`. Only files in `paths:` change.
Text and one code comment only. Line numbers are from commit `1ed050a`; edit by text, not by number.

## Steps (at most 7)

1. Confirm merges: `git log --oneline main | grep -E '\(#(13|59|60)\)'`. Done when all three show; the
   planner saw them on 2026-12-15 [V]: `a76ec12` (#13), `0b2e51c` T023 (#59), `e3e58df` T024 (#60).
   If #59 or #60 is missing, skip that task's lines in step 2 and record it under Decisions with [U].
2. Status lines, keeping the physical line count of each file:
   - `src/core/SPEC.md` lines 4–5:
     `T013 spec gate and merged (PR #37). Adapter output types approved at the T023 spec gate and merged`
     `(PR #59). Dates and Result: not yet specified.`
   - `src/adapters/enable-banking/SPEC.md` line 5: keep the text in parentheses; replace
     `: draft, awaiting spec gate.` with `: approved at the T023 spec gate and merged (PR #59).`
   - `src/ingest/SPEC.md` line 5:
     `"T024") approved at the T024 spec gate and merged (PR #60). Schedule is still TBD.`
   - `docs/adr/0009-deterministic-dedup-keys.md` line 3:
     `- Status: accepted (2026-12-13, owner); T024 amendment below approved at the T024 spec gate and merged (PR #60)`
   Done when `grep -n "draft, awaiting"` finds nothing in these four files and the `-U0` diff of each
   shows only its status lines.
3. `IsoDate`:
   - `src/facts/SPEC.md` § Fact schema, lines 18–21: replace the import, the doc comment and the
     declaration with
     `import type { IsoDate, Money, Rate } from "../core/index.js";`, a blank line, and
     `export type { IsoDate } from "../core/index.js";`.
   - `src/core/SPEC.md` § Adapter output types, "Re-exports" list, directly after the `src/config`
     entry: `` - `src/facts/index.ts` re-exports `IsoDate` from core; `src/facts` keeps no declaration
     of its own. `` (same indentation as its neighbours). Leave C1–C7 alone.
   Done when `grep -nE "type IsoDate =|Replaced by core" src/facts/SPEC.md` finds nothing.
4. Removed script, in `src/facts/SPEC.md`:
   - § facts:due, line 240: `The output format is fixed, because the runner and CI parse the output of`
     `` `pnpm facts:due` (`src/facts/due-main.ts`): `` followed by the unchanged format text of lines
     241–243.
   - § facts:due, lines 245–247: the entry file is `src/facts/due-main.ts`; it calls `runFactsDue` as
     described today. `package.json`, the runner and CI have used it since PR #13, which removed the
     old script.
   - § Out of scope, line 353: `` Editing `scripts/` or CI (owner-only); they have called
     `src/facts/due-main.ts` since PR #13. ``
   - § Open questions, line 359: end it with `UTC is kept, as in the output the runner and CI already
     use [L].` The question stays open.
   In `src/facts/due.ts`, lines 1–2 (header comment only):
   `// facts:due (SPEC.md § facts:due), run by src/facts/due-main.ts (pnpm facts:due). The runner and CI`
   `// parse the output lines, so their format is fixed.`
   Done when `grep -rn "facts-due" src` finds nothing and `git diff -U0 src/facts/due.ts` shows one
   hunk at lines 1–2.
5. `src/ingest/SPEC.md` § Pending to booked, step 2.1: after "The booked key is already stored" add the
   definition, for example: `The booked key is already stored, that is, a stored record's `bookedKey`
   equals it (a record's `id` is not compared): this is a duplicate, and nothing is inserted.` The rest
   of 2.1 keeps its wording; rewrap only this item. Done when the text matches `src/ingest/plan.ts:114`
   (`r.bookedKey === k.key`) and `git diff src/ingest/plan.ts` is empty.
6. `docs/STATUS.md`: remove the two "SPEC.md status line" items under "Waiting on the owner" (core and
   enable-banking; ingest) and the "Open item:" line about the removed script. Update "Current task"
   and drop the T025 entry from "Next 3 tasks". Done when `wc -l docs/STATUS.md` is at most 60.
7. Verify. Done when `pnpm check` passes, `git diff --stat main` lists only files in `paths:` plus the
   T025 task file and plan, no `*.test.ts` file is in that list, and
   `git diff --name-only main -- scripts .github .claude` prints nothing.

## Files to touch
- `src/core/SPEC.md`: status lines; one new "Re-exports" entry.
- `src/adapters/enable-banking/SPEC.md`: T023 status line.
- `src/ingest/SPEC.md`: T024 status line; step 2.1.
- `docs/adr/0009-deterministic-dedup-keys.md`: `- Status:` line.
- `src/facts/SPEC.md`: § Fact schema code block, § facts:due, Out of scope, Open questions.
- `src/facts/due.ts`: header comment.
- `docs/STATUS.md`: settled items.

## Acceptance criteria
- [ ] Merges of #59 and #60 confirmed before any edit: met by step 1, checked by its `git log` command.
- [ ] Four status lines say approved at the spec gate and merged, with PR number; "Dates and Result"
      and "Schedule is still TBD" stay: met by step 2, checked by its `grep` and `git diff -U0`.
- [ ] Facts SPEC imports and re-exports `IsoDate`, old comment gone: met by step 3, checked by its
      `grep` and by comparing with `src/facts/index.ts:4`.
- [ ] Core SPEC has one new "Re-exports" entry, C1–C7 unchanged: met by step 3, checked by
      `git diff -U0 src/core/SPEC.md`.
- [ ] No `facts-due` in `src`; output format still described; stale chore text updated; the Oslo or UTC
      question stays open: met by step 4, checked by `grep -rn "facts-due" src` and
      `git diff src/facts/SPEC.md`.
- [ ] Only the header comment of `due.ts` changes: met by step 4, checked by `git diff -U0 src/facts/due.ts`.
- [ ] Step 2.1 defines "already stored" by `bookedKey`; `plan.ts` unchanged: met by step 5, checked by
      `git diff src/ingest`.
- [ ] STATUS items removed, at most 60 lines: met by step 6, checked by `git diff docs/STATUS.md` and
      `wc -l docs/STATUS.md`.
- [ ] `pnpm check` passes and no test file changes: met by step 7.
- [ ] Nothing under `scripts/`, `.github/`, `.claude/` changes: met by step 7.

## Risks
- The task places step 2.1 in "§ Dedup", but it is in § Pending to booked. There is only one step 2.1;
  edit it there [V].
- "Approved at the spec gate" is inferred from the merges (task Decisions) [L]. Cite PR numbers, no
  gate dates.
- The runner only tests the output for "none due", and CI only runs the entry file; neither parses each
  line [V, `scripts/task.mjs:717`, `.github/workflows/ci.yml:76`]. The wording "parse" follows the task.
- The open question on how the entry runs under Node (`src/facts/SPEC.md` line 358) looks settled by
  `src/facts/due-main.ts` [L]. The task does not name it, so it stays; a possible follow-up.
- `/end-session` also writes STATUS.md: recount the lines after it.

## Check commands
- pnpm check:fast after each step; pnpm check before /end-session
