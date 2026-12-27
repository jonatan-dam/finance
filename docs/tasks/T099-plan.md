# Plan: T099 Config: the interest that the tax card counts on

Source: `src/config/SPEC.md` § Tax card interest, § Validation rules (T099), § Acceptance criteria › Tax card interest
(T099) and § Invariants (T099). Approved tests, frozen: `src/config/config.card-interest.test.ts`,
`src/config/config.card-interest-types.test.ts`, `src/config/config.card-interest.properties.test.ts` and
`src/tax/withholding.card.test.ts`.

State at plan time [V] (local run, 2026-12-27): in `src/config` and `src/tax/withholding.card.test.ts`, 23 tests fail and
1623 pass. The 23 are in the three new T099 files (17, 2 and 4). `pnpm typecheck` passes, because the type stub is
optional.

## Steps (at most 7)
1. Schema and type together: `src/config/schema.ts`, `src/config/types.ts`. Done when `pnpm typecheck` passes and only the
   two TI2 tests still fail in `pnpm exec vitest run src/config src/tax/withholding.card.test.ts`.
   - In `schema.ts`, in the `tax` object after `expected_interest_ore`, add
     `card_interest_ore: money.nullable().default(null)`. This reuses the existing `money` rule and its fixed message.
   - In `types.ts`, make the field required: `readonly card_interest_ore: Money | null;`. Remove the comment line that
     starts with "Stub:" and keep the doc comment above it.
   - `load.ts` needs no change: it returns `tax: d.tax` whole, and `deepFreeze` freezes it.
   - Add nothing to `src/config/rules.ts`: the SPEC has no cross-field rule here (TI7).
2. Example config: `config/example.json`. Done when both TI2 tests pass and the command of step 1 is green.
   - In `tax`, add `"card_interest_ore": 10000000` before `expected_interest_ore`, which stays `null`.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 when it runs in the AI sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (TI1).

## Files to touch
- `src/config/schema.ts`: one line in `tax`.
- `src/config/types.ts`: the field becomes required; the stub comment goes.
- `config/example.json`: one line in `tax` (synthetic).
- `docs/tasks/T099-config-card-interest.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/load.ts`, `src/config/rules.ts`, `src/config/issues.ts`, `src/config/index.ts`,
`fixtures/config/valid.json`, `src/tax/`, `src/alerts/`, every test file and every SPEC.

## Acceptance criteria
- [ ] TI1 Only `src/tax/withholding.card.test.ts` changes, by one line in each of two helpers: done in the tests phase,
      kept by steps 1 to 3, checked by `pnpm typecheck`, `pnpm test` and the `git diff` of step 3.
- [ ] TI2 Example has the amount and loads: met by steps 1 and 2, checked by `src/config/config.card-interest.test.ts`.
- [ ] TI3 Absent and null both give null, with the key present: met by step 1 (`default(null)`), checked by
      `src/config/config.card-interest.test.ts`.
- [ ] TI4 Accepts 0 to the largest safe integer, unchanged: met by step 1 (`money`), checked by
      `src/config/config.card-interest.test.ts`.
- [ ] TI5 Rejects every other value at the field: met by step 1 (`money`, no coercion), checked by
      `src/config/config.card-interest.test.ts`.
- [ ] TI6 Misspelled key rejected, `expected_interest_ore` stays required: met by step 1 (strict object, the other field
      unchanged), checked by `src/config/config.card-interest.test.ts`.
- [ ] TI7 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by
      `src/config/config.card-interest.test.ts`.
- [ ] TI8 All problems together, no value in a message: met by step 1 (the fixed message of `money`), checked by
      `src/config/config.card-interest.test.ts`.
- [ ] TI9 Exact type and freezing: met by step 1, checked by `src/config/config.card-interest-types.test.ts` and
      `pnpm typecheck`.
- [ ] TI10 Property tests of the T099 invariants: met by step 1, checked by
      `src/config/config.card-interest.properties.test.ts`.

## Risks
- Money: null (unknown) and 0 (known, no interest) must stay different, because the gap in `src/tax` depends on it. So no
  truthiness check, no coercion and no default of 0. TI3, TI4 and TI10 check it.
- The tests for rejected values (TI5) already pass, because the strict schema reports the unknown key at the same path
  [V] (local run). They check the amount rule only after step 1, so run them again then.
- Schema and type depend on each other: a required type without the schema line fails `pnpm typecheck` [L]. Change both
  in step 1 before running a check.
- Other tests and the planner demo read `config/example.json` [V] (repository source). The strict schema rejects the new
  key until step 1 is done, so do step 1 before step 2.
- Another approved test could depend on the returned `tax` or on the content of the example. The proof run of the tests
  phase found none [L]; the full `pnpm test` of step 3 shows it. If one fails, stop and report it (TI1).
- `src/tax/SPEC.md` and `src/alerts/SPEC.md` still describe the field as not built. The task leaves that to T100 (task
  file, Decisions), so do not correct it here.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config src/tax/withholding.card.test.ts` for the affected
  tests only (about 4 s).
- `pnpm check` before `/end-session`.
