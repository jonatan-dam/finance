---
id: T180
title: "SB1 adapter: parsing and profiles"
module: adapters/sb1
type: feature
risk: money
spec: src/adapters/sb1/SPEC.md#parsing-and-profiles
allow_deps: false
depends_on: [T135, T177, T179]
paths: []
created: 2026-12-30
source: roadmap G10
---
## Goal
Build § Parsing and profiles of `src/adapters/sb1/SPEC.md` (approved with T179, SP1 to SP11): `parseTransactions`, `parseBalance` and `checkBank`. Afterwards the adapter turns the texts that `createSb1Reader`
(T177) gives into the shared types of `src/core`, says why an answer is not complete, and gives the profile of a bank on this route. All three functions are pure. Nothing calls them yet: the route in `src/ingest`
is a task of its own.

In scope:
- The three functions with the types and constants of § Types of parsing and profiles, exported from `src/adapters/sb1/index.ts`.
- The criteria SP1 to SP11, the synthetic examples P1 to P9, and a test for each invariant of § Invariants of parsing.
- The two approved tests that § Acceptance criteria of parsing names under "Approved tests that change", and no other.
- The lines of the SPEC and of `src/adapters/sb1/CLAUDE.md` that say that this part is not built yet.
- One sentence in § Fetching of the SPEC, in the spec phase (follow-up of T177): a list of accounts that is JSON but nested too deeply to be read gives "json" for the balance, as the code does now.

Not in this task:
- Any change to the behaviour of the login, the tokens, the HTTP client or the reader (LT1 to LT12, SF1 to SF12).
- What a caller does with an incomplete answer, a skipped item or `balance_check`: the route in `src/ingest` and the balance check.
- Credit cards and pension agreements, accounts in another currency, and currency conversion.
- Any call to the real API, also not to try something out.

## Acceptance criteria (copied from the approved SPEC section)
From `src/adapters/sb1/SPEC.md` § Acceptance criteria of parsing. The examples P1 to P9 are in § Synthetic examples of parsing and profiles there, and the approved tests that may change are named below
the criteria.

- [ ] SP1 **Shape.** Each stored text of P1 gives the named `invalid-response`. An empty list gives an empty batch with `incomplete` and `skipped` empty. For any texts
      `parseTransactions` and `parseBalance` give a result and never throw.
- [ ] SP2 **Status.** The items of P2 give `booked`, `pending` or a skipped item with the reason "status".
- [ ] SP3 **Amount and sign.** The amounts of P3 give the named øre or a skipped item with the reason "amount". With `amount_sign` "debit_positive" each sign is
      turned around, and zero is `0` with both, never `-0`.
- [ ] SP4 **Currency.** The items of P4 give a transaction or a skipped item with the reason "currency".
- [ ] SP5 **Dates.** The dates of P5 give the named day in `transactionDate`, in `fields.transaction_date`, and in `bookingDate` for a booked item (null for a pending
      one), or a skipped item with the reason "date". An `interestDate` of the same values gives `value_date` or null, and never a skipped item. The result is the
      same with every `TZ` of the process.
- [ ] SP6 **Fields and description.** `fields` of P6 are exactly those named, with the keys of `SB1_FIELDS` in that order, and `description` is the text named. No value
      of `id` or `nonUniqueId` is anywhere in the result.
- [ ] SP7 **Incomplete.** The answers of P7 give the named `incomplete`, in the order of the type, and `batch.pendingComplete` is true only when `incomplete` is empty
      and `rules.pendingComplete` is true. An item with several faults is skipped once, with the first reason in the order status, amount, currency, date.
- [ ] SP8 **Batch.** `window`, `accountId` and `rawRef` are those passed in, the transactions are in the order of the answer, also one whose day is outside the window,
      and every item of the answer is either a transaction or in `skipped`. The same input gives a deep-equal result, and the input is not changed.
- [ ] SP9 **Balance.** `parseBalance` gives the results of P8, with the `accountId` and `rawRef` passed in. `amount_sign` changes none of them.
- [ ] SP10 **Profiles.** `checkBank` gives the results of P9, the first error in the order of § Profiles, and exactly the default profile for `profile: null`. The
      profiles that were passed in are not changed.
- [ ] SP11 **Secrecy and wiring.** With markers in every text of a stored answer, no error and no entry of `skipped` holds one. `index.ts` also exports the names of
      § Types of parsing and profiles, and no other new name. The rules of LT12 on imports, `node:fs` and the global `fetch` hold for the new files. Every fixture
      carries `"_synthetic": true`.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 6 steps of the plan are built.
- **Done:** the three functions and the three constants, for SP1 to SP11. Commits: `T180: shared readers for the parser`, `T180: names of the fields and the day of an instant`, `T180: the profile of a bank`,
  `T180: the balance of a stored answer`, `T180: the transactions of a stored answer`.
- **Next step:** the review of the branch.
- **Failing checks:** `pnpm check` as one command was not run, because in the AI sandbox it stops at the known failures; its parts were run by themselves. `pnpm test src/actual-sync`: 9 tests of B11 and B14 fail,
  known to fail in the AI sandbox only (1123 pass). `pnpm format:check` finds nothing to format, but reports `.mcp.json`, which the sandbox puts in the folder. Everything else passes: all 1251 tests of
  `src/adapters/sb1`, the 17451 tests outside `src/actual-sync`, `typecheck`, `lint`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check`.
- **Files changed:** in `src/adapters/sb1`: `accounts-answer.ts`, `day.ts`, `fields.ts`, `index.ts`, `json.ts`, `parse.ts`, `profiles.ts`; `docs/STATUS.md`, this file.
- SPEC-QUESTION: What does `checkBank` give for a profile with `pending_has_stable_id` true and no `stable_id_field`? The table of § Profiles says "only `false`", but none of the six steps refuses it. Built as the plan recommends and untested: no check of its own, so the profile comes back unchanged, because the config already refuses such a profile.

Earlier, in the plan phase:
- **Done:** `docs/tasks/T180-plan.md`, 6 steps. Commit: `T180: hand-off plan`.

Earlier, in the tests phase:
- **Done:** the types of § Types of parsing and profiles, stubs of the three functions and the three constants (the constants are empty lists), and tests for SP1 to SP11 with the
  examples P1 to P9 and every invariant. Commit: `T180: hand-off tests`. The tests, all in `src/adapters/sb1`:
  - `sb1.parse.shape.test.ts`: SP1 (P1, the ends of `rowLimit`, any texts, and the texts that the reader of T177 makes).
  - `sb1.parse.items.test.ts`: SP2 (P2), SP3 (P3, and the ends of the range of `Money`) and SP4 (P4).
  - `sb1.parse.dates.test.ts`: SP5 (P5, four time zones of the process, and any instant from 2000 to 2099 against the rule for summer time).
  - `sb1.parse.fields.test.ts`: SP6 (P6).
  - `sb1.parse.batch.test.ts`: SP7 (P7, and the order of the reasons) and SP8.
  - `sb1.parse.balance.test.ts`: SP9 (P8).
  - `sb1.profiles.test.ts`: SP10 (P9, and the order of the checks).
  - `sb1.parse.secrets.test.ts`: SP11, secrecy, and nothing sent or printed at run time.
  - `sb1.parse.properties.test.ts`: the invariants of parsing, for generated answers.
  - `sb1.parse.types.test.ts`: SP11, the types; the type check decides these.
  - `sb1.wiring.test.ts` (approved, changed as the SPEC says): SP11, the names that `index.ts` exports. Its tests on imports, `node:fs`, the global `fetch` and the fixtures cover the new files as they are.
- Proof: 280 tests in 11 files pass with the throwaway implementation. Shown to fail: 268 on the stubs, 2 on 28 deliberate faults, 4 by the type check only. Not checked (names that existed before): 6.
  Slow (over 1 s): none.
- **Checks in the tests phase:** on the stubs the new tests fail, as they must. The proof ran all tests of the repository and found no failure that the base commit does not have too (known: B11 and B14 in
  `src/actual-sync`, in the AI sandbox only). `pnpm typecheck`, `lint`, `fixtures:check`, `public:check` and `secrets:scan` pass. `pnpm format:check` finds nothing to format, but reports a file
  that the AI sandbox puts in the folder.
- **Files changed in the tests phase:** `src/adapters/sb1/index.ts`, `src/adapters/sb1/types.ts`, the eleven test files above, `tests/helpers/sb1-parse.ts`, `docs/STATUS.md`, this file.

Earlier, in the spec phase:
- **Done:** the criteria SP1 to SP11 are copied here, unchanged. The SPEC says in § Fetching that a list of accounts that is JSON but nested too deeply gives "json" for the balance, and the lines that
  called this part a follow-up task now name T180. Commit: `T180: hand-off spec`.
- **Checks in the spec phase:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18294 pass. `pnpm public:check` and `pnpm secrets:scan` pass. Types, lint
  and the format check were not run, because only text changed.
- **Files changed:** `src/adapters/sb1/SPEC.md`, `src/adapters/sb1/CLAUDE.md`, `src/consent-command/SPEC.md`, `docs/STATUS.md`, this file.

## Decisions and assumptions (with labels)
- The SPEC section is approved with 11 criteria, so this is one task. [V] (read in `src/adapters/sb1/SPEC.md` § Acceptance criteria of parsing)
- No fact has to be checked before this part is built. [V] (read in § Fact of the parser) What is still unknown about the API is a setting of the profile or makes an item skipped.
- The risk is money: this part decides the amount, the sign and the day of every transaction on this route. The rules for secrecy hold too (SP11). [U]
- The reader of T177 already has a way to keep the text of a JSON number (`src/adapters/sb1/json.ts`). Whether the parser uses it is for the plan. [U]
- The sentence about the deeply nested list follows the recommended answer in the task file of T177. It changes no code, criterion or test. [U]
- No new dependency is needed. [L]

Decided in the spec phase, in an unattended run; each choice is the recommended option:
- The section was compared with the code of T177, the types of `src/core` and `src/config`, and the facts. They fit, and no rule, criterion or example of it changes. 11 criteria, so no split. [V] (read on
  2026-12-30)
- The days of P5 were computed for `Europe/Oslo` and are right. `JSON.parse` with a reviver fails on a list nested 3000 levels deep and reads one of 1000; without a reviver it reads 100 000. [V] (tried
  on Node.js 26.13.1 on 2026-12-30)
- The sentence in § Fetching is about the balance only: `listAccounts` reads its answer without a reviver, so such a list is still read there. [V] (read in `src/adapters/sb1/accounts-answer.ts`)
- 2000, 2099 and 2100 were not found in `data/facts.json` or in the tax tables of 2026 and 2027, so `TECHNICAL` in `sb1.invariants.test.ts` should not have to grow. [L] (searched on 2026-12-30; the
  test was not run)
- For the plan: `isObject` in `src/adapters/sb1/json.ts` is true for a `JsonNumber`. If the parser uses that reader, an item `7` must still give "shape" (P1). [V] (read in the code)
- The role of the implement phase may not write a SPEC or `CLAUDE.md`, so their lines already say "built by T180". They are true once this task is merged. [V] (read in `.claude/roles.json`)

Decided in the tests phase, in an unattended run:
- No new fixture: the window and the account come from `fixtures/adapters/sb1/fetching.json`, as the SPEC says, and the invented answers are JSON texts in `tests/helpers/sb1-parse.ts`, because the text of a
  number matters. [U]
- The set `TECHNICAL` in `sb1.invariants.test.ts` is unchanged: the SPEC lets it grow only if `data/` has one of the three years as a value, and none was found. [L] (searched on 2026-12-30)
- Cases beyond the examples follow from the text of § Parsing and § Profiles, for example a year of five digits, `rowLimit` `1e2`, and `currencyAmount` beside an empty `currencyCode`. [U]

Decided in the plan phase, in an unattended run:
- The parser uses the reader for number texts of T177, and `isObject` becomes false for a `JsonNumber`. No behaviour of the login or the reader changes. [V] (all uses in the module read on 2026-12-30)
- The range of the days is a pattern on the finished day, so no year stands as a number in the code and `TECHNICAL` does not grow. [V] (tried on Node.js 26.13.1 on 2026-12-30)
- `checkBank` gets no check of its own for `pending_has_stable_id` without a `stable_id_field`. [U]

Decided in the implement phase, in an unattended run:
- The plan was followed without a deviation in behaviour. The name of the default balance, "balance", is one constant in `profiles.ts` that `parse.ts` uses too. [V] (read in the code)

## Before first use
- By the user of the app, with their own access and outside this repository, before the first import: the points of § Open questions of parsing, the sign of money out first. Only the rule is reported,
  never the data.
