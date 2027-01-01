# Plan: T180 SB1 adapter: parsing and profiles

Source: `src/adapters/sb1/SPEC.md` § Parsing and profiles (SP1 to SP11, P1 to P9) and its approved tests `sb1.parse.*.test.ts`, `sb1.profiles.test.ts` and `sb1.wiring.test.ts`, which are frozen. The types are
in `types.ts` already; the three functions and three constants in `index.ts` are stubs. The code becomes four small new files, all pure: the names of the fields, the day of an instant, the profile of a bank, and
the parser. Every number of an answer is read as its text, with the reader of T177 in `json.ts`.

## Steps (at most 7)
1. The shared readers: `src/adapters/sb1/json.ts`, `src/adapters/sb1/accounts-answer.ts`. Done when `pnpm typecheck` and `pnpm test src/adapters/sb1/sb1.reader` pass.
   - `isObject` becomes false for a `JsonNumber`, and its comment and that of `parseJsonNumbers` say so. Then an item `7`, an `answer` of `7` and a body `7` give "shape" without a check of their own.
     The reader does not change: only `readBalance` meets a `JsonNumber`, and only through `get`, which gives `undefined` for it before and after.
   - Add `trimmedOrNull(x)`: the trimmed text, or null when it is not a text or is empty.
   - Add `export` to `hasErrors` in `accounts-answer.ts`, so that there is one rule for errors in an answer. Nothing else in that file changes.
2. The names and the day: new files `src/adapters/sb1/fields.ts` and `src/adapters/sb1/day.ts`. Done when `pnpm typecheck` passes and `index.ts` exports the three constants from `fields.ts` instead of the stubs.
   - `fields.ts`: `SB1_FIELDS`, `SB1_UNSTABLE_FIELDS` and `SB1_BALANCE_TYPES`, frozen, each typed `readonly string[]`, in the order of the SPEC. Move the comments along.
   - `day.ts`: one function from a parsed value to `IsoDate | null`. Null unless it is a `JsonNumber` whose `source` matches `/^\d+$/`. Then `new Date(Number(source))`; null when its time is `NaN` (`format` throws for such a date).
   - The day comes from one `Intl.DateTimeFormat` of the file, `"en-u-ca-gregory-nu-latn"`, `timeZone: "Europe/Oslo"`, year `numeric`, month and day `2-digit`, put together from `formatToParts`.
   - The range is the pattern `/^20\d\d-\d\d-\d\d$/` on the finished day. That is exactly 2000-01-01 to 2099-12-31, refuses a year of five digits, and needs no year as a number, so `TECHNICAL` stays as it is.
3. The profile of a bank: new file `src/adapters/sb1/profiles.ts`; `index.ts` exports `checkBank` from it. Done when `pnpm test src/adapters/sb1/sb1.profiles` passes.
   - The six steps of § Profiles, in that order, each with an early return. `Object.hasOwn` finds the profile, so `constructor` is not found.
   - `profile: null` gives a new object with exactly the six keys of the column "Default profile" that are not absent; `consent_days` is the argument.
   - A valid profile is returned as it is; without `balance_type` a copy with "balance". Never write to the input.
   - No name or text is written `bankId` (approved test); the errors have the key `bank`.
4. The balance: new file `src/adapters/sb1/parse.ts` with `parseBalance`; `index.ts` exports it. Done when `pnpm test src/adapters/sb1/sb1.parse.balance` passes.
   - `parseJsonNumbers` ("json"), `isObject` ("shape"), `currencyCode === "NOK"`, the member that `balance_type ?? "balance"` names, `parseMoney`. `invalidResponse` comes from `token-answer.ts`.
   - One helper for both parsers gives `Money | null` from a `JsonNumber` by `parseMoney(source)`. The error of `parseMoney` holds its input: drop it, never pass it on.
   - Not a `JsonNumber` is `missing-balance-type`; a `JsonNumber` that `parseMoney` refuses is `invalid-amount`. `amount_sign` is not read.
5. The transactions: `parseTransactions` in `src/adapters/sb1/parse.ts`; `index.ts` exports it, and the last stub, the eslint comment and the type imports for the stubs go. Done when `pnpm test src/adapters/sb1` passes completely.
   - Shape: exactly one page; `rowLimit` a `JsonNumber` with `/^\d+$/`, a safe integer ≥ 1; `answer` with a list `transactions`; every item `isObject`. An item that is no object refuses the whole answer, also after good or skipped ones.
   - One function for an item gives a transaction or a `SkippedItem["reason"]`, judged in the order status, amount, currency, date.
   - Status: `BOOKED` and `PENDING` compared exactly, no trim. Sign: `negate` of core for "debit_positive", which gives `0` and never `-0`.
   - Currency: null, absent and `""` are absent codes. At least one code is there and each that is there is exactly `NOK`; without `currencyCode`, `currencyAmount` must be absent or null.
   - Fields: an object literal with the twelve keys, put in the order of `SB1_FIELDS`. The other party goes to creditor below 0, debtor above 0, neither at 0, by the signed amount. `description` is `description ?? title ?? ""`.
   - `incomplete` in the order `errors` (`hasErrors`), `row-limit` (all items of the list ≥ `rowLimit`, the skipped ones too), `skipped`. `pendingComplete` is `rules.pendingComplete` and an empty `incomplete`.
   - `id` and `nonUniqueId` are never read.
6. Full check: no further files. Done when every part of `pnpm check` passes, except the known sandbox failures under Risks.
   - `git diff main -- src/adapters/sb1` shows no change in `login.ts`, `client.ts`, `http-client.ts`, `reader.ts`, `reader-options.ts`, `get-request.ts`, `token-request.ts` and `token-answer.ts`.
   - The new files hold no `Number(...)` or arithmetic on an amount or a balance; `Number` is only for `date`, `interestDate` and `rowLimit`.

## Files to touch
- `src/adapters/sb1/fields.ts` (new): the three constants.
- `src/adapters/sb1/day.ts` (new): the day of an instant in Norway.
- `src/adapters/sb1/profiles.ts` (new): `checkBank`.
- `src/adapters/sb1/parse.ts` (new): `parseTransactions` and `parseBalance`.
- `src/adapters/sb1/json.ts`: `isObject` is false for a `JsonNumber`; `trimmedOrNull`.
- `src/adapters/sb1/accounts-answer.ts`: `export` on `hasErrors`.
- `src/adapters/sb1/index.ts`: the stubs become exports; no other new name.
- `docs/tasks/T180-sb1-parsing-profiles.md` and `docs/STATUS.md` at `/end-session`.

## Acceptance criteria
- [ ] SP1 Shape: met by steps 1, 4 and 5, checked by `sb1.parse.shape.test.ts`.
- [ ] SP2 Status: met by step 5, checked by `sb1.parse.items.test.ts`.
- [ ] SP3 Amount and sign: met by steps 4 (the helper) and 5, checked by `sb1.parse.items.test.ts` and `sb1.parse.properties.test.ts`.
- [ ] SP4 Currency: met by step 5, checked by `sb1.parse.items.test.ts`.
- [ ] SP5 Dates: met by steps 2 and 5, checked by `sb1.parse.dates.test.ts`.
- [ ] SP6 Fields and description: met by steps 2 and 5, checked by `sb1.parse.fields.test.ts`.
- [ ] SP7 Incomplete: met by steps 1 and 5, checked by `sb1.parse.batch.test.ts` and `sb1.parse.properties.test.ts`.
- [ ] SP8 Batch: met by step 5, checked by `sb1.parse.batch.test.ts` and `sb1.parse.properties.test.ts`.
- [ ] SP9 Balance: met by step 4, checked by `sb1.parse.balance.test.ts`.
- [ ] SP10 Profiles: met by steps 2 and 3, checked by `sb1.profiles.test.ts`.
- [ ] SP11 Secrecy and wiring: met by steps 2 to 5, checked by `sb1.parse.secrets.test.ts`, `sb1.parse.types.test.ts`, `sb1.wiring.test.ts` and `sb1.invariants.test.ts`.

## Risks
- Money: an amount that went through a float would be wrong without a sign. `JsonNumber.source` is the text as it is written, and only `parseMoney` reads it. The tests have `4.35`, `1139.99` and the ends of the range of `Money`. [V] (read in
  `json.ts` and the tests)
- `isObject` is shared with the login and the reader. Neither can see the change: they read with `parseJson`, except `readBalance`, which asks a `JsonNumber` only through `get`. [V] (all uses in the module read on 2026-12-30) The approved
  tests of SF1 to SF12 run after step 1.
- The day: the rules of step 2 gave the right day, or none, for the values of P5 that were tried, for a year of five digits, and for the last instant of a `Date` and one beyond it. [V] (tried on Node.js 26.13.1 on 2026-12-30) They rest on
  the time zone data of Node; the tests compare it with the rule for summer time up to 2099.
- A text nested some thousand levels deep gives "json", because `JSON.parse` with a reviver fails there. The SPEC asks for that, and `parseJsonNumbers` catches it. [V] (read in `json.ts`; tried in the spec phase)
- `amount_sign` "debit_negative" of the default profile is a guess about the bank [?]. It is a check by hand before the first import (task file, Before first use), and nothing calls the parser yet.
- State before the code, run on 2026-12-30: `pnpm typecheck` passes; 276 tests of `src/adapters/sb1` fail on the stubs, as they must, and 975 pass. [V] Elsewhere 9 tests of B11 and B14 in `src/actual-sync` are known to fail in the AI sandbox
  only [V] (task file; not run again here). Report them as such.
- `pnpm check` joins its parts with `&&`, so in the sandbox it stops at B11 and B14. Run the parts by themselves (Check commands).
- `pnpm format:check` reports a file that the sandbox puts in the folder (task file). Never stage, change or delete it.
- `docs/STATUS.md` has 60 lines [V]. Change lines, do not add any.

## Open questions
- What does `checkBank` give for a profile with `pending_has_stable_id` true and no `stable_id_field`? The table of § Profiles says "only `false`", but none of the six steps refuses it, and no test covers it. Recommended: no check of
  its own, so the profile is returned unchanged. The config already refuses such a profile, and no error of `Sb1SetupError` fits it. Name it in Progress as built and untested.

## Check commands
- `pnpm test <path>` takes a path or the start of one. Leave out the `--`: with it, all test files run.
- After steps 1 to 4: `pnpm typecheck`, and the tests that the step names. `pnpm check:fast` can pass only after step 5. After step 5: `pnpm test src/adapters/sb1`.
- Before `/end-session`: every part of `pnpm check`. `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm fixtures:check`, `pnpm secrets:scan` and `pnpm public:check` do not depend on each other and can run at the same time.
- All of `pnpm test` in two parts: `pnpm test src/actual-sync` (with the 9 known failures) and `pnpm test --exclude 'src/actual-sync/**'`. Then `pnpm test:tools` and `pnpm test:golden`.
