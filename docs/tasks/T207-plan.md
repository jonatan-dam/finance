# Plan: T207 Config: amounts for the tax projection and the own share of loan interest

Source: `src/config/SPEC.md` § Tax projection, § Validation rules (T207), § Acceptance criteria › Tax projection (T207) and § Invariants
(T207). Approved tests, frozen: `src/config/config.tax-projection.test.ts`, `src/config/config.tax-projection-types.test.ts`,
`src/config/config.tax-projection.properties.test.ts`, and the seven lines of TJ1 in `src/tax/withholding.card.test.ts`,
`tests/helpers/schedule-from-config.ts`, `tests/helpers/schedule-input.ts` and `tests/helpers/stored-baseline.ts`.

State at plan time [V] (local run, 2027-01-02): in `src/config` and `src/tax`, 156 tests fail, all in the three new files: 142, 11 and 3.
The other 2908 pass. `pnpm typecheck` passes, because the two keys are optional in the type stub.

## Steps (at most 7)
1. Move the share rule up in the schema, with no change in behaviour: `src/config/schema.ts`. Done when `pnpm typecheck` passes and
   `src/config/config.planner.test.ts` and `src/config/config.planner.properties.test.ts` still pass.
   - Move `HUNDRED_PERCENT`, `SHARE_MESSAGE` and `percentShare` from § Planner options to directly after `rate`. They are `const`, and
     `loan` stands before their present place, so using them there would fail when the module loads.
   - Keep the code and the message text as they are. Only the doc comment changes: the bound is now that of a savings share and of a loan's
     own share of interest (T014, T207). `savings` keeps using `percentShare`.
2. Schema and types together: `src/config/schema.ts`, `src/config/types.ts`. Done when `pnpm typecheck` passes and only the two TJ2 tests
   still fail in `pnpm exec vitest run src/config`.
   - Before `tax`, add `taxProjection`: a `z.strictObject` with `as_of: isoDate` and the three amounts, each `money.nullable()`. None has a
     default. Give the object the fixed message `projection must be null or an object with as_of and the three amounts`.
   - In `tax`, add `projection: taxProjection.nullable().default(null)`, the form of `card_interest_ore`.
   - In `loan`, after `balance_tolerance_ore`, add `own_interest_percent: percentShare.nullable().default(null)`.
   - In `types.ts`, make `LoanConfig.own_interest_percent` and `TaxConfig.projection` required (drop the `?`), and remove the two comment
     lines that start with "Stub:". Keep the doc comments.
   - `load.ts` needs no change: it returns `loans` and `tax` whole, and `deepFreeze` freezes what is in them.
   - Add nothing to `rules.ts`: the SPEC has no cross-field rule here (TJ9).
3. Example config: `config/example.json`. Done when both TJ2 tests pass and `pnpm exec vitest run src/config src/planner src/planner-web
   src/deployment` is green.
   - In `tax`, add `projection` with `as_of` `"2026-01-15"`, `monthly_wages_ore` `4000000`, `holiday_month_wages_ore` `1000000` and
     `holiday_pay_base_ore` `48000000`.
   - In `loans[1]`, add `"own_interest_percent": "50"` after `balance_tolerance_ore`. `loans[0]` does not get the field.
   - Change no other value; the file stays marked `"_synthetic": true`.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` against the tests hand-off commit that this phase changed no test file, helper, fixture or SPEC. Confirm with
     `git diff main` that the four files of TJ1 have only the seven added lines.

## Files to touch
- `src/config/schema.ts`: the share rule moves up; a new object `taxProjection`; one field in `tax` and one in `loan`.
- `src/config/types.ts`: the two keys become required; the two stub comments go.
- `config/example.json`: `tax.projection`, and the share on `loans[1]` (synthetic).
- `docs/tasks/T207-config-tax-projection-fields.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/index.ts` (it exports `TaxProjectionConfig` already), `src/config/load.ts`, `src/config/rules.ts`,
`src/config/issues.ts`, `fixtures/config/valid.json`, `src/tax/`, `src/loans/`, `data/`, every test file and helper, and every SPEC.

## Acceptance criteria
- [ ] TJ1 Only four approved files change, by seven lines: done in the tests phase, kept by steps 1 to 4, checked by `pnpm test` and the two
      `git diff` commands of step 4.
- [ ] TJ2 The example has the object and the share on `loans[1]` only, and loads: met by steps 2 and 3, checked by
      `src/config/config.tax-projection.test.ts`.
- [ ] TJ3 Absent and null both give the key with `null`: met by step 2 (`nullable`, `default(null)`), checked by the same file.
- [ ] TJ4 A present field is returned and changes nothing else: met by step 2, checked by the same file.
- [ ] TJ5 `as_of` is a valid calendar date and not null: met by step 2 (`isoDate`), checked by the same file.
- [ ] TJ6 Each amount is null or a safe integer ≥ 0: met by step 2 (`money.nullable()`), checked by the same file.
- [ ] TJ7 The share is a percent string from 0 to 100: met by steps 1 and 2 (`percentShare`), checked by the same file.
- [ ] TJ8 Keys and kind of the object: met by step 2 (strict object, no default inside), checked by the same file.
- [ ] TJ9 No cross-field check: met by step 2 (nothing added to `rules.ts`), checked by the same file.
- [ ] TJ10 All problems together, no value in a message: met by step 2 (fixed messages), checked by the same file.
- [ ] TJ11 Exact types and freezing: met by step 2, checked by `src/config/config.tax-projection-types.test.ts` and `pnpm typecheck`.
- [ ] TJ12 Property tests of the T207 invariants: met by step 2, checked by `src/config/config.tax-projection.properties.test.ts`.

## Risks
- Money, unknown read as known: if a missing amount became `null` or 0, or a missing share became 100, a later projection would be wrong
  without notice. So no default inside the object, no `catch` and no coercion, and the two outer defaults are `null`. TJ3, TJ6, TJ8 and TJ12
  check it.
- `-0` and unsafe integers must be rejected. `money` calls core `isMoney`, which refuses both [V] (repository source and the tests of
  T142), so use `money` and not a new number check. TJ6 checks it.
- Order in the file: `percentShare` used in `loan` before its definition fails when the module loads, and then every test that imports config
  fails. Step 1 removes this before step 2 needs it.
- The message of `percentShare` starts with "percent", not with the name of the new field. The issue path names the field, and no test or SPEC
  line fixes the text, so the text stays and the planner's message does not change. [V] (searched in `src`, `tests` and `scripts`)
- Schema and types depend on each other: required keys without the schema fields fail `pnpm typecheck` [L] (task file, Decisions). Change both
  in step 2 before running a check.
- The strict schema rejects the new keys in the example until step 2 is done, and tests of other modules read the example [V] (searched), so
  do step 2 before step 3.
- Another approved test could depend on the returned `tax` or loans. The proof run of the tests phase found none [L]; the full `pnpm test` of
  step 4 shows it. If one fails, stop and report it (TJ1).
- The limit 100 stays in code: by the SPEC it is the whole of a share, not a rate, limit or tax value, and the constant exists already.
- Nothing reads the two fields until the follow-up tasks of `src/tax/SPEC.md`, so values in a config have no effect yet. That is the scope of
  this task.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only.
- `pnpm check` before `/end-session`.
