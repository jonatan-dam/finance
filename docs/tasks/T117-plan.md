# Plan: T117 Config: backup directory and backup key

Source: `src/config/SPEC.md` § Backup options, § Validation rules (T117), § Acceptance criteria › Backup options (T117) and
§ Invariants (T117). Approved tests, frozen: `src/config/config.backup.test.ts`, `src/config/config.backup-types.test.ts` and
`src/config/config.backup.properties.test.ts`.

State at plan time [V] (local run, 2026-12-28): 77 tests fail. 68 are in the three T117 files (60, 1 and 7), because the strict
schema reports `backup` as an unknown key and the example lacks it. The other 9 are B11 and B14 of `src/actual-sync`, which this
task does not touch; earlier plans record them as failing inside the AI sandbox only [L]. `pnpm typecheck` passes; the types and
their export are already in place from the tests phase.

## Steps (at most 7)
1. Schema and loader: `src/config/schema.ts`, `src/config/load.ts`. Done when `pnpm exec vitest run src/config` fails only in the
   two BK2 tests and in tests of the rule about the two keys (BK7, BK9, BK11).
   - In `schema.ts`, after `store`, add `backup`: a `z.strictObject` with `dir` and `key_ref`, both required, and the object error
     `"backup must be an object with dir and key_ref"`.
   - `dir` is written like `store.tables_dir`: `z.string({ error: "dir must be an absolute path" })` with
     `.refine(isAbsoluteNoDotDot, { error: "dir must be an absolute path with no .. segment" })`, but without `.exactOptional()`.
   - `key_ref` is the existing `secretRef`.
   - `configSchema` gets `backup: backup.exactOptional()`.
   - In `load.ts`, `parseConfig` copies each section by name, so add `...(d.backup === undefined ? {} : { backup: d.backup })` after
     `reconcile`. The existing `deepFreeze` then freezes the section.
2. The rule about the two keys: `src/config/schema.ts`, `src/config/rules.ts`. Done when only the two BK2 tests still fail in
   `pnpm exec vitest run src/config`.
   - Export `SECRET_REF_PATTERN` from `schema.ts`, as `ID_PATTERN` is. Do not copy the pattern, and do not export it from `index.ts`.
   - At the end of `checkRules`, when `input.store` and `input.backup` are both objects (`isObj`), read both `key_ref` values. When
     `backup.key_ref` is a string that matches `SECRET_REF_PATTERN` and is equal (`===`) to `store.key_ref`, add one `invalid-schema`
     issue at `backup.key_ref`, with the fixed message `"key_ref must name another secret than store.key_ref"`.
   - Compare with no other reference, and compare `dir` with nothing (BK8).
3. Example config: `config/example.json`. Done when `pnpm exec vitest run src/config` is green.
   - Add the top-level section `"backup": { "dir": "/var/lib/example-app/backups", "key_ref": "secret:backup-key" }` after `store`.
   - Change no other value; the file stays marked `"_synthetic": true`.
4. Full check: no further files. Done when every part of `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts separately (`test:tools`,
     `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that this phase changed no test file, helper, fixture or SPEC (BK1).

## Files to touch
- `src/config/schema.ts`: `backup`, `configSchema.backup`, and `export` on `SECRET_REF_PATTERN`.
- `src/config/load.ts`: one line that returns the section when it is present.
- `src/config/rules.ts`: the rule about the two keys.
- `config/example.json`: the new section (synthetic).
- `docs/tasks/T117-config-backup-settings.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/issues.ts`,
`fixtures/config/valid.json`, `src/store/`, `src/secret-refs/`, every test file and every SPEC.

## Acceptance criteria
- [ ] BK1 No approved test, helper or fixture changes: kept by steps 1 to 4, checked by `pnpm test` and the `git diff` of step 4.
- [ ] BK2 The example has the section and loads: met by steps 1 and 3, checked by `src/config/config.backup.test.ts`.
- [ ] BK3 The section is optional, and an absent section stays absent: met by step 1 (`exactOptional` and the conditional key in
      `load.ts`), checked by `src/config/config.backup.test.ts`.
- [ ] BK4 `backup.dir` is an absolute path without a `..` segment, returned unchanged: met by step 1 (`isAbsoluteNoDotDot`), checked
      by `src/config/config.backup.test.ts`.
- [ ] BK5 `backup.key_ref` is a secret reference, returned unchanged: met by step 1 (`secretRef`), checked by
      `src/config/config.backup.test.ts`.
- [ ] BK6 `backup` as a whole is rejected at the named paths: met by step 1 (strict object, both fields required), checked by
      `src/config/config.backup.test.ts`.
- [ ] BK7 The backup key and the store key are two secrets: met by step 2, checked by `src/config/config.backup.test.ts`.
- [ ] BK8 No other rule: met by steps 1 and 2 (one comparison only), checked by `src/config/config.backup.test.ts`.
- [ ] BK9 All problems together, no value in a message: met by steps 1 and 2 (fixed messages; `rules.ts` runs also when the schema
      fails), checked by `src/config/config.backup.test.ts`.
- [ ] BK10 Types and freezing: the types are done; freezing is met by step 1 with the existing `deepFreeze`, checked by
      `src/config/config.backup-types.test.ts` and `pnpm typecheck`.
- [ ] BK11 Property tests of the T117 invariants: met by steps 1 and 2, checked by `src/config/config.backup.properties.test.ts`.

## Risks
- Security, one secret for both keys: a refinement on the zod object would be skipped when another field has an issue, so the rule
  belongs in `rules.ts`, which always runs over the raw input. BK7 checks it together with a bad `dir` [V] (repository source).
- Security, a value in a message: `dir` could be a private path, and `key_ref` could be a pasted key. Every message is a fixed string,
  and no code puts a value in it. BK9 checks this [V] (repository source).
- Two issues for one bad reference: two equal but invalid references would get an issue from the schema and one from the rule. The
  pattern test in step 2 prevents this, and BK7 checks it [V] (repository source).
- A valid section could be dropped without a message: with the schema change alone, the config loads but the returned value has no
  `backup`. The type is optional, so the type check does not show it. The `load.ts` line of step 1 prevents this, and BK3 checks it
  [V] (repository source).
- Other tests and the planner demo read `config/example.json` [V] (repository source). The strict schema rejects the new key until
  step 1 is done, so do step 1 before step 3.
- An approved test outside `src/config` could depend on the exact content of the example. The spec phase found none by searching, and
  the proof run of the tests phase found none that breaks [L]; the full `pnpm test` of step 4 shows it. If one fails, stop and report
  it (BK1).
- Two names whose files hold the same key still load. Config cannot see this; `src/store` refuses it with `same-key` [V] (read in
  `src/config/SPEC.md` § Backup options).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only (about 4 s at plan time [V]).
  `pnpm test -- src/config` ran the whole suite at plan time (about 31 s) [V].
- `pnpm check` before `/end-session`.
