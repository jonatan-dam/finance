---
id: T106
title: "Config: the number of days without an import"
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#import-age
allow_deps: false
depends_on: [T103]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The instance config can say after how many calendar days without an import an account gives an alert. This adds the optional field
`alerts.import_max_age_days` (an integer from 1 to 3650, default 3), which `src/alerts/SPEC.md` § Config options (T103) defines, to the
SPEC, schema and types of `src/config` and to `config/example.json` (synthetic value). A config without the field stays valid, and the
loader then returns 3, so the returned `alerts` always has the field and the alert is on. The spec phase writes a new section in
`src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Reading the setting: the alert command does that, and it has its own follow-up tasks.
- The alert for an import that fails or stops (IA1 to IA10 of `src/alerts/SPEC.md`).
- A value that turns the alert off, or a number of days per bank or account.
- A change to the other fields of `alerts` or to `sync`, or a check across these fields.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `alerts` has no `import_max_age_days`, its
`consent_warn_days` is `[14, 3]`, and it has no `ingest.fetch`. "Rejected at" a path means `ok: false` with exactly one
issue, `invalid-schema`, at that path.

- [ ] MA1 Approved tests: no approved test, helper or fixture changes, because none builds an `AlertsConfig` or compares a
      whole returned `alerts` with its input. If an approved test fails, the phase stops and reports it.
- [ ] MA2 Example: `config/example.json` has `alerts.import_max_age_days` `5`. It loads with `ok: true`, and the returned
      `alerts.import_max_age_days` is `5`.
- [ ] MA3 Absent: the fixture loads, and the returned `alerts` has the key `import_max_age_days` with the value `3`. With
      `import_max_age_days` `3` in the input, the whole returned config deep-equals that one.
- [ ] MA4 `alerts.import_max_age_days` accepts `1`, `2`, `5`, `3649` and `3650`. Each is returned unchanged, and the rest of
      the returned config is the same as without the field.
- [ ] MA5 `alerts.import_max_age_days` rejects `0`, `-0`, `-1`, `3651`, `0.5`, `1.5`, `3650.5`, `9007199254740992`, `"5"`,
      `""`, `null`, `true`, `false`, `[]`, `[5]` and `{}` at `alerts.import_max_age_days`.
- [ ] MA6 Keys: `alerts.import_max_age_day` `5` (misspelled) is rejected at `alerts.import_max_age_day`. With
      `import_max_age_days` `5` and no `consent_warn_days`, the config is rejected at `alerts.consent_warn_days`, which
      stays required.
- [ ] MA7 No cross-field check; each of these loads, with `import_max_age_days` returned unchanged: `1`, `3`, `14` and `3650`
      with `consent_warn_days` `[14, 3]`; `1` and `3650` with `ingest.fetch`
      `{"overlap_days": 10, "first_fetch_days": 90, "raw_retention_days": 30}`; `1` with `sync.times` `["06:00"]` and
      `sync.max_fetches_per_day` `1`.
- [ ] MA8 Together and without values: a config with `version` `2` and `import_max_age_days` `987654.5` gives exactly two
      issues, at `version` and at `alerts.import_max_age_days`. With `import_max_age_days` `"zz-distinct-age-zz"` instead,
      the paths are the same. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-age-zz`.
- [ ] MA9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<AlertsConfig, "import_max_age_days">` is
      exactly `{ readonly import_max_age_days: number }`, so the field is not optional in the type. The returned `alerts` is
      frozen, both with `import_max_age_days` `5` and without the field.
- [ ] MA10 Property tests (fast-check) check every T106 invariant (`src/config/SPEC.md` § Invariants, T106). The generators
      cover `import_max_age_days` absent, valid and invalid, and integers inside, at and outside both bounds.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; the plan is ready for the plan gate.
- **Done in the plan phase:** `docs/tasks/T106-plan.md`, 3 steps, no open questions (commit "T106: hand-off plan").
- **Done in the tests phase:** the tests and the type stub (commit "T106: hand-off tests"). No approved test, helper or fixture changed (MA1).
  - `src/config/config.import-age.test.ts`: MA2 to MA8.
  - `src/config/config.import-age-types.test.ts`: MA9.
  - `src/config/config.import-age.properties.test.ts`: MA10, one test for each of the six T106 invariants.
  - `src/config/types.ts`: the field in `AlertsConfig`, optional in the stub only (see Decisions).
- Proof: 47 tests in 3 files pass with the throwaway implementation. Shown to fail: 25 on the stubs, 22 on 15 deliberate faults, 0 by the
  type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the plan gate, then the implement phase: step 1 of the plan (`src/config/schema.ts` and `src/config/types.ts` together).
- **Failing checks:** all tests at plan time: 34 fail. 25 are new T106 tests that fail until the field is built, as intended. 9 are B11 and
  B14 of `src/actual-sync`, which fail in the AI sandbox only (`docs/STATUS.md`). `pnpm typecheck` passes. The other parts of `pnpm check`
  were not run in the plan phase, which changed only documents.
- **Files changed in the plan phase:** `docs/tasks/T106-plan.md`, `docs/tasks/T106-config-import-max-age.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The name, the limits, the default and the synthetic example `5` come from `src/alerts/SPEC.md` § Config options and are not chosen again
  here. [V] (read there)
- The default is a setting of the app, not a public rate, limit or tax value, so it needs no fact in `data/`. [U]
- The risk is normal: the field is a number of days, without an amount, a secret or network access. [U]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
- The spec phase checks whether an approved test builds an `AlertsConfig` or compares a whole returned `alerts` section with its input. If
  so, the new section names the file, so that the tests phase may change it. [U]
- Checked in the spec phase by searching the tests, not by running them with the new field: no approved test builds an `AlertsConfig` or
  compares a whole returned `alerts` section with its input. MA1 therefore names no file. [L]
- The spec run was unattended, so there was no interview. These choices were made without the owner: [U]
  - `0` and `null` are rejected and never mean "off" or "the default", because the alert has no off value.
  - A misspelled key gives one issue, at the unknown key. The absent field gives none, because it is optional.
  - The number is not compared with `alerts.consent_warn_days`, `sync` or `ingest.fetch`. Config has no warning channel.
- `src/alerts/SPEC.md` still calls the option new and this task a follow-up task. That is right until this task is built, so the spec
  phase leaves it. The task that builds the import alert should correct those lines. [U]
- 10 acceptance criteria (MA1 to MA10), so the task is not split. [U]
- No new fact and no ADR is needed. [L]
- The field is optional in the type stub only, because the loader returns the schema's output and a required field would fail
  `pnpm typecheck` before the schema has it. The type test of MA9 fails until the field is required. T099 did the same. [U]
- The proof ran all other tests with the new field: no approved test fails because of it, so MA1 rightly names no file. [L]
- Plan: the upper bound gets its own constant in the schema, not the one of `ingest.fetch` with the same value, because the two bounds are
  independent. [U]
