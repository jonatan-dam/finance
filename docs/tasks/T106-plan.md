# Plan: T106 Config: the number of days without an import

Source: `src/config/SPEC.md` § Import age, § Validation rules (T106), § Acceptance criteria › Import age (T106) and
§ Invariants (T106). Approved tests, frozen: `src/config/config.import-age.test.ts`,
`src/config/config.import-age-types.test.ts` and `src/config/config.import-age.properties.test.ts`.

State at plan time [V] (local run, 2026-12-27): 34 of 11957 tests fail. 25 are in the three new T106 files. The other 9 are B11
and B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm typecheck` passes, because the type stub
is optional.

## Steps (at most 7)
1. Schema and type together: `src/config/schema.ts`, `src/config/types.ts`. Done when `pnpm typecheck` passes and only the two MA2
   tests still fail in `pnpm exec vitest run src/config`.
   - In `schema.ts`, above the `alerts` object, add two constants, each with a short comment that names the SPEC and T106:
     `MAX_IMPORT_AGE_DAYS = 3650` (a technical range bound, not a bank's limit, a rate or a tax value) and
     `DEFAULT_IMPORT_MAX_AGE_DAYS = 3` (a setting of the app, not a public fact). Do not export them.
   - Do not reuse `MAX_FETCH_DAYS`: it has the same value, but it belongs to `ingest.fetch` and may change on its own.
   - In the `alerts` object, after `tax_card_gap_ore`, add `import_max_age_days` with the existing helper:
     `int(1, MAX_IMPORT_AGE_DAYS, "import_max_age_days must be an integer from 1 to 3650").default(DEFAULT_IMPORT_MAX_AGE_DAYS)`.
   - In `types.ts`, make the field required: `readonly import_max_age_days: number;`. Remove the comment line that starts with
     "Stub:" and keep the doc comment above it.
   - `load.ts` needs no change: it returns `alerts: d.alerts` whole, and `deepFreeze` freezes it.
   - Add nothing to `src/config/rules.ts`: the SPEC has no cross-field rule here (MA7).
2. Example config: `config/example.json`. Done when both MA2 tests pass and `pnpm exec vitest run src/config src/planner-web` is green.
   - In `alerts`, add `"import_max_age_days": 5` after `consent_warn_days`.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 of `src/actual-sync` in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (MA1).

## Files to touch
- `src/config/schema.ts`: two constants and one field in `alerts`.
- `src/config/types.ts`: the field becomes required; the stub comment goes.
- `config/example.json`: one line in `alerts` (synthetic).
- `docs/tasks/T106-config-import-max-age.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/load.ts`, `src/config/rules.ts`, `src/config/issues.ts`, `src/config/index.ts` (it exports `AlertsConfig`
already), `fixtures/config/valid.json`, `src/alerts/`, every test file and every SPEC.

## Acceptance criteria
- [ ] MA1 No approved test, helper or fixture changes: kept by steps 1 to 3, checked by `pnpm test` and the `git diff` of step 3.
- [ ] MA2 The example has `5` and loads: met by steps 1 and 2, checked by `src/config/config.import-age.test.ts`.
- [ ] MA3 Absent gives the key with `3`: met by step 1 (`default`), checked by `src/config/config.import-age.test.ts`.
- [ ] MA4 Accepts integers from 1 to 3650, unchanged: met by step 1 (`int`), checked by `src/config/config.import-age.test.ts`.
- [ ] MA5 Rejects every other value at the field: met by step 1 (`int`, no coercion), checked by
      `src/config/config.import-age.test.ts`.
- [ ] MA6 Misspelled key rejected, `consent_warn_days` stays required: met by step 1 (strict object, the other field unchanged),
      checked by `src/config/config.import-age.test.ts`.
- [ ] MA7 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by `src/config/config.import-age.test.ts`.
- [ ] MA8 All problems together, no value in a message: met by step 1 (one fixed message), checked by
      `src/config/config.import-age.test.ts`.
- [ ] MA9 Exact type and freezing: met by step 1, checked by `src/config/config.import-age-types.test.ts` and `pnpm typecheck`.
- [ ] MA10 Property tests of the T106 invariants: met by step 1, checked by `src/config/config.import-age.properties.test.ts`.

## Risks
- The alert could be turned off without notice if `0` or `null` were read as "off" or as the default. So no `nullable`, no `catch`, no
  coercion and no truthiness check; only an absent field gives the default. MA3, MA5 and MA10 check it.
- The tests for rejected values (MA5) already pass, because the strict schema reports the unknown key at the same path [V] (local
  run). They check the range rule only after step 1, so run them again then.
- Schema and type depend on each other: a required type without the schema field fails `pnpm typecheck` [L]. Change both in step 1
  before running a check.
- Other tests and the planner demo read `config/example.json` [V] (repository source). The strict schema rejects the new key until
  step 1 is done, so do step 1 before step 2.
- Another approved test could depend on the returned `alerts` or on the content of the example. The proof run of the tests phase
  found none [L]; the full `pnpm test` of step 3 shows it. If one fails, stop and report it (MA1).
- `src/alerts/SPEC.md` still calls the option new and this task a follow-up task. The task leaves that to the task that builds the
  import alert (task file, Decisions), so do not correct it here.

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only.
- `pnpm check` before `/end-session`.
