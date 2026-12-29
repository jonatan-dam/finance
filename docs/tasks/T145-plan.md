# Plan: T145 Backup command: name the loan balances and investment entries after a restore

Source: `src/backup-command/SPEC.md` § Output of a restore, § Acceptance criteria › Lines about entered data after a restore (T145), and
§ Invariants (T145). Approved tests, frozen: `src/backup-command/restore.entered-data.test.ts`, and the changed lines in the files that the
SPEC section lists.

State at plan time [V] (local run, 2026-12-29): 29 tests in 10 files fail. 20 of them, in 8 files, are in `src/backup-command`. The other 9
are B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). The failures of RP4, RP5, RP7 and RP10 that were
read differ from what is expected only by the two missing lines.

## Steps (at most 7)
1. Add the two lines: `src/backup-command/output.ts`. Done when `pnpm exec vitest run src/backup-command` is green.
   - In the list that `restoredLines` returns, put the two strings right after `"- Scenarios: changes since then are gone.",` and before
     `"Next steps, in this order, ..."`. Loan balances first, then investments.
   - Copy both texts from the block in § Output of a restore, without any change. Each is one plain string and one element of the list, so
     that `command.ts` calls `out` once for each.
   - Change no other line, no parameter and no doc comment: the comment of `restoredLines` ("Only the size is not fixed") stays true.
   - `command.ts` needs no change: it writes every element of the list.
2. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff --stat 740b3c0` (the tests hand-off commit) that under `src`, `tests` and `fixtures` only
     `src/backup-command/output.ts` has changed.

## Files to touch
- `src/backup-command/output.ts`: two strings in `restoredLines`.
- `docs/tasks/T145-restore-names-entered-data.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/backup-command/command.ts`, `restore-main.ts`, `types.ts` and `index.ts`, the module's `CLAUDE.md` (the spec phase added the
rule), every SPEC, test, helper and fixture, and `src/store`, `src/loans` and `src/investments`.

## Acceptance criteria
- [ ] RN1 Exactly 14 lines in the order of the SPEC: met by step 1, checked by `src/backup-command/restore.entered-data.test.ts`, and by BR5 in
      `src/backup-command/restore.run.test.ts`.
- [ ] RN2 Lines 2 to 14 are the same for the three stores: met by step 1 (fixed strings, no condition), checked by
      `src/backup-command/restore.entered-data.test.ts`.
- [ ] RN3 No line holds a marker of the entered data or of the loan: met by step 1 (nothing is read from the store), checked by the same file.
- [ ] RN4 `restore-main.ts` gives the 14 lines, an empty stderr and code 0 for E29: met by step 1, checked by RP12 (E29) and RP4 in
      `src/backup-command/restore-entry.start.test.ts`.
- [ ] RN5 E18 and E17 give nothing on `out`, with their line and exit code unchanged: kept by step 1 (`restoredLines` is used only after a
      successful restore), checked by `src/backup-command/restore.examples.test.ts` and RP5 in
      `src/backup-command/restore-entry.start.test.ts`.

## Risks
- Security, data in the output: a line that depended on the store could show what the user of the app entered. So both lines are fixed
  strings, without a template, a count or a condition. RN2 and RN3 check it.
- A typing difference from the SPEC, for example "older entry" in the line about loans, which says "older balance". The tests hold both texts
  in full, so it fails at once.
- RP7 starts real processes and ends them at moments spread over a command, so its result can depend on the load of the machine [L]. If it
  fails after step 1, compare the output first; a difference in the lines is a fault in the code, not in the timing.
- The check by hand of the restore still says 12 lines in row R3 of the table in the task file of T122. This task does not change that file;
  the SPEC and § Before first use of this task say that 14 hold.

## Open questions
None

## Check commands
- `pnpm check:fast` after step 1; `pnpm exec vitest run src/backup-command` for this module only.
- `pnpm check` before `/end-session`.
