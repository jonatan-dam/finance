# Plan: T048 Actual sync: implement the push logic

Spec: `src/actual-sync/SPEC.md` § Push, with P1 to P15, § Invariants and X1 to X19. All changes are in
`src/actual-sync/`. The types in `types.ts` already match the SPEC and do not change.

State before the work: 147 of the 160 tests in `src/actual-sync` fail on the stubs and `pnpm typecheck`
passes [V: run 2026-12-19]. When the task is done, none fail.

`pnpm check:fast` stays red until step 3, because the tests for all steps are already there. After steps 1
and 2, run `pnpm typecheck` and the tests the step names.

## Steps (at most 7)

1. **Accounts and balance**: `accounts.ts` (new), `balance.ts` (new), `index.ts`.
   - `resolvePushTargets`: a `Map` from `actualAccountId` to the Actual account, then one pass over the
     configured accounts in input order. Without `actual`: `unmapped`. Not in the map: `not-found`. Closed:
     `closed`. Otherwise a target with `start_date` copied. It does not check for an `account_id` used twice
     (SPEC § Config options).
   - `actualBalance`: core `sum` over the amounts of the entries that are `cleared || reconciled`, and `sum`
     over the rest. No own addition, so the `RangeError` comes from core.
   - `index.ts` re-exports both; the `planPush` stub stays until step 3.

   Done when `pnpm test src/actual-sync/push.accounts.test.ts` passes, and X15 and X16 in
   `push.examples.test.ts`.

2. **Dates and validation**: `dates.ts` (new), `validate.ts` (new).
   - `isValidDate(s)`: the same rules as `src/ingest/dates.ts` (shape, then month and day with leap years;
     integers only, no `Date`). Written again here, since this module must not import `ingest` and the SPEC
     asks for an internal helper. Do not copy `dayNumber` or `daysBetween`.
   - `validate(target, records): PushError | null`. First the target's date (`index` null), then each record
     by index: `account-mismatch`, `duplicate-record` (a `Set` of ids seen, so the later index),
     `invalid-date` (`transactionDate` and a non-null `bookingDate`, whatever the status),
     `missing-booking-date` (booked only). The SPEC leaves the order open; say so in a comment.
   - Errors hold only `kind`, `source` and `index`.

   Done when `pnpm typecheck` and `pnpm lint` pass. Its tests go through `planPush`, so they pass in step 3.

3. **Plan**: `plan.ts` (new), `index.ts`.
   - `planPush` returns the error from `validate`, if any. Otherwise it groups the entries by `importedId` in
     a `Map`, skipping null, and puts `pushed` in a `Set`. Use `Map` and `Set`, not plain objects: an id can
     be `"constructor"`.
   - A pure internal function decides for one record and returns a union: nothing, create, update, delete or
     keep with a reason. Its branches follow SPEC § Planning rules 2.1 to 2.7 in that order, each with the
     rule number in a comment. The order is the behaviour: several entries before `vanished`; nothing differs
     before `locked`, `split`, `transfer`; the start date before `deleted`.
   - One helper gives the date, amount and cleared status a record should have. It is used for both creating
     and comparing. Its `bookingDate` null check is only for the type checker, as `validate` has refused that
     case; no `!` and no cast.
   - `changes` gets a key only when that field differs. An absent key, not `undefined`
     (`exactOptionalPropertyTypes`, and the tests use `toStrictEqual`). Never the payee.
   - Go through a sorted copy of `records`, so that every list comes out sorted by id. Compare with `<`.
   - `pushedAfter`: start from the `pushed` set. Add the id of a record that has an entry or is created.
     Remove the id of a record that is deleted, or is `vanished` without an entry. Then sort.
   - `index.ts` holds only re-exports, as in `src/ingest/index.ts`. Remove the stubs, the `eslint-disable`
     line and the type imports they needed.

   Done when `pnpm test src/actual-sync` passes: 160 tests in 8 files.

4. **Full check**: no new files.
   - Read `plan.ts` once more against the rules 2.1 to 2.7 and 3, and the files against `CLAUDE.md`
     § Invariants: no id, amount or description in an error, no thrown message of our own.
   - Run `pnpm check`.

   Done when `pnpm check` passes, and `git diff --stat` shows no change in tests, fixtures or helpers.

## Files to touch
- `src/actual-sync/accounts.ts` (new): `resolvePushTargets`.
- `src/actual-sync/balance.ts` (new): `actualBalance`.
- `src/actual-sync/dates.ts` (new): `isValidDate`, internal.
- `src/actual-sync/validate.ts` (new): `validate`, internal.
- `src/actual-sync/plan.ts` (new): `planPush` and its internal helpers.
- `src/actual-sync/index.ts`: stubs replaced by re-exports; the exported names stay the same.

## Acceptance criteria
- [ ] P1 targets and issues for the configured accounts: met by step 1, checked by `push.accounts.test.ts`
- [ ] P2 a record without an entry is created with the right fields: met by step 3, checked by
      `push.create-update.test.ts`
- [ ] P3 pending becomes booked, one update with only the fields that differ: met by step 3, checked by
      `push.create-update.test.ts`
- [ ] P4 a changed entry is updated back to the record's values: met by step 3, checked by
      `push.create-update.test.ts` and `push.properties.test.ts`
- [ ] P5 a vanished record gives one delete, and is created again if it returns: met by step 3, checked by
      `push.create-update.test.ts`
- [ ] P6 reconciled or split entries are kept as `locked` or `split`: met by step 3, checked by
      `push.kept.test.ts` and `push.properties.test.ts`
- [ ] P7 an entry the user deleted is kept as `deleted`: met by step 3, checked by `push.kept.test.ts`
- [ ] P8 several entries with one id are kept as `duplicate`: met by step 3, checked by `push.kept.test.ts`
- [ ] P9 the start date stops creation only: met by step 3, checked by `push.create-update.test.ts`
- [ ] P10 other entries never appear in the plan, and ids in `pushed` without a record stay: met by step 3,
      checked by `push.kept.test.ts` and `push.properties.test.ts`
- [ ] P11 each `PushError` with the right `index`, no plan and no private content: met by steps 2 and 3,
      checked by `push.validation.test.ts`
- [ ] P12 the cleared and uncleared sums: met by step 1, checked by `push.accounts.test.ts`
- [ ] P13 no I/O, inputs unchanged, exact exports and allowed imports: met by steps 1 to 3, checked by
      `push.boundaries.test.ts`, `push.properties.test.ts`, and `push.types.test.ts` with `pnpm typecheck`
- [ ] P14 every synthetic example passes and fixtures are marked: met by steps 1 and 3, checked by
      `push.examples.test.ts` and `pnpm fixtures:check`
- [ ] P15 transfers are never deleted and their amount never changes: met by step 3, checked by
      `push.kept.test.ts` and `push.properties.test.ts`

## Risks
- The rules in a wrong order would delete or change what belongs to the user: one function with the branches
  in the SPEC's order; the kept and property tests cover the combinations. [L]
- The date check now exists in `ingest`, `facts` and here [V: read 2026-12-19]. The SPEC asks for an internal
  helper, and a shared one needs a core SPEC change, so it is a possible follow-up, not part of this task.
- `push.boundaries.test.ts` searches the code for words such as `process`, `crypto`, `console` and `Intl.`,
  also in names and strings (comments are removed). Do not use them as names. [V: read 2026-12-19]
- Core `sum` throws when a partial sum leaves the safe range, so for extreme amounts the result could depend
  on the order of the entries. The SPEC says "like core `sum`", so this is accepted.
- `pnpm check` may report unreadable placeholder files of a session's sandbox in `format:check`, as the tests
  phase saw. Record it as that only when no file of this task is named. [L]
- The `actual.api.*` facts come from reading the source, not from running it. Nothing here calls the API, so a
  wrong fact would change the connection spec first. [V]

## Open questions
None

## Check commands
- `pnpm typecheck` and the step's tests after steps 1 and 2 (`pnpm test <file>`)
- pnpm check:fast after step 3; pnpm check before /end-session
