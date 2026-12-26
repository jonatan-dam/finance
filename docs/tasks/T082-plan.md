# Plan: T082 Import command: refuse to start with an unsafe Node.js environment

Spec: `src/import-command/SPEC.md` §Entry file, step 1 (IE13, IE14, E8 to E10) and `src/consent-command/SPEC.md` §Entry file,
step 1 (CC19 as amended, E8 to E10). The approved tests are frozen. The code change is the same few lines in two entry files.
No dependency, config option, fact, script, outside host or listening port is added.

## Steps (at most 7)
1. The check in the import command: `src/import-command/main.ts`. Done when `pnpm test src/import-command/entry.start.test.ts`
   passes: the 16 tests that fail now, and the 19 others.
   - Next to `NEEDED_FLAG`, a constant list with the two names in the order of the message: `NODE_TLS_REJECT_UNAUTHORIZED`,
     `NODE_DEBUG`.
   - In `main()`, right after the block for the flag and before the `error` listeners of the outputs: when `process.env` holds
     one of the names with a value other than `undefined`, call `problem` with `unset NODE_TLS_REJECT_UNAUTHORIZED and
     NODE_DEBUG` and return 1. Compare with `undefined`; a test for truth would let an empty text through.
   - The message is always the same. It never tells which variable is set and never holds a value.
   - Return as the flag check does, so step 6 of the SPEC (wait for both outputs, then `process.exit`) stays the only end.
   - A short comment says why (certificates, printed request paths) and names T082. The comment at the top of the file speaks of
     one start check; make it "checks".
   - No new import, and no import moves above the check.
2. The same check in the consent command: `src/consent-command/main.ts`. Done when
   `pnpm test src/consent-command/entry.start.test.ts` passes: the 16 tests that fail now, and the 21 others.
   - The same lines at the same place, with the `problem` of this file, which writes the prefix `finance consent: `.
   - Repeat the lines. One shared file for the start checks is outside this task, and the copy with only `main.ts` would not
     load it.
3. All checks: no new files, only fixes in the two files above. Done when the commands under Check commands pass, apart from
   B11 and B14 inside the AI sandbox, and `git diff` of this phase shows only the two entry files and the hand-off documents.

## Files to touch
- `src/import-command/main.ts`: the list of names, the check, the comment.
- `src/consent-command/main.ts`: the same.
- `docs/tasks/T082-import-refuse-unsafe-environment.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Already done in the spec phase, so not touched: both SPECs and both `CLAUDE.md` files.

## Acceptance criteria
- [ ] IE13 refused with the flag and with either variable or both, whatever the value: met by step 1, checked by
      `src/import-command/entry.start.test.ts`
- [ ] IE14 the same with an argument, without `FINANCE_CONFIG` and with only `main.ts`; without the flag only the line about the
      flag: met by step 1, checked by `src/import-command/entry.start.test.ts`
- [ ] CC19 as amended, the same for the consent command: met by step 2, checked by `src/consent-command/entry.start.test.ts`
- [ ] IE1 to IE12 and the other criteria of the consent command still hold: steps 1 to 3, checked by
      `pnpm test src/import-command` and `pnpm test src/consent-command`

## Risks
- With `NODE_DEBUG` set to `module`, `esm` or `*`, Node.js prints lines before `main.ts` runs. The app cannot prevent that; the
  SPEC says so, and the command still refuses. [L]
- Node.js reads `NODE_DEBUG` before the app does, so the check cannot undo the setting. It does not try to: it ends the command
  before a request is made. Deleting the variable and going on would be wrong. [L]
- Someone who has one of the variables set for other work gets a refusal. That is the intention, and the message says what to
  do. [U]
- The E10 tests pass before the change too. They guard the order of the two checks, so keep the flag check first. [V] (run on
  2026-12-26)
- Before the change, a full run gives 41 failures: the 32 tests above, and 9 tests of B11 and B14, which fail in the AI sandbox
  only. Any other failure after the change is new. [V] (run on 2026-12-26)
- Test helpers leave temporary directories behind. If unrelated tests fail together, look at the free inodes first
  (`df -i "$TMPDIR"`); on 2026-12-26 3 % were in use. [V]

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`.
- For one file: `pnpm test <file>`, without `--`. With `pnpm test -- <file>` the whole suite ran in the plan phase. [V] (run on
  2026-12-26)
