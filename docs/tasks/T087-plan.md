# Plan: T087 Config: balance check settings

Source: `src/config/SPEC.md` § Balance check options, § Validation rules (T087), § Acceptance criteria › Balance
check options (T087) and § Invariants (T087). Approved tests, frozen: `src/config/config.balance-check.test.ts`,
`src/config/config.balance-check-types.test.ts` and `src/config/config.balance-check.properties.test.ts`.

State at plan time [V] (local run, 2026-12-27): 56 tests fail. 47 are in the three T087 files (37, 1 and 9), because
the strict schema reports the new fields as unknown keys and the example lacks them. The other 9 are B11 and B14 of
`src/actual-sync`, which fail inside the AI sandbox only. `pnpm typecheck` passes; the types and their export are
already in place from the tests phase.

## Steps (at most 7)
1. Schema fields: `src/config/schema.ts`. Done when only the two BS2 tests still fail in
   `pnpm exec vitest run src/config`.
   - Add `balanceCheck` before `profile`: a `z.strictObject` with `includes_pending`
     (`z.boolean({ error: "must be true or false" })`) and `sign` (`z.enum(["owed_negative", "owed_positive"],
     { error: "sign must be owed_negative or owed_positive" })`), and the object error
     `"balance_check must be an object with includes_pending and sign"`. Both fields are required, with no default.
   - `profile` gets `balance_check: balanceCheck.exactOptional()`.
   - `account` gets `balance_check_from: isoDate.exactOptional()`, with the existing `isoDate`.
   - Add nothing to `src/config/rules.ts`: the SPEC has no cross-field rule here (BS7).
2. Example config: `config/example.json`. Done when both BS2 tests pass and `pnpm exec vitest run src/config` is green.
   - `example-card-profile` gets `"balance_check": { "includes_pending": false, "sign": "owed_negative" }`.
   - `acc-003` gets `"balance_check_from": "2026-03-01"`.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (BS1).

## Files to touch
- `src/config/schema.ts`: `balanceCheck`, `profile.balance_check`, `account.balance_check_from`.
- `config/example.json`: the two new entries (synthetic).
- `docs/tasks/T087-config-balance-check-settings.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/load.ts`
(`d.profiles` and `d.accounts` pass through, and `deepFreeze` freezes nested objects), `src/config/rules.ts`,
`src/config/issues.ts`, `fixtures/config/valid.json`, `src/reconcile/`, every test file and every SPEC.

## Acceptance criteria
- [ ] BS1 No approved test, helper or fixture changes: kept by steps 1 to 3, checked by `pnpm test` and the
      `git diff` of step 3.
- [ ] BS2 Example has the new values and loads: met by steps 1 and 2, checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS3 Each new field is optional, and an absent field stays absent: met by step 1 (`exactOptional`), checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS4 `balance_check` accepted in all four combinations: met by step 1, checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS5 `balance_check` rejected at the named paths: met by step 1 (strict object, required fields), checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS6 `balance_check_from` is a valid calendar date: met by step 1 (`isoDate`), checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS7 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS8 All problems together, no value in a message: met by step 1 (fixed messages), checked by
      `src/config/config.balance-check.test.ts`.
- [ ] BS9 Types and freezing: the types are done; freezing is met by step 1 with the existing `deepFreeze`, checked by
      `src/config/config.balance-check-types.test.ts` and `pnpm typecheck`.
- [ ] BS10 Property tests of the T087 invariants: met by step 1, checked by
      `src/config/config.balance-check.properties.test.ts`.

## Risks
- Money: a guessed or swapped `sign` would turn the meaning of a stored amount round. So no default, no coercion and
  no normalising of case or spaces; copy the two values exactly from the SPEC. Nothing reads the field before T089 [V]
  (repository source).
- An absent key returned as `undefined`: `.optional()` would also accept an explicit `undefined`, and does not fit the
  types under `exactOptionalPropertyTypes` [L]. Use `.exactOptional()`, as the other optional fields do.
- Other tests and the planner demo read `config/example.json` [V] (repository source). The strict schema rejects the
  new keys until step 1 is done, so do step 1 before step 2.
- An approved test outside `src/config` could depend on the exact content of the example. None was found by searching
  [L]; the full `pnpm test` of step 3 shows it. If one fails, stop and report it (BS1).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only (about 3 s;
  `pnpm test -- src/config` ran the whole suite at plan time [V]).
- `pnpm check` before `/end-session`.
