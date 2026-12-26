# Plan: T084 Push command: push the stored records

Spec: `src/push-command/SPEC.md` §Arguments, §Source of the records, §Order of a command (steps 3, 7 and 10 to 12), §Output and
§Exit codes (PS1 to PS11, examples D1 to D10, E3 as amended, E8 and E9). The approved tests are frozen. The change is in three
files of `src/push-command`. No dependency, config option, fact, script, outside host or listening port is added, and nothing in
`src/ingest`, `src/store` or `src/actual-sync` changes.

Steps 1 and 2 prepare the "left out" account without a change in behaviour. Step 3 turns the new source on. So there is no moment
in which an account that cannot be read is pushed with an empty list.

## Steps (at most 7)
1. The summary line of a left-out account: `src/push-command/output.ts`, and its call in `command.ts`. Done when
   `pnpm typecheck` passes and `pnpm test src/push-command/push-command.output.test.ts` still passes.
   - `summaryLines` gets one more parameter, the set of left-out account ids. For such an id it gives
     `<id>: not pushed, records not read`, at its place in config order and before it looks for an outcome or an issue.
   - `command.ts` passes an empty set for now.
   - In `outcomeLine`, correct the comment on positions: a record from the store has no file position, so its own index is used.
     The code `positions[index] ?? index` already does that.
2. A run without the left-out accounts: `src/push-command/command.ts`, `Prepared` and `runAndSave`. Done when `pnpm typecheck`
   passes and the tests that passed before still pass.
   - `Prepared` gets `leftOut: ReadonlySet<string>`, still empty here.
   - The accounts for `runPush` are the configured accounts, in config order, that are not in `leftOut`.
   - `clean` also needs `leftOut.size === 0`, so a left-out account gives 2.
   - The summary gets `leftOut`. The saves need no change: a left-out account has no outcome.
3. The stored records as the source: `src/push-command/arguments.ts` and `command.ts`. Done when `pnpm test src/push-command`
   passes completely.
   - `arguments.ts`: the usage message becomes `usage: [--preview] [--records <absolute path>]`. `CommandArguments.records` becomes
     `BaselineSource | null`; without `--records` it is null, and that is no longer refused. The other refusals and the path
     check stay.
   - `command.ts`, step 3 of the SPEC: read and check the file only when `records` is not null.
   - `command.ts`, step 7: keep the loop over the saved lists as it is, and let it end first. Then, only when `records` is null, a
     second loop over the mapped accounts in config order calls `storedRecords(store.imports, account.id)`, one after the other.
     Import it from `../ingest/index.js`; take no other value from there.
   - Records that are read go into the map of `AccountRecords` as they are (same list, same order), with empty `positions`.
   - An error, or a rejection (caught and treated as kind `storage`), adds the account to `leftOut` and writes
     `<id>: stored records not read: <kind>` to `err` at once. Use only the `kind`, never the text of an exception.
   - After the loop: when `leftOut` holds every mapped account, return 1, before the check of the stop signal. The `finally` that
     closes the store covers this return.
   - Unmapped accounts are not read. They keep `NO_RECORDS` and no saved list.
   - Update the comments at the top of `command.ts` and on `runPushCommand` (the SPEC has the new text). `PushCommandIo` and
     `index.ts` stay as they are.
4. All checks: no new files, only fixes in the three files above. Done when the commands under Check commands pass, apart from B11
   and B14 inside the AI sandbox, and the diff of this phase shows only the three files and the hand-off documents.

## Files to touch
- `src/push-command/output.ts`: the left-out line in `summaryLines`; one comment.
- `src/push-command/command.ts`: the source of the records, the left-out accounts, the exit code; comments.
- `src/push-command/arguments.ts`: `--records` is optional; the usage message.
- `docs/tasks/T084-push-stored-records.md` (Progress) and `docs/STATUS.md`: at `/end-session`.

Not touched: `main.ts`, `index.ts`, `types.ts`, `records.ts`, `limits.ts` and `package.json`. Already done in the spec phase: the
SPECs and `src/push-command/CLAUDE.md`.

## Acceptance criteria
- [ ] PS1 six index files, only the value `storedRecords` from `src/ingest`, the same exports and types: met by step 3, checked by
      `push-command.exports.test.ts`; `package.json` unchanged: checked by the diff in step 4
- [ ] PS2 no arguments and `--preview` alone are accepted, the other cases refused with the new usage message: met by step 3,
      checked by `push-command.arguments.test.ts`
- [ ] PS3 one entry per record, a second push without writes, a preview without writes: met by step 3, checked by
      `push-command.stored.test.ts`
- [ ] PS4 accounts without records, and unmapped accounts with data that is not valid: met by step 3, checked by
      `push-command.stored.test.ts`
- [ ] PS5 one source, never both: met by step 3, checked by `push-command.stored.test.ts`
- [ ] PS6 an account that cannot be read is left out, the others are pushed, exit code 2: met by steps 1 to 3, checked by
      `push-command.stored.test.ts`
- [ ] PS7 no mapped account can be read: 1 and no client: met by step 3, checked by `push-command.stored.test.ts`
- [ ] PS8 left out together with a stopped run, a stop signal or a failing saved list: met by steps 1 to 3, checked by
      `push-command.stored.test.ts`
- [ ] PS9 no marker in the output, import data unchanged: met by steps 1 and 3, checked by `push-command.stored.test.ts`
- [ ] PS10 `main.ts` with the stored records: met by step 3, checked by `push-command.entry-start.test.ts` and
      `push-command.entry-server.test.ts`
- [ ] PS11 examples D1 to D10, E3, E8 and E9: met by step 3, checked by `push-command.stored-examples.test.ts` and the two entry
      test files; `"_synthetic": true` by `pnpm fixtures:check`
- [ ] The invariants with generated stored records: met by steps 1 to 3, checked by `push-command.stored-properties.test.ts`
- [ ] PC1 to PC11 and PE1 to PE9 otherwise as before: steps 1 to 4, checked by `pnpm test src/push-command`

## Risks
- An account that cannot be read could look `done` if it reached `runPush` with an empty list, for example through the
  `?? NO_RECORDS` default. Mitigation: `leftOut` is filtered before `runPush`, and step 2 comes before step 3. PS6 and the
  property tests check it. [V] (read from the code)
- `storedRecords` returns whole ingest records, with keys, `fields` and `rawRef`. They go to `runPush` as they are, as the SPEC
  says. Nothing of them may go into a line or an error text; PS9 checks this with markers. [V]
- Reading the saved lists and the stored records in one loop would be shorter but wrong: a failing saved list must give only its
  own message (PS8).
- `src/ingest/index.ts` also loads the adapters' code. Loading makes no request, and the push command calls none of it. `main.ts`
  loads it only after the start check, so PE2 still holds. [L] (read from the imports)
- Before the change, `pnpm test src/push-command` gives 66 failures and 214 passes, and the whole suite gives 75 failures: those 66
  and 9 tests of B11 and B14, which fail in the AI sandbox only. Any other failure after the change is new. [V] (run on 2026-12-26)

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm check` before `/end-session`. After steps 1 and 2 the 66 tests above still fail.
- For one module or file: `pnpm test <path>`, without `--`. With `pnpm test -- <path>` the whole suite runs. [V] (run on
  2026-12-26)
