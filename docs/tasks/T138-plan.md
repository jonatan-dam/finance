# Plan: T138 Investments: check the entries and compute the overview

Source: `src/investments/SPEC.md` § Entries, § Overview and § Invariants, IV1 to IV12, and the examples IN, IR, IO and IT. Approved tests, frozen: the seven
`*.test.ts` files in `src/investments`, `tests/helpers/investments.ts` and `tests/helpers/investment-lists.ts`.

State at plan time [V] (local run, 2026-12-28): 364 tests in 7 files, 356 fail on the stubs and 8 pass (all of `investments.exports.test.ts`).
`pnpm typecheck` and ESLint on `src/investments` and `tests/helpers` pass. `types.ts` already has all 14 types, as the SPEC states them.

Main idea: one function checks rules 1 to 6 for a document, and both `createInvestmentDocument` and `readInvestments` use it. So a document that the first
one makes cannot be refused by the second one, which would block the whole overview.

## Steps (at most 7)
1. Calendar date check: new file `src/investments/dates.ts`. Done when `pnpm typecheck` passes.
   - `isDay(x: unknown): x is IsoDate`: a text, `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` without the `m` flag, month 1 to 12, day within the month, Gregorian leap years,
     years `0000` to `9999`. No `Date`. The same rule as `parseDay` in `src/loans/schedule-input.ts`, which this module may not import.
   - `compareDays(a, b)`: -1, 0 or 1 by comparing the texts. With four digits for the year that is the order of the calendar.
2. Rules that both functions share: new file `src/investments/rules.ts`. Done when `pnpm typecheck` passes.
   - `MAX_AMOUNT_ORE = ore(100_000_000_000)` moves here, so that no file imports `index.ts`.
   - `isObject(x: unknown)`: not null and not an array. `hasExactKeys(object, keys)`: the number of own keys, and `Object.hasOwn` for each.
   - `normaliseText(x)`: a text becomes `x.normalize("NFC").trim()`; anything else is returned as it is, so that the check below refuses it.
   - `isStoredText(x: unknown)`: a text, equal to its own `trim()`, 1 to 100 code units, `isWellFormed()`, and none of the characters of § Text rule. Write
     them as `\u` escapes.
   - `invalidField(document)`: rules 1 to 6 in the order of the table; the field of the first failure, or null. It switches on `kind`. The helpers it calls take
     `unknown`, because the values are not checked yet. Amounts: `isMoney` (it refuses −0), from 1 for a movement, from 0 for an opening and a value.
3. Entries: new file `src/investments/entries.ts`; `src/investments/index.ts` exports from it. Done when the four files `entries.new`, `entries.stored`,
   `entries.arguments` and `investments.exports` are green, except the one test of `entries.arguments` that calls `investmentOverview`.
   - `createInvestmentDocument`, thrown errors first: `today` with `isDay`; `draft` is an object with one of the four kinds, by `===` in a `switch` and never by a
     lookup in an object; `fund`, `opening` or `movement` is null or an object. Fixed messages, without a value.
   - Then it builds the document as a new object with exactly the keys of the type, names and groups through `normaliseText`. Then `invalidField`, then
     rule 7 (`day` after `today`), rule 8 (`unknown-fund`) and rule 9 (`name-taken`), on that new document.
   - Rule 8 is for every draft with a `fundId`, also null for a fund, but not for null for a movement. Rule 9 compares with the name of each other fund in `current`
     after `normaliseText`, because a stored name may have another Unicode form.
   - `readInvestments`: `TypeError` unless `Array.isArray`. One pass with `for…of`, which also meets a hole in the array. For each document: an object, exact keys for its
     `kind` (also inside the content), `version` 1, `invalidField`, and its fund was added earlier. The first failure returns `{ kind: "stored-invalid" }`.
   - What counts: a `Map` for each kind, with null for a withdrawal. `Map.set` on a key that is there keeps its place, and that is the order in which ids were
     first added. Never `delete` a key: that would lose the place. The keys of the fund map are also the funds that were added earlier.
   - Result: funds with content, in the order of the map; movements put with their fund in one pass, then a stable sort by day; values sorted by day. New objects only.
4. The figures of one fund: new file `src/investments/overview.ts`, and `investmentOverview` exported by `index.ts`. Done when `overview.fund.test.ts` is green, which
   also needs the total and the shares of step 5; until then `pnpm typecheck` passes.
   - Counted movements: all without an opening, else those of a day after it; `coveredByOpening` is the number of the others.
   - Value: the last of `values`. Later movements: the counted ones after its day. `outdated`: there is a later one, or the opening is of a later day.
   - Gain: the four reasons in the order of the table, else value + received − paid in, over the counted movements up to and including the day of the value.
   - All sums with `add`, `subtract` and `sum` of core. Its `RangeError` is not caught.
5. Total, shares and groups: `src/investments/overview.ts`. Done when all 364 tests of the module are green and `pnpm check:fast` passes.
   - One helper makes a `PartialSum` from funds and a figure; `amount` is null when no fund has it. It serves `paidIn`, `value`, `gain` and the groups.
   - Shares: when the total value is null or 0, only reasons. Else `allocateByWeights` of 10 000 (a named constant) once over all funds, with weight 0 for a fund without
     a value; that fund still gets `no-value`. A weight of 0 never gets a hundredth and does not change the others [V] (`src/core/allocation.ts`).
   - Groups: a `Map` with the group or null as key, in the order of the first fund. The share is the sum of the known shares of its funds, never rounded on its own.
   - `valueDays`: first and last day of the known values that are not 0. `outdated`: ids in the order of the funds.
6. Full check: no further files. Done when every part of `pnpm check` passes, except what fails in the AI sandbox only (see Risks).
   - `index.ts` holds only named exports: no stub, no `eslint-disable`, no star export.
   - Confirm with `git diff` that this phase changed no test, helper, SPEC, `src/core` or `package.json`.

## Files to touch
- `src/investments/dates.ts` (new): the date check and the order of days.
- `src/investments/rules.ts` (new): the limit, the text rule and rules 1 to 6.
- `src/investments/entries.ts` (new): `createInvestmentDocument` and `readInvestments`.
- `src/investments/overview.ts` (new): `investmentOverview`.
- `src/investments/index.ts`: named exports in place of the stubs.
- `docs/tasks/T138-investments-entries-overview.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `types.ts`, `SPEC.md` and `CLAUDE.md` of the module, every other module, and every test file and helper.

## Acceptance criteria
- [ ] IV1 Exports, signatures and imports; no clock, no chance, no float: met by steps 1 to 5, checked by `src/investments/investments.exports.test.ts` and
      `pnpm typecheck`.
- [ ] IV2 New entry, IN1 to IN8, exactly the keys of the type: met by steps 2 and 3, checked by `src/investments/entries.new.test.ts`.
- [ ] IV3 Refusals, IN9 to IN20, in the order of the table: met by steps 1 to 3, checked by `src/investments/entries.new.test.ts`.
- [ ] IV4 Which entry counts, IR1 to IR9, in the stated order: met by step 3, checked by `src/investments/entries.stored.test.ts`.
- [ ] IV5 Stored documents that are not valid, IR10: met by steps 2 and 3, checked by `src/investments/entries.stored.test.ts`.
- [ ] IV6 One fund, IO1 to IO7: met by steps 4 and 5, checked by `src/investments/overview.fund.test.ts`.
- [ ] IV7 One fund with an opening, IO8 to IO12: met by steps 4 and 5, checked by `src/investments/overview.fund.test.ts`.
- [ ] IV8 One fund with something missing, IO13 to IO16: met by steps 4 and 5, checked by `src/investments/overview.fund.test.ts`.
- [ ] IV9 Total, IT1 to IT6: met by step 5, checked by `src/investments/overview.total.test.ts`.
- [ ] IV10 Shares and groups, IT1 to IT6: met by step 5, checked by `src/investments/overview.total.test.ts`.
- [ ] IV11 Thrown errors without values; no argument changed; frozen ones accepted: met by steps 3 to 5, checked by `src/investments/entries.arguments.test.ts`.
- [ ] IV12 Every invariant of the SPEC: met by steps 1 to 5, checked by `src/investments/investments.properties.test.ts`.

## Risks
- A document that is made but refused later would block the whole overview, and nothing can delete it. So rules 1 to 6 exist once (step 2), and run on the document that is
  returned, not on the draft. IV12 tests it, also through JSON.
- Text order: NFC first, then `trim`, then the length and the characters. Another order accepts or refuses other texts. IV2 and IV3 test the ends.
- The place of an id: a withdrawal stays in the map as null. A `delete`, or a filter before the last document is read, would move the id. IV4 and IV12 test it.
- Later movements and those covered by the opening are easy to mix up: take the later ones from the counted movements only. IV7 tests it.
- A figure that is missing must not become 0: the weight 0 of step 5 is used for the division only and never shown. IV8 and IV10 test it.
- The source test refuses some names as identifiers in this module, among them `Date`, `process`, `random` and `round`, and any number with decimals. Use other names.
- Privacy: a `TypeError` has a fixed text, and an error result has no key but `kind` and `field`.
- The name of a stored fund in another Unicode form (step 3, rule 9): "the same when these results are equal" is read as the text rule on both names. No test decides it, and the app itself
  only stores NFC. [L]
- The tests phase noted 361 tests; the run gives 364. No test file changed since, so the note is likely a wrong count [L]. The implementer reports the number from the run.
- No new dependency, no fact, no rate or tax value. The limit is the technical one of § Limits.
- Only in the AI sandbox [L] (earlier plans, not run for this plan): `format:check` reports an empty placeholder file, and B11 and B14 of `src/actual-sync`
  fail. Never stage a placeholder; add files by name.

## Open questions
None

## Check commands
- `pnpm typecheck` after steps 1, 2 and 4.
- After step 3: `pnpm exec vitest run src/investments/entries src/investments/investments.exports`.
- After step 5: `pnpm exec vitest run src/investments`, then `pnpm check:fast`. Before that, `pnpm check:fast` and so the Stop hook fail: do steps 1 to 5 in one session.
- `pnpm check` before `/end-session`. It stops at the first part that fails; then run the later parts too, and report each result.
