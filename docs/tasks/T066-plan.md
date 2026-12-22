# Plan: T066 Config: fetch settings for ingest

Source: `src/config/SPEC.md` § Ingest fetch options, § Validation rules (T066), § Acceptance criteria › Ingest
fetch options (T066) and § Invariants (T066). Approved tests, frozen: `src/config/config.ingest-fetch.test.ts`,
`src/config/config.ingest-fetch-types.test.ts`, `src/config/config.ingest-fetch.properties.test.ts`, and the FS1
changes in `src/config/config.ingest-types.test.ts` and `src/config/config.ingest-matching.test.ts`.

State at plan time [V] (local run, 2026-12-22): 71 tests fail. 62 are in the three new T066 files (53, 1 and 8),
because the strict schema reports the new fields as unknown keys and the example lacks them. The other 9 are B11
and B14 of `src/actual-sync`, which fail inside the AI sandbox only. `pnpm typecheck` passes; the types and their
export are already in place from the tests phase.

## Steps (at most 7)
1. Schema fields: `src/config/schema.ts`. Done when only the two FS2 tests still fail in `pnpm test -- src/config`.
   - Add `const MAX_FETCH_DAYS = 3650` next to `ingest`, with a comment: a technical range bound from the SPEC, not
     a bank's limit, a rate or a tax value (the same kind of constant as `MAX_STEP_TIMEOUT_MS`).
   - Add `ingestFetch = z.strictObject({...}, { error: "fetch must be an object with overlap_days, first_fetch_days
     and raw_retention_days" })` with the existing `int` helper: `overlap_days` from 0, `first_fetch_days` and
     `raw_retention_days` from 1, all to `MAX_FETCH_DAYS`. All three are required, with no default.
   - `ingest` gets `fetch: ingestFetch.exactOptional()`.
   - `sync` gets `max_fetches_per_day: int(1, undefined, "max_fetches_per_day must be a safe integer ≥ 1")
     .exactOptional()`. No upper bound and no default.
   - Every message is a fixed text that names the rule, such as "overlap_days must be an integer from 0 to 3650".
   - Add nothing to `src/config/rules.ts`: the SPEC has no cross-field rule here (FS7).
2. Example config: `config/example.json`. Done when both FS2 tests and the M1 test of the `ingest` keys pass.
   - `sync.max_fetches_per_day`: 4 (the example has four `sync.times`).
   - `ingest.fetch`: `{ "overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30 }`.
   - Change no other value; the file stays marked `"_synthetic": true`.
3. Full check: no further files. Done when `pnpm check` passes, except B11 and B14 when it runs in the sandbox.
   - `check` stops at the first failing part. If B11 and B14 stop it at `pnpm test`, run the later parts one by one
     (`test:tools`, `test:golden`, `fixtures:check`, `secrets:scan`, `public:check`) and report each result.
   - Confirm with `git diff` that no test file, SPEC or fixture changed.

## Files to touch
- `src/config/schema.ts`: `MAX_FETCH_DAYS`, `ingestFetch`, `ingest.fetch`, `sync.max_fetches_per_day`.
- `config/example.json`: the four new values (synthetic).
- `docs/tasks/T066-config-ingest-fetch-settings.md` (Progress) and `docs/STATUS.md` at `/end-session`.

Not touched: `src/config/types.ts` and `src/config/index.ts` (done in the tests phase), `src/config/load.ts`
(`d.ingest` and `d.sync` pass through, and `deepFreeze` freezes nested objects), `src/config/rules.ts`,
`src/config/issues.ts`, `fixtures/config/valid.json`, `data/`, every test file and every SPEC.

## Acceptance criteria
- [ ] FS1 Only two approved tests changed; all others pass unchanged: the test changes are done; kept by steps 1 to
      3, checked by `src/config/config.ingest-types.test.ts`, `src/config/config.ingest-matching.test.ts` and
      `pnpm test`.
- [ ] FS2 Example has the new values and loads: met by steps 1 and 2, checked by
      `src/config/config.ingest-fetch.test.ts`.
- [ ] FS3 Each new part is optional, and an absent part stays absent: met by step 1 (`exactOptional`), checked by
      `src/config/config.ingest-fetch.test.ts`.
- [ ] FS4 `sync.max_fetches_per_day` values: met by step 1, checked by `src/config/config.ingest-fetch.test.ts`.
- [ ] FS5 `ingest.fetch` as a whole: met by step 1 (strict object, required fields), checked by
      `src/config/config.ingest-fetch.test.ts`.
- [ ] FS6 Bounds of the three day counts: met by step 1, checked by `src/config/config.ingest-fetch.test.ts`.
- [ ] FS7 No cross-field check: met by step 1 (nothing added to `rules.ts`), checked by
      `src/config/config.ingest-fetch.test.ts`.
- [ ] FS8 All problems together, no value in a message: met by step 1 (fixed messages), checked by
      `src/config/config.ingest-fetch.test.ts`.
- [ ] FS9 Types and freezing: the types are done; freezing is met by step 1 with the existing `deepFreeze`, checked
      by `src/config/config.ingest-fetch-types.test.ts` and `pnpm typecheck`.
- [ ] FS10 Property tests of the T066 invariants: met by step 1, checked by
      `src/config/config.ingest-fetch.properties.test.ts`.

## Risks
- Exactly one issue for one bad value (FS5, FS10): a value can break both the integer rule and a bound. The `int`
  helper uses one message for all its rules, and `dedupeIssues` removes repeats at the same path [V] (repository
  source). So give each field one message, not one per bound.
- An absent key returned as `undefined`: `.optional()` would also accept an explicit `undefined`, and does not fit
  the types under `exactOptionalPropertyTypes` [L]. Use `.exactOptional()`, as the other optional fields do.
- The literal 3650 against the rule "no limit as a literal in code": the SPEC defines it as a technical range check,
  not a fact [U: decision] (approved SPEC, § Open questions). The named constant and its comment say so.
- The planner demo and its tests read `config/example.json` [V]. The new keys fail there until the schema accepts
  them, so do step 1 before step 2.
- Security: the fields control how often bank data is fetched and how long raw responses are kept. Config only
  validates them. The import run must still compare the daily limit with the fact and refuse too many `sync.times`
  (`src/ingest/SPEC.md` F7, a later task); until then nothing uses these values [V] (repository source).

## Open questions
None

## Check commands
- `pnpm check:fast` after each step; `pnpm exec vitest run src/config` for this module only (`pnpm test -- src/config`
  ran the whole suite at plan time [V]).
- `pnpm check` before `/end-session`.
