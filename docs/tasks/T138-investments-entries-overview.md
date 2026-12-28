---
id: T138
title: "Investments: check the entries and compute the overview"
module: investments
type: feature
risk: money
spec: src/investments/SPEC.md#overview
allow_deps: false
depends_on: [T136]
paths: []
created: 2026-12-28
source: roadmap G12
---
## Goal
Build the first block of criteria of `src/investments/SPEC.md` (T136): § Entries and § Overview. Afterwards the module makes a checked document from what the user of the app enters, reads the stored
documents back, picks the entries that count, and computes for each fund and in total what was paid in, the value, its day, the gain or loss, and how the value is divided. All functions are
pure: the documents and today's date are arguments. The page of roadmap G12 will call them; nothing calls them yet.

In scope:
- The exports, types and error kinds that the first block names, in `src/investments/index.ts`.
- Tests with the synthetic examples of the SPEC, and a property test for each invariant of the block.

Not in this task:
- Reading a file with entries (the second block of criteria, a later task).
- The store part (T137), the page and any config field.
- Prices from outside, advice, tax on a gain, and any change to `src/core`.

## Acceptance criteria (copied from the approved SPEC section)
- [ ] IV1 Exports and imports: `src/investments/index.ts` exports the functions `createInvestmentDocument`, `readInvestments` and `investmentOverview`, the constant
      `MAX_AMOUNT_ORE`, and the types of § Entries and § Overview, with exactly those signatures, and nothing else. The module imports `src/core/index.ts` only: no
      Node built-in, no `Date`, no `Math.random`, no floating point on money.
- [ ] IV2 New entry: IN1 to IN8 give the stated documents, each with exactly the keys of its type.
- [ ] IV3 Refusals: IN9 to IN20 give the stated error, in the order of the table. An error has no key but `kind` and `field`.
- [ ] IV4 Which entry counts: IR1 to IR9 give the stated funds, openings, movements and values, in the stated order.
- [ ] IV5 Stored documents that are not valid: each case of IR10 gives exactly `{ kind: "stored-invalid" }`, also when a later document has the same key and is valid.
- [ ] IV6 One fund, with purchases, sales, payouts and later movements: IO1 to IO7 give the stated figures.
- [ ] IV7 One fund, with an opening: IO8 to IO12 give the stated figures, `coveredByOpening` included.
- [ ] IV8 One fund, with something missing: IO13 to IO16 give the stated reasons, and no 0 in place of one.
- [ ] IV9 Total: IT1 to IT6 give the stated sums, `without`, `valueDays` and `outdated`.
- [ ] IV10 Shares and groups: IT1 to IT6 give the stated shares, which add up to 10 000 for the funds and for the groups whenever the total value is above 0.
- [ ] IV11 Wrong arguments: each case of "Thrown errors" of § Entries throws a `TypeError` with a message that holds none of the values. No function changes an argument, and all
      accept frozen ones.
- [ ] IV12 Property tests (fast-check) check every invariant of the SPEC, over lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done: all 6 steps of `docs/tasks/T138-plan.md`. All 364 tests of the module pass (IV1 to IV12).
- **Done:** the functions of § Entries and § Overview. Commit: `T138: check the entries, read the stored documents, compute the overview`. Steps 1 to 5 are one commit.
- **Next step:** the review of the branch. Run `pnpm check` as one command outside the AI sandbox.
- **Failing checks:** the parts of `pnpm check` were run on their own, side by side, not as the one command.
  - `pnpm test`: 9 of 13952 tests fail, all B11 and B14 of `src/actual-sync`, which `docs/STATUS.md` lists as failing in the AI sandbox only. That module does not use this one.
  - `pnpm format:check` reports one unreadable placeholder file of the sandbox (`.mcp.json`), and nothing in the repository's own files.
  - Types, lint, tool tests (474), golden, fixtures, secrets and `public:check` pass.
- **Files changed (implement phase):** `src/investments/dates.ts`, `src/investments/rules.ts`, `src/investments/entries.ts`, `src/investments/overview.ts`, `src/investments/index.ts`,
  `docs/STATUS.md`, this file. No test, helper, SPEC, `src/core` or `package.json` changed.
- **Tests (from the tests phase):**
  - `src/investments/investments.exports.test.ts`: IV1 (exports, signatures and types, the value of the limit, imports, no clock, no chance, no float).
  - `src/investments/entries.new.test.ts`: IV2 and IV3 (IN1 to IN20, the text rule at its ends, the order of the entry rules).
  - `src/investments/entries.stored.test.ts`: IV4 and IV5 (IR1 to IR10, every key missing or extra for each kind, and what is valid at the ends of the rules).
  - `src/investments/entries.arguments.test.ts`: IV11 (thrown errors, private values in messages, frozen and unchanged arguments).
  - `src/investments/overview.fund.test.ts`: IV6, IV7 and IV8 (IO1 to IO16, and combinations that the rules decide).
  - `src/investments/overview.total.test.ts`: IV9 and IV10 (IT1 to IT6, order, days, remainders, groups).
  - `src/investments/investments.properties.test.ts`: IV12 (each invariant; every kind of case is counted).
  - `tests/helpers/investments.ts` has the builders and the examples IO1 to IO16; `tests/helpers/investment-lists.ts` has the generated lists.
- Proof, as the tests phase noted it: 361 tests in 7 files pass with the throwaway implementation. Shown to fail: 353 on the stubs, 5 on 59 deliberate faults, 3 by the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- The runs of the plan and implement phases give 364 tests, not 361. No test file changed since; why the note differs is not known.

## Decisions and assumptions (with labels)
- The spec phase has no new rules to write: it copies the criteria of the first block, and changes the SPEC only where the block is unclear or contradicts itself. [U]
- It does not need T137: the stored documents come in as a list of unknown JSON values, in the order in which they were added. [U]
- Amounts use `Money` of `src/core`, and shares use its exact helpers with the rounding that the SPEC names. No floating point. [V] (`CLAUDE.md`, ADR 0002)
- What cannot be computed is a result with a reason, never 0 and never an exception. [U]
- No package, fact or config field is needed. [U]

Decided in the spec phase, without an interview. No public signature and no expected figure changed:
- The place of an id in the order is that of its first document, also when that one has null instead of content. The SPEC said only "first added". [U]
- A valid calendar date has a year from `0000` to `9999`, as in the date check of `src/loans`. [U]
- Wrong arguments are thrown before the entry rules, and `today` is checked for every draft. An array is no object, and a missing `fund`, `opening` or `movement` is not null. `current` is not checked: it is
  always what `readInvestments` gave. [U]
- `outdated`, and `fundIds` and `without` of a group, are in the order of the funds, as the SPEC already said for `without` of the total. [U]
- The invariants about an added movement hold for a new `movementId` only: a sale that corrects a stored purchase does change what was paid in. [V] (follows from the rules of the SPEC)
- IV9 takes IT6 too, whose sums no criterion checked. [U]
- IO1 to IO16 and IT1 to IT6 were worked out again by hand from the rules, and agree with the tables. [U]
- 12 criteria, so the task is not split. [U]

Decided in the tests phase:
- The SPEC gives no type for `MAX_AMOUNT_ORE`. The stub makes it a `Money`; the tests check its value only. [U]
- An id, a day, a name or a group that is not a text is refused with the error of its rule, also when it would become a valid text (a number, or a list with one text). [L] (the types of the SPEC name a text)
- "No floating point on money" is checked in the source as: no number with decimals, and no `parseFloat`, `toFixed`, `toPrecision` or `round`. The exact figures are checked by the examples and the properties. [U]

Decided in the plan phase:
- One function checks rules 1 to 6, for a new document and for a stored one, so that a document that is made is never refused later. [U]
- `name-taken` compares both names after the text rule, also the stored one, whose Unicode form is not checked when it is read. [L] (the SPEC compares "these results")
- The date check is written again inside the module: `src/loans` has the same one, but may not be imported, and `src/core` stays unchanged. [V] (scope of this task)

Decided in the implement phase:
- `isDay` gives only true or false, and the characters that a text may not hold are a list of ranges and no pattern. No rule differs from the plan. [U]
- A stored object with a symbol as a key counts as one with an extra key. JSON cannot hold one. [U]
