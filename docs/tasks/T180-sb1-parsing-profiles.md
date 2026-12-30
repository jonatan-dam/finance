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
- **Phase and state:** spec phase done; waits at the spec gate.
- **Done:** the criteria SP1 to SP11 are copied here, unchanged. The SPEC says in § Fetching that a list of accounts that is JSON but nested too deeply gives "json" for the balance, and the lines that
  called this part a follow-up task now name T180. Commit: `T180: hand-off spec`.
- **Next step:** the spec gate, then the tests phase: tests for SP1 to SP11 with the examples P1 to P9 and the invariants, and the two approved tests that the SPEC names.
- **Failing checks:** `pnpm test`: 9 tests of B11 and B14 in `src/actual-sync`, known to fail in the AI sandbox only; the other 18294 pass. `pnpm public:check` and `pnpm secrets:scan` pass. Types, lint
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

## Before first use
- By the user of the app, with their own access and outside this repository, before the first import: the points of § Open questions of parsing, the sign of money out first. Only the rule is reported,
  never the data.
