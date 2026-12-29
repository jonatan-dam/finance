# Plan: T140 Investments: read a file with entries

Source: `src/investments/SPEC.md` § File and § Invariants › File, IF1 to IF12, and the examples FF, FU, FM and FV. Approved tests, frozen: the five `file.*.test.ts` files and
`investments.exports.test.ts` in `src/investments`, `tests/helpers/investment-files.ts` and `tests/helpers/investment-file-lists.ts`.

State at plan time [V] (local run, 2026-12-28): 618 tests in the 12 files of the module; 252 in the five `file.*` files fail on the stub and 366 pass. `pnpm typecheck` and ESLint on
`src/investments` and `tests/helpers` pass. `types.ts` already has the three types of § File.

Main idea: three stages, each in its own file. Bytes become numbered lines; a line becomes a parsed row or a rule (1 to 7, no stored data needed); the rows are then compared with the stored
documents (rules 8 to 11). Only when no row is wrong are ids asked for and documents made, and these go through `createInvestmentDocument`. The rules of T138 stay in one place.

## Steps (at most 7)
1. Form of the file: new file `src/investments/file-form.ts`; `export` added to three helpers in `src/investments/rules.ts`. Done when `pnpm typecheck` passes.
   - `rules.ts`: `isStoredText`, `isId` and `isAmount` get the keyword `export` and nothing else changes. They stay internal: `index.ts` does not export them.
   - `MAX_FILE_BYTES` and `MAX_FILE_ROWS` move here from `index.ts`, so that no file imports `index.ts`.
   - `fileRows(bytes)` gives the rows as `{ row, text }`, or the error of rules 1 to 5 in the order of the table: number of bytes; `TextDecoder("utf-8", { fatal: true })` with a `catch` around
     that one call only; header; no rows; too many rows.
   - The default of `TextDecoder` leaves out one byte order mark; do not set `ignoreBOM`. Lines: `split("\n")` only. Line numbers are the index + 1, empty lines included.
   - `fieldsOf(line)`: `split(";")`, then `trim` on each field. The header has exactly the four names. An empty line is one whose fields are all `""`.
2. Rules 1 to 7 for one row: new file `src/investments/file-row.ts`. Done when `pnpm typecheck` passes.
   - `parseRow(text, today)` gives `{ name, kind, day, amount }` or the first `InvestmentRowRule` that is broken, in the order of the table. `amount` is null only for an `opening`.
   - `name` is `normaliseText` of the field, checked with `isStoredText`. The kind is compared with `===` or in a `switch`, never by a lookup in an object. Day: `isDay`, then `compareDays` with `today`.
   - Amount: `""` is null for an `opening` and wrong for every other kind. Else the pattern `^[0-9]{1,12}([.,][0-9]{1,2})?$` without flags, then `parseMoney` with the comma made a point, then
     `isAmount` from 0 for an `opening` or `value` and from 1 for a movement.
3. What is stored: new file `src/investments/file-stored.ts`. Done when `pnpm typecheck` passes.
   - Input: the documents that `readInvestments` accepted, and its result. **What counts comes only from that result**; the documents are read only for what was there before.
   - Funds: a map from `normaliseText(name)` to the ids of the counting funds with that name, and a set of the names of all `fund` documents with content, also through `normaliseText`.
   - Openings and values: `entryState(fundId, row)` gives `"stored"`, `"corrected"`, `"differs"` or `"new"`, by the four points of § Entries that are stored already, in that order. Older documents
     with null as content are withdrawals and have no content; an opening with `paidIn` null does have content.
   - Movements: for each content (fund, type, day, amount) the set of `movementId`s with a document that has it, and `c`, the number of counting movements with it. `h` is the size of the set − `c`.
   - Used ids: every `fundId` of a `fund` document and every `movementId`, also of documents that hold null.
   - Build the maps once per call; no search through all documents for each row.
4. Rules 8 to 11 for all rows: new file `src/investments/file.ts`, first part. Done when `pnpm typecheck` passes.
   - For each row by line number: `parseRow`; then the fund by its name: one counting fund, `ambiguous-fund`, `former-fund`, or a new fund. Then `repeated`, then `differs-from-stored`.
   - `repeated`: a set of keys, filled by every `opening` and `value` that meets rules 1 to 9, also when that row then breaks rule 10 or 11. The key uses the name after the text rule, which stands for
     exactly one fund here, new ones included. Put the name last in the key (see Risks).
   - Movements: count the rows of each content in the order of the file. The first `c` are `stored`, the next `h` are `corrected`, the rest are new. A row of a new fund is always new.
   - Collect all wrong rows. If there is one, return `rows`, before `newId` is called.
5. Result and thrown errors: `src/investments/file.ts`, second part; `src/investments/index.ts` exports `readInvestmentFile` from it and the two constants from `file-form.ts`. Done when all 618 tests
   of the module are green and `pnpm check:fast` passes.
   - Arguments first, before any rule: `instanceof Uint8Array`, `Array.isArray`, `isDay`, `typeof newId`. Each is a `TypeError` with a fixed text.
   - Order after that: `fileRows`, then `readInvestments` (`stored-invalid`), then step 4, then the documents.
   - `newId`: first once for each new fund in the order of its first row, then once for each new movement in the order of the rows. Check each id at once with `isId` and against the used ids, then add
     it to them. One set serves funds and movements. No `catch` around the call.
   - New funds go through `createInvestmentDocument` with the stored result as `current`. Then `readInvestments` once on the stored documents with the new funds at their end; the entries go through
     `createInvestmentDocument` with that as `current`. A refusal cannot happen here: throw an `Error` with a fixed text, and never leave a document out.
   - `newFunds` has the names in the documents. `skipped` is by line number.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `index.ts` holds only named re-exports: no stub, no `eslint-disable`. Its first comment no longer speaks of an interface that is still to be built.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC, `src/core` or `package.json`, and in `rules.ts` only the three keywords.

## Files to touch
- `src/investments/file-form.ts` (new): the two constants, decoding, lines, fields, and rules 1 to 5 for the whole file.
- `src/investments/file-row.ts` (new): rules 1 to 7 for a row.
- `src/investments/file-stored.ts` (new): what is stored for a name, an entry and an id.
- `src/investments/file.ts` (new): `readInvestmentFile`.
- `src/investments/rules.ts`: `export` on `isStoredText`, `isId` and `isAmount`.
- `src/investments/index.ts`: named exports in place of the stub.
- `docs/tasks/T140-investments-read-file.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `entries.ts`, `overview.ts`, `dates.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module, and every test file and helper.

## Acceptance criteria
- [ ] IF1 Exports, constants, signatures, and the import rules of IV1: met by steps 1 and 5, checked by `src/investments/investments.exports.test.ts` and `pnpm typecheck`.
- [ ] IF2 The example FF1, with 4 calls of `newId`: met by step 5, checked by `src/investments/file.whole.test.ts`.
- [ ] IF3 Form, FF2: met by steps 1 and 2, checked by `src/investments/file.whole.test.ts`.
- [ ] IF4 Files refused as a whole, FF3 to FF9, and both limits: met by steps 1 and 5, checked by `src/investments/file.whole.test.ts`.
- [ ] IF5 Wrong rows and FF10, without a call of `newId`: met by steps 2 and 4, checked by `src/investments/file.rows.test.ts`.
- [ ] IF6 Amounts: met by step 2, checked by `src/investments/file.rows.test.ts`.
- [ ] IF7 Which fund, FU1 to FU9: met by steps 3 and 4, checked by `src/investments/file.stored.test.ts`.
- [ ] IF8 The same file twice, FF11 and FF12: met by steps 3 to 5, checked by `src/investments/file.whole.test.ts`.
- [ ] IF9 Stored movements, FM1 to FM8: met by steps 3 and 4, checked by `src/investments/file.stored.test.ts`.
- [ ] IF10 Stored openings and values, FV1 to FV9: met by steps 3 and 4, checked by `src/investments/file.stored.test.ts`.
- [ ] IF11 No leak, thrown errors, no argument changed, frozen documents accepted: met by steps 1 to 5, checked by `src/investments/file.arguments.test.ts`.
- [ ] IF12 Every invariant of § Invariants › File: met by steps 1 to 5, checked by `src/investments/file.properties.test.ts`.
- [ ] IV1 to IV12 hold unchanged: met by steps 1 and 6, checked by the other tests of the module.

## Risks
- A row that is added twice or left out makes the gain wrong without a sign of it. The counting of step 3 and 4 is the part to review most closely: `c` from what counts, `h` from ids and not from
  documents (a movement that was changed and changed back is one id). IF9 and IF12 test it.
- The order of the entry rules (amount before day) differs from that of the row rules (day before amount). So a row is not judged by the error of `createInvestmentDocument`; it only makes the document.
- `repeated` is registered after rule 9 and not after rule 11. IF5 tests both sides.
- A key made of joined texts can be ambiguous. Ids, days, kinds and amounts hold no `;`, but a name can: Unicode form NFC turns U+037E into `;` [L] (known Unicode mapping, not run for this plan). So the name
  stands last in its key, and normalising comes after the line is split. Such a name is then an ordinary name by the text rule, and no rule of the SPEC refuses it.
- Unknown is not 0 and not a withdrawal: compare an opening's `paidIn` null with `===`, and never use a truth test on an amount. IF10 tests a value of 0 and an opening of 0.
- Privacy: the decoder's error and the text of a line never reach a message or a result. The error has line numbers and rules only.
- Speed: 2 000 rows and a long stored list. With the maps of step 3 a row costs no search through the documents. `createInvestmentDocument` still looks through the funds for each document,
  which is fine for these limits [L].
- The source test refuses some names as identifiers in this module, among them `Date`, `process`, `random` and `round`, and any number with decimals. Use other names.
- `rules.ts` changes although it belongs to T138: only visibility inside the module. The other way is a second copy of the text, id and amount rules, which the task's decisions rule out.
- The tests phase noted 250 tests that fail on the stubs; the run for this plan gives 252. The implementer reports the numbers from the run. The cause is not known [?], and it does not change a step.
- No new dependency, no fact, no rate or tax value. The two limits are the technical ones of § File.
- Only in the AI sandbox [L] (seen in earlier tasks, not run for this plan): `format:check` reports an empty placeholder file, and B11 and B14 of `src/actual-sync` fail. Never stage a placeholder; add
  files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1 to 4.
- After step 5: `pnpm exec vitest run src/investments`, then `pnpm check:fast`. Before that, `pnpm check:fast` and so the Stop hook fail: do steps 1 to 5 in one session.
- `pnpm check` before `/end-session`. It stops at the first part that fails; then run the later parts too, and report each result.
