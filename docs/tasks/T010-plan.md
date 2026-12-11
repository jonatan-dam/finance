# Plan: T010 Config schema for ingest matching options

Spec: `src/config/SPEC.md` §Validation rules (T010 bullets), §Acceptance criteria → "Ingest matching
options (T010)" (M1–M12), §Property-test invariants (T010), §Config options.
Gates: spec approved 2026-12-10, tests approved 2026-12-11 (`.claude/state/approvals.log`).
Approved tests (frozen): `src/config/config.ingest-matching.test.ts`,
`src/config/config.ingest-matching.properties.test.ts`, `src/config/config.ingest-types.test.ts`,
`src/config/config.properties.test.ts`, `fixtures/config/valid.json`.

## Steps (at most 7)

1. **Schema for the new fields**: `src/config/schema.ts`.
   - New `ingest = z.strictObject({...})` with `pending_match_window_days: int(0, undefined, "pending_match_window_days must be an integer ≥ 0")`,
     `pending_amount_tolerance_ore: money`, `pending_stale_after_days: int(1, undefined, "pending_stale_after_days must be an integer ≥ 1")`.
   - New `pendingMatch = z.strictObject({ window_days: int(0, …).exactOptional(), amount_tolerance_ore: money.exactOptional() })`.
   - `profile` gains `stable_id_field: nonEmpty("stable_id_field").exactOptional()` and
     `pending_match: pendingMatch.exactOptional()`.
   - `configSchema` gains `ingest` (required).
   - Reuse the existing `int`, `money` and `nonEmpty` helpers. `z.int()` already rejects unsafe
     integers and `isMoney` rejects fractions, strings, `null` and unsafe integers. The only bounds
     are 0 and 1, which are schema bounds from the SPEC, not rates or limits.
   Done when M2, M3, M4, M7 and the "only window_days / only tolerance / both" cases of M5 pass in
   `config.ingest-matching.test.ts`.
2. **Cross-field rules**: `src/config/rules.ts`, in the existing per-profile loop (where
   `dedup_fields` uniqueness is checked), using the existing `has()` helper, like the
   `tax.withholding` pairing:
   - `pending_has_stable_id === true` and `!has(p, "stable_id_field")` → `invalid-schema` at
     `profiles.<id>.stable_id_field`, "required when pending_has_stable_id is true".
   - `pending_has_stable_id === false` and `has(p, "stable_id_field")` → same path, "not allowed
     when pending_has_stable_id is false".
   - `isObj(p.pending_match)` and neither `has(pm, "window_days")` nor
     `has(pm, "amount_tolerance_ore")` → `invalid-schema` at `profiles.<id>.pending_match`,
     "pending_match needs window_days or amount_tolerance_ore".
   - A non-boolean `pending_has_stable_id` triggers no rule. The schema already reports it.
   - Fixed messages only. A message must never contain a value from the config (M10).
   Decision [L]: the rules go in `rules.ts`, not in a zod `.refine`, because zod skips object
   refinements once an object has an issue (plan D1 of T002). That would drop the M9 issues.
   Done when M6, M9, M10 and the `pending_match: {}` case of M5 pass.
3. **Types and loader**: `src/config/types.ts`, `src/config/load.ts`.
   - Add `readonly ingest: IngestConfig;` to `InstanceConfig`, after `loans`/`tax` (order does not
     matter). Remove the "not added in the tests phase" note from the `IngestConfig` doc comment.
   - In `parseConfig`, add `ingest: d.ingest` to the returned object. `deepFreeze` already freezes
     `ingest` and each `pending_match` (M11).
   - Check that the zod output type of `profile` matches `BankProfile` under
     `exactOptionalPropertyTypes`, and that `Money` matches the `money` custom type. Both follow the
     `store.tables_dir` pattern.
   Done when `pnpm typecheck` passes and `config.ingest-types.test.ts` (M12) and M11 pass.
4. **Example config**: `config/example.json` (synthetic values only, `_synthetic: true` kept).
   - Add top-level `"ingest": {"pending_match_window_days": 5, "pending_amount_tolerance_ore": 5000, "pending_stale_after_days": 10}`.
   - Add `"pending_match": {"window_days": 3}` to `profiles.example-card-profile`.
   - Add a second profile, e.g. `example-stable-id-profile`, that no bank references: a copy of the
     card profile with `pending_has_stable_id: true` and `"stable_id_field": "entry_reference"`
     (owner decision at the spec interview).
   Done when the M1 tests pass and `pnpm fixtures:check` passes.
5. **Full run and clean-up**: no new files. Run `pnpm test -- src/config`. All config tests pass,
   including the T002 fixture-based tests that failed after the fixture gained `ingest`, and both
   property files. Then run `pnpm check`. If a T002 test still fails, fix the implementation, never
   the test. If a test looks wrong, stop and record a TEST-DISPUTE in Progress.
   Done when `pnpm check` is green.

## Files to touch

- `src/config/schema.ts`: `ingest` and `pendingMatch` schemas; `stable_id_field` and `pending_match`
  on `profile`; `ingest` on `configSchema`.
- `src/config/rules.ts`: stable-id pairing and the non-empty `pending_match` rule.
- `src/config/types.ts`: `InstanceConfig.ingest: IngestConfig`; doc comment tidy-up.
- `src/config/load.ts`: copy `ingest` into the returned config.
- `config/example.json`: `ingest` section, `pending_match` override, stable-id profile.
- Not touched: `src/config/index.ts` (it already exports `IngestConfig` and `PendingMatchOverride`),
  the SPEC, every test file and `fixtures/config/valid.json`.

## Acceptance criteria

- [ ] M1 example carries and loads the T010 fields unchanged: step 4 (with 1–3), checked by
      `config.ingest-matching.test.ts` "M1".
- [ ] M2 `ingest` and its three fields are required: step 1, checked by `config.ingest-matching.test.ts` "M2".
- [ ] M3 value rules (0/1 accepted; -1, 2.5, "5", null, 2**53 rejected at their own path): step 1,
      checked by "M3".
- [ ] M4 unknown keys in `ingest` and `pending_match` are rejected at the key's path: step 1 (strict
      objects; `fromZodIssues` already gives a path per key), checked by "M4".
- [ ] M5 `pending_match` is optional and non-empty, and follows the M3 rules: steps 1 and 2, checked by "M5".
- [ ] M6 `stable_id_field` is required exactly when `pending_has_stable_id` is true: step 2, checked
      by "M6" and the flip property in `config.ingest-matching.properties.test.ts`.
- [ ] M7 `""`, `null`, a number or a list as `stable_id_field` is rejected: step 1, checked by "M7".
- [ ] M8 no cross-field check and no upper bound: steps 1 and 2 (no such rule added), checked by
      "M8" and the no-cross-check property.
- [ ] M9 the new problems are reported together with the others: step 2 (rules always run), checked by "M9".
- [ ] M10 no value in any message: steps 1 and 2 (fixed messages; the parse-level `fixedMessage`
      map is unchanged), checked by "M10" and the T002 message property in `config.properties.test.ts`.
- [ ] M11 `ingest` and each `pending_match` are frozen: step 3 (`deepFreeze`), checked by "M11".
- [ ] M12 exports and types: step 3, checked by `config.ingest-types.test.ts` and `pnpm typecheck`.
- [ ] T002 and T010 property invariants still hold: steps 1–3, checked by `config.properties.test.ts`
      and `config.ingest-matching.properties.test.ts`.

## Risks

- **Duplicate issues at one path.** Example: `stable_id_field: null` under `true` gets a type
  issue from the schema. `has()` counts `null` as present, so the rule adds nothing. A wrong-type
  value under `false` gets both the type issue and "not allowed". That is acceptable: the tests ask
  for "at least" an issue at the path, and `dedupeIssues` drops exact repeats. [V] (read in
  `rules.ts` and `issues.ts`)
- **An unknown key in `pending_match`.** For `pending_match: {extra: 1}`, the schema reports the
  unknown key and the rule also reports an empty override. Both issues are correct, and M4 asks
  only for the key path. [V] (read in the tests)
- **`z.int()` and unsafe integers.** `z.int()` in zod v4 limits values to the safe-integer range
  [L]. The existing `consent_days` tests already depend on this. If 2**53 gets through, chain
  `.refine(Number.isSafeInteger)` with the same fixed message.
- **Typing `ingest` in `load.ts`.** The money custom type outputs `Money` and `int` outputs
  `number`, so `d.ingest` should assign to `IngestConfig` without a cast [L]. If
  `exactOptionalPropertyTypes` objects to `pending_match`, use `.exactOptional()` (as planned),
  never `.optional()`.
- **The SPEC header still says "draft, awaiting spec gate".** The spec gate passed on 2026-12-10
  [V], but this plan may not change the SPEC. The owner or the merge step should update the status
  line.
- **No new facts, no new dependency, no money as float.** The new values are instance policy, not
  published rates [L] (task decision). Integer øre via `isMoney`.

## Check commands

- `pnpm check:fast` after each step; `pnpm test -- src/config` after steps 2, 3 and 4.
- `pnpm check` before /end-session.
