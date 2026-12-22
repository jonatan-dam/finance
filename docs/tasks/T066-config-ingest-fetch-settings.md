---
id: T066
title: "Config: fetch settings for ingest"
module: config
type: feature
risk: security
spec: src/config/SPEC.md#ingest-fetch-options
allow_deps: false
paths: []
created: 2026-12-22
---
## Goal
Add the new instance-config fields that `src/ingest/SPEC.md` § Config options (Schedule, T064) defines to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values): `sync.max_fetches_per_day`, and the
optional section `ingest.fetch` with `overlap_days`, `first_fetch_days` and `raw_retention_days`. A config without the
new fields stays valid; when `ingest.fetch` is present, its three fields are required. The spec phase writes a new
section in `src/config/SPEC.md` and stops at the spec gate.

Not in this task:
- Comparing `sync.max_fetches_per_day`, or the number of `sync.times`, with the daily limit from the facts: the import
  run does this (`limit-above-fact` and `too-many-sync-times`, F7).
- The due rule, the fetch window, the import run and deleting old raw responses (follow-up ingest tasks).
- The import command, which refuses to start without `ingest.fetch`, and the consent command.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: it has two `sync.times`,
`ingest.pending_stale_after_days` 10, no `sync.max_fetches_per_day` and no `ingest.fetch`. `F` is
`{"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}`. Cases for one field of
`ingest.fetch` set `ingest.fetch` to `F` with that field changed.

- [ ] FS1 Approved tests: the tests phase changes only two of them, because they state that `ingest` has
      exactly three fields. In `src/config/config.ingest-types.test.ts`, the exact type of `IngestConfig`
      gets `readonly fetch?: IngestFetchConfig`. In `src/config/config.ingest-matching.test.ts`, the M1 test
      of the example's `ingest` keys checks that the three T010 fields are present, and allows `fetch`. All
      other approved tests pass unchanged. If any other approved test fails, the phase stops and reports it.
- [ ] FS2 Example: `config/example.json` has `ingest.fetch` equal to `F` and `sync.max_fetches_per_day` `4`,
      which is not below its number of `sync.times`. It loads with `ok: true`, and the returned config holds
      these values unchanged.
- [ ] FS3 Without the new fields: the fixture loads, the returned `sync` has no `max_fetches_per_day` key
      and the returned `ingest` has no `fetch` key (`in` is false for both). Each of the two alone, and both
      together, also load; the one left out is absent from the returned config.
- [ ] FS4 `sync.max_fetches_per_day` accepts `1`, `2` and `9007199254740991`, returned unchanged. It rejects
      `0`, `-1`, `1.5`, `"2"`, `null`, `true`, `[2]` and `9007199254740992`, at `sync.max_fetches_per_day`.
- [ ] FS5 `ingest.fetch` as a whole: `F` loads and the returned `ingest.fetch` deep-equals it. `null`, `[]`,
      `"x"`, `1` and `true` are rejected at `ingest.fetch`. `{}` gives exactly three issues, one at each of
      the three field paths. `F` with one field removed gives exactly one issue, at that field's path, for
      each of the three. `F` with an extra key `note` is rejected at `ingest.fetch.note`.
- [ ] FS6 Bounds: `overlap_days` accepts `0`, `1` and `3650`; `first_fetch_days` and `raw_retention_days`
      accept `1`, `2` and `3650`; each is returned unchanged. `first_fetch_days` and `raw_retention_days`
      reject `0`. All three reject `-1`, `3651`, `1.5`, `"10"`, `null`, `true` and `9007199254740992`, each
      at its own path.
- [ ] FS7 No cross-field check; each of these loads: four `sync.times` with `max_fetches_per_day` `1`;
      `max_fetches_per_day` `1000`; `overlap_days` `0` with `pending_stale_after_days` `10`; `overlap_days`
      `3650` with `first_fetch_days` `1`; `raw_retention_days` `1` with `overlap_days` `3650`.
- [ ] FS8 Together and without values: one config with `max_fetches_per_day` `987654.5`, `overlap_days`
      `987653.5`, `first_fetch_days` `987652.5` and `raw_retention_days` `"zz-distinct-days-zz"` gives
      issues at all four paths. No issue `message` and no `formatConfigIssues` line contains any of these
      values.
- [ ] FS9 Types and freezing (type-level test, plus `Object.isFrozen`): `IngestFetchConfig` is exported from
      `src/config/index.ts` and has exactly the three required readonly `number` fields. `SyncConfig` is
      exactly `times`, `timezone` and the optional `max_fetches_per_day?: number`, all readonly. In a loaded
      config with `F`, `ingest.fetch` is frozen.
- [ ] FS10 Property tests (fast-check) check every T066 invariant (`src/config/SPEC.md` § Invariants, T066).
      The generators cover both new parts present and absent, and integers inside, at and outside each bound.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 plan steps are finished, without deviations.
- **Done:** the schema fields with their bounds (commit "T066: validate ingest.fetch and sync.max_fetches_per_day")
  and the example values (commit "T066: add the fetch settings to the example config"). All 1486 tests of
  `src/config` pass. No test file, SPEC or fixture changed in this phase.
- **Done earlier (plan phase):** `docs/tasks/T066-plan.md`. Commit: "T066: hand-off plan".
- **Done earlier (tests phase):** the types `IngestFetchConfig`, `IngestConfig.fetch` and
  `SyncConfig.max_fetches_per_day` (types only, no logic), and the tests. Commit: "T066: hand-off tests".
  - `src/config/config.ingest-types.test.ts` (approved test, changed): FS1, exact type of `IngestConfig`. The name
    of this one check now mentions `fetch`.
  - `src/config/config.ingest-matching.test.ts` (approved test, changed): FS1, the M1 check of the example's
    `ingest` keys allows `fetch` and no other extra key.
  - `src/config/config.ingest-fetch.test.ts` (new): FS2 to FS8.
  - `src/config/config.ingest-fetch-types.test.ts` (new): FS9.
  - `src/config/config.ingest-fetch.properties.test.ts` (new): FS10, every T066 invariant.
- Proof: 157 tests in 5 files pass with the throwaway implementation. Shown to fail: 62 on the stubs, 24 on 20
  deliberate faults, 0 by the type check only. Not checked (names that existed before): 71.
- FS1, other approved tests: the full suite was run once in a temporary copy with every criterion met. Only B10,
  B11 and B14 of `src/actual-sync` failed there. B11 and B14 also fail in the sandbox without T066 (known). B10
  passes in the repository, and fails in the copy without the T066 change too, so it comes from the copy.
- **Next step:** the review of the branch; `pnpm check` outside the sandbox confirms B11 and B14.
- **Failing checks:** `pnpm test`: 9 of 8449 tests fail, all B11 and B14 in 2 files of `src/actual-sync`, which are
  known to fail inside the sandbox only. The nine parts of `pnpm check` were run one by one; the other eight pass.
- **Files changed (implement phase):** `src/config/schema.ts`, `config/example.json`,
  `docs/tasks/T066-config-ingest-fetch-settings.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- Module is `config`, as for earlier option tasks (T010, T011, T014, T033, T038, T060); the field list, types and
  lower bounds come from `src/ingest/SPEC.md` § Config options [V] (repository source, 2026-12-22).
- Risk is security: the fields control how often bank data is fetched and how long raw responses are kept [U].
- The spec anchor `#ingest-fetch-options` is new; the spec phase may rename it and update this field [U].
- `sync.times`, `sync.timezone` and the existing `ingest.*` fields stay unchanged [V] (same SPEC section).
- `sync.max_fetches_per_day` is optional. When it is absent, the loader leaves it out and fills in no default, because
  the default is the fact `enable_banking.background_fetches_per_day` and config is not checked against facts [L].
- For the spec phase to decide: upper bounds for the day counts, and whether `overlap_days` below
  `pending_stale_after_days` is accepted without a message. The ingest SPEC only advises against it [U].
- No new dependency is needed [L].
- Interview round 1 (2026-12-22), all defaults taken [U: decision]:
  - The three day counts have the upper bound 3650. It is a technical range check that keeps date arithmetic
    valid and retention finite, not a fact. `sync.max_fetches_per_day` has no upper bound in config.
  - More `sync.times` than `sync.max_fetches_per_day` loads; the import run refuses it (F7).
  - `overlap_days` below `pending_stale_after_days` loads without a message; the option's description advises
    against it.
- The anchor stays `#ingest-fetch-options`; the section is `src/config/SPEC.md` § Ingest fetch options [V].
- 10 acceptance criteria (FS1 to FS10), so the task is not split [U: decision].
- Two approved tests state that `ingest` has exactly three fields: the type check in
  `config.ingest-types.test.ts` and the M1 key check in `config.ingest-matching.test.ts`. FS1 lets the tests
  phase change these two and no other [V] (repository source, 2026-12-22).
- `fixtures/config/valid.json` stays without the new fields, so it shows that an existing config stays valid [U].
- The example config uses `sync.max_fetches_per_day` 4 because it has four `sync.times`; a lower value would make
  the import run refuse the example [U].
- `src/ingest/SPEC.md` § Config options now shows the upper bounds, to match config [U: decision].
- Where a criterion says "rejected at" a path, the tests also require that no other path has an issue, because the
  rest of the config is valid. The number of issues at that path is checked only where the SPEC states it [L].
- The upper bound 3650 becomes one named constant in `src/config/schema.ts`, with a comment that it is a technical
  range check; nothing is added to `src/config/rules.ts` [U: decision] (plan phase).
- No new fact is needed; `data/facts.json` is unchanged [L].
- `src/ingest/SPEC.md` still calls `enable_banking.rate_limit_pause` and `enable_banking.background_history_depth`
  unknown, but both facts have a value [V] (checked 2026-12-22). The follow-up ingest tasks update that text.
