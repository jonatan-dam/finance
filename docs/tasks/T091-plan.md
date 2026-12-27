# Plan: T091 Config: transfer matching settings

Source: `src/config/SPEC.md` § Transfer matching options, § Validation rules (T091), § Acceptance criteria › Transfer
matching options (T091) and § Invariants (T091). Approved tests, frozen: `src/config/config.transfer-matching.test.ts`,
`src/config/config.transfer-matching-types.test.ts` and `src/config/config.transfer-matching.properties.test.ts`.

State at plan time [V] (local run, 2026-12-27): 46 tests fail. 37 are in the three T091 files (30, 1 and 6), because
the strict schema reports `reconcile` as an unknown key and the example lacks it. The other 9 are B11 and B14 of
`src/actual-sync`, which fail inside the AI sandbox only. `pnpm typecheck` passes; the types and their export are
already in place from the tests phase.

## Steps (at most 7)
1. Schema and loader: `src/config/schema.ts`, `src/config/load.ts`. Done when only the two RC2 tests still fail in
   `pnpm exec vitest run src/config`.
   - In `schema.ts`, before `configSchema`, add the constant `MAX_TRANSFER_MATCH_DAYS = 31`. Its comment says that it is
     a technical range bound from the SPEC, not a bank's limit, a rate or a tax value (as for `MAX_FETCH_DAYS`).
   - Add `reconcile`: a `z.strictObject` with
     `transfer_match_days: int(0, MAX_TRANSFER_MATCH_DAYS, "transfer_match_days must be an integer from 0 to 31")` and
     the object error `"reconcile must be an object with transfer_match_days"`. The field is required, with no default.
   - `configSchema` gets `reconcile: reconcile.exactOptional()`.
   - In `load.ts`, `parseConfig` copies each section by name, so add
     `...(d.reconcile === undefined ? {} : { reconcile: d.reconcile })` after `planner_web`. The existing `deepFreeze`
     then freezes the section.
   - Add nothing to `src/config/rules.ts`: the SPEC has no cross-field rule here (RC6).
2. Example config: `config/example.json`. Done when both RC2 tests pass and `pnpm exec vitest run src/config` is green.
   - Add the top-level section `"reconcile": { "transfer_match_days": 3 }` after `ingest`.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (RC1).

## Files to touch
- `src/config/schema.ts`: `MAX_TRANSFER_MATCH_DAYS`, `reconcile`, `configSchema.reconcile`.
- `src/config/load.ts`: one line that returns the section when it is present.
- `config/example.json`: the new section (synthetic).
- `docs/tasks/T091-config-transfer-matching-settings.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/rules.ts`,
`src/config/issues.ts`, `fixtures/config/valid.json`, `src/reconcile/`, every test file and every SPEC.

## Acceptance criteria
- [ ] RC1 No approved test, helper or fixture changes: kept by steps 1 to 3, checked by `pnpm test` and the `git diff`
      of step 3.
- [ ] RC2 Example has the section and loads: met by steps 1 and 2, checked by
      `src/config/config.transfer-matching.test.ts`.
- [ ] RC3 The section is optional, and an absent section stays absent: met by step 1 (`exactOptional` and the
      conditional key in `load.ts`), checked by `src/config/config.transfer-matching.test.ts`.
- [ ] RC4 `transfer_match_days` is an integer from 0 to 31: met by step 1 (`int` with both bounds), checked by
      `src/config/config.transfer-matching.test.ts`.
- [ ] RC5 `reconcile` as a whole is rejected at the named paths: met by step 1 (strict object, required field), checked
      by `src/config/config.transfer-matching.test.ts`.
- [ ] RC6 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by
      `src/config/config.transfer-matching.test.ts`.
- [ ] RC7 All problems together, no value in a message: met by step 1 (fixed messages), checked by
      `src/config/config.transfer-matching.test.ts`.
- [ ] RC8 Types and freezing: the types are done; freezing is met by step 1 with the existing `deepFreeze`, checked by
      `src/config/config.transfer-matching-types.test.ts` and `pnpm typecheck`.
- [ ] RC9 Property tests of the T091 invariants: met by step 1, checked by
      `src/config/config.transfer-matching.properties.test.ts`.

## Risks
- Money: the number decides which stored records are shown as one transfer. So no default, no coercion and no rounding.
  Nothing reads the field before T092 [V] (repository source).
- A valid section could be dropped without a message: with the schema change alone, the config loads but the returned
  value has no `reconcile`. The type is optional, so the type check does not show it. The `load.ts` line of step 1
  prevents this, and RC3 and RC4 check it [V] (repository source).
- Two issues for one bad value, such as a fraction above 31: `int` gives all its rules the same message, and
  `dedupeIssues` keeps one. Do not give the bounds messages of their own [V] (repository source).
- Other tests and the planner demo read `config/example.json` [V] (repository source). The strict schema rejects the
  new key until step 1 is done, so do step 1 before step 2.
- An approved test outside `src/config` could depend on the exact content of the example. The spec phase found none by
  searching, and the proof run of the tests phase found none that breaks [L]; the full `pnpm test` of step 3 shows it.
  If one fails, stop and report it (RC1).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only (about 3 s;
  `pnpm test -- src/config/config.transfer-matching` ran the whole suite at plan time [V]).
- `pnpm check` before `/end-session`.
