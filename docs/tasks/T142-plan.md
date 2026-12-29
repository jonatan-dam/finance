# Plan: T142 Config: tolerance for a loan's balance against its forecast

Source: `src/config/SPEC.md` § Loan balance tolerance, § Validation rules (T142), § Acceptance criteria › Loan balance tolerance (T142)
and § Invariants (T142). Approved tests, frozen: `src/config/config.loan-tolerance.test.ts`,
`src/config/config.loan-tolerance-types.test.ts`, `src/config/config.loan-tolerance.properties.test.ts`, and the four lines of BT1 in
`tests/helpers/schedule-from-config.ts` and `tests/helpers/schedule-input.ts`.

State at plan time [V] (local run, 2026-12-29): 55 tests in 5 files fail. 46 are all the tests of the three new T142 files. The other 9
are B11 and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm typecheck` passes, because the type
stub is optional.

## Steps (at most 7)
1. Schema and type together: `src/config/schema.ts`, `src/config/types.ts`. Done when `pnpm typecheck` passes and only the two BT2 tests
   still fail in `pnpm exec vitest run src/config`.
   - In the `loan` object of `schema.ts`, after `balance_entry`, add `balance_tolerance_ore: money.default(ZERO),`. This is the same
     existing pattern as `fees_per_payment_ore`; `money` and `ZERO` are already there, so no new constant, helper or import is needed.
   - In `LoanConfig` in `types.ts`, make the field required: `readonly balance_tolerance_ore: Money;`. Remove the comment line that
     starts with "Stub:" and keep the doc comment above it.
   - `load.ts` needs no change: it returns `loans: d.loans` whole, and `deepFreeze` freezes each loan.
   - Add nothing to `rules.ts`: the SPEC has no cross-field rule here (BT7).
2. Example config: `config/example.json`. Done when both BT2 tests pass and `pnpm exec vitest run src/config src/planner-web` is green.
   - In `loans[1]`, add `"balance_tolerance_ore": 20000` after `balance_entry`. `loans[0]` does not get the field.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` against the tests hand-off commit that this phase changed no test file, helper, fixture or SPEC. Confirm
     with `git diff main` that the two helpers of BT1 have only the four added lines.

## Files to touch
- `src/config/schema.ts`: one field in `loan`.
- `src/config/types.ts`: the field becomes required; the stub comment goes.
- `config/example.json`: one field in `loans[1]` (synthetic).
- `docs/tasks/T142-config-loan-balance-tolerance.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/load.ts`, `src/config/rules.ts`, `src/config/issues.ts`, `src/config/index.ts` (it exports `LoanConfig`
already), `fixtures/config/valid.json`, `src/loans/`, every test file and helper, and every SPEC.

## Acceptance criteria
- [ ] BT1 Only the two named helpers change, by four lines: done in the tests phase, kept by steps 1 to 3, checked by `pnpm test` and
      the two `git diff` commands of step 3.
- [ ] BT2 The example has `20000` on `loans[1]` only, and loads: met by steps 1 and 2, checked by
      `src/config/config.loan-tolerance.test.ts`.
- [ ] BT3 Absent gives the key with `0`, the same as `0` in the input: met by step 1 (`default`), checked by the same file.
- [ ] BT4 Accepts amounts from 0 to the largest safe integer, unchanged: met by step 1 (`money`), checked by the same file.
- [ ] BT5 Rejects every other value at the field: met by step 1 (`money`, no coercion), checked by the same file.
- [ ] BT6 Misspelled key rejected, `balance_entry` stays required: met by step 1 (strict object, the other field unchanged), checked by
      the same file.
- [ ] BT7 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by the same file.
- [ ] BT8 All problems together, no value in a message: met by step 1 (the fixed message of `money`), checked by the same file.
- [ ] BT9 Exact type and freezing: met by step 1, checked by `src/config/config.loan-tolerance-types.test.ts` and `pnpm typecheck`.
- [ ] BT10 Property tests of the T142 invariants: met by step 1, checked by `src/config/config.loan-tolerance.properties.test.ts`.

## Risks
- Money, a wrong tolerance without notice: if `null` or a broken value were read as the default, or as "off", a difference could be
  judged by an amount the user of the app did not choose. So no `nullable`, no `catch` and no coercion; only an absent field gives 0.
  BT3, BT5 and BT10 check it.
- `-0` must be rejected, but `x >= 0` alone accepts it. `money` calls core `isMoney`, which refuses `-0` and unsafe integers [V]
  (repository source), so use `money` and not a new number check. BT5 checks it.
- Schema and type depend on each other: a required type without the schema field fails `pnpm typecheck` [L] (task file, Decisions).
  Change both in step 1 before running a check.
- The strict schema rejects the new key in the example until step 1 is done, and other tests read the example [V] (searched), so do
  step 1 before step 2.
- Another approved test could depend on the returned loans or on the content of the example. The proof run of the tests phase found
  none [L]; the full `pnpm test` of step 3 shows it. If one fails, stop and report it (BT1).
- `alerts.balance_mismatch_tolerance_ore` has a similar name but is about bank accounts and stays unchanged. BT7 sets both.
- Nothing reads the field until T143, so a value in the config has no effect yet. That is the scope of this task.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only.
- `pnpm check` before `/end-session`.
