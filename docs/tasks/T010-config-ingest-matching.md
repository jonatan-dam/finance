---
id: T010
title: Config schema for ingest matching options
module: config
type: feature
risk: normal
spec: src/config/SPEC.md#config-options
allow_deps: false
paths: []
created: 2026-12-10
---
## Goal

Add the instance-config fields that `src/ingest/SPEC.md` (§Config options, T004) needs, to the
`src/config` SPEC, schema, types and `config/example.json` (synthetic values):

- top-level `ingest`: `pending_match_window_days`, `pending_amount_tolerance_ore`,
  `pending_stale_after_days` (all required);
- `profiles.<id>.pending_match` (optional `window_days`, `amount_tolerance_ore`);
- `profiles.<id>.stable_id_field`, required exactly when `pending_has_stable_id` is true.

Starts after the T004 spec gate.

## Acceptance criteria (copied from the approved SPEC section)

From `src/config/SPEC.md` §Acceptance criteria → "Ingest matching options (T010)" (draft, awaiting
spec gate):

- [ ] M1 `config/example.json` loads with `ok: true`. It carries an `ingest` section with all three
      fields, a profile with `pending_match`, and a profile with `pending_has_stable_id: true` and
      `stable_id_field`. The returned config holds these values unchanged.
- [ ] M2 A config without `ingest` returns `invalid-schema` at `ingest`. Removing any one of
      `pending_match_window_days`, `pending_amount_tolerance_ore` or `pending_stale_after_days`
      returns `invalid-schema` at `ingest.<field>`.
- [ ] M3 `ingest.pending_match_window_days` and `ingest.pending_amount_tolerance_ore` accept `0`;
      `ingest.pending_stale_after_days` accepts `1` and rejects `0`. All three reject `-1`, a
      fraction (`2.5`), a string (`"5"`), `null` and an unsafe integer (`2**53`), each at its own path.
- [ ] M4 An unknown key inside `ingest` or inside `profiles.<id>.pending_match` returns
      `invalid-schema` at that key's path.
- [ ] M5 `pending_match` is optional. A profile without it loads, and the returned profile has no
      `pending_match` key. A profile with only `window_days`, or only `amount_tolerance_ore`, loads.
      `pending_match: {}` returns `invalid-schema` at `profiles.<id>.pending_match`. `window_days` and
      `amount_tolerance_ore` follow the M3 rules for window and tolerance (`0` accepted; `-1`, fraction,
      string, `null` and unsafe integer rejected at `profiles.<id>.pending_match.<field>`).
- [ ] M6 `pending_has_stable_id: true` without `stable_id_field` returns `invalid-schema` at
      `profiles.<id>.stable_id_field`. `pending_has_stable_id: false` with a `stable_id_field` returns
      `invalid-schema` at the same path. `true` with `stable_id_field: "entry_reference"` loads, and
      the returned profile carries the value; `false` without it loads, and the returned profile has
      no `stable_id_field` key.
- [ ] M7 `stable_id_field` as `""`, `null`, a number or a list is rejected at
      `profiles.<id>.stable_id_field`.
- [ ] M8 No cross-field check: `pending_stale_after_days: 1` with `pending_match_window_days: 30`,
      and with a profile override `window_days: 30`, loads with `ok: true`. Large safe integers (e.g.
      `100000` days, `1000000000` øre) load too.
- [ ] M9 Problems in the new fields are reported together with others: a config missing
      `ingest.pending_stale_after_days`, with `pending_match: {}` in one profile and a missing
      `stable_id_field` in another returns at least those three issues, each at its path.
- [ ] M10 No issue `message` contains a value from the new fields. Checked with distinctive
      synthetic values that fail validation, e.g. `stable_id_field: "zz-distinct-field-zz"` under
      `pending_has_stable_id: false`, and `pending_stale_after_days: 987654.5`.
- [ ] M11 The returned `ingest` object and each returned `pending_match` object are frozen.
- [ ] M12 `IngestConfig` and `PendingMatchOverride` are exported from `src/config/index.ts`;
      `InstanceConfig.ingest`, `BankProfile.stable_id_field` and `BankProfile.pending_match` have the
      types in §Public API (type-level test).

## Progress / hand-off (written by /end-session)

- **Phase and state:** tests done (2026-12-11), awaiting the tests gate.
- **Done:** tests and stubs for M1–M12 plus the T010 property invariants (commit "T010: hand-off tests").
- **Next step:** owner runs `pnpm task approve T010 tests`; then the plan phase.
- **Failing checks:** `pnpm test -- src/config`: the new T010 tests and the fixture-based config
  tests fail until implementation (expected). `pnpm typecheck`, `eslint src/config`, `fixtures:check` pass.
- **Files changed:** `fixtures/config/valid.json`, `src/config/types.ts`, `src/config/index.ts`,
  `src/config/config.properties.test.ts`, `src/config/config.ingest-matching.test.ts`,
  `src/config/config.ingest-matching.properties.test.ts`, `src/config/config.ingest-types.test.ts`,
  this task file. `docs/STATUS.md` was not updated (turn budget); next session: set T010 to "tests done, awaiting tests gate".
- The earlier spec-phase entry below is superseded.

### Tests phase (2026-12-11)

- `src/config/config.ingest-matching.test.ts`: M1–M11 (examples, SPEC synthetic-example rows,
  boundaries 0/1/-1/2.5/"5"/null/2**53/MAX_SAFE_INTEGER). Fails: the current schema rejects
  `ingest`, `pending_match` and `stable_id_field` as unknown keys, and `config/example.json` has no
  T010 fields yet (M1). Rejection tests carry a contrast case (same path, valid value must load), so
  they do not pass on the old unknown-key rejection.
- `src/config/config.ingest-matching.properties.test.ts`: the four T010 property invariants. Fails:
  no generated config is accepted (non-vacuity guard), flip and no-cross-check properties reject.
- `src/config/config.ingest-types.test.ts`: M12, compiled with the TypeScript compiler API at test
  time. Fails: `Property 'ingest' does not exist on type 'InstanceConfig'`. The other type checks pass
  against the stubs.
- `src/config/config.properties.test.ts` (T002): generator extended to `ingest`, `pending_match` and
  `stable_id_field`, as the SPEC requires. Its valid/round-trip/unknown-key properties fail until
  the implementation lands.
- `fixtures/config/valid.json`: `ingest` 5/5000/10, `profile-b.pending_match {window_days: 3}`, new
  unreferenced `profile-c` with `pending_has_stable_id: true` and `stable_id_field`. Every existing
  config test that relies on the fixture fails until the implementation lands (expected).
- Stubs: `types.ts` gains `IngestConfig`, `PendingMatchOverride` and the two optional `BankProfile`
  fields; `index.ts` exports both types.
- Decision [L]: `InstanceConfig.ingest` was NOT added to `types.ts`. Being required, it would break
  `pnpm typecheck` in `load.ts`, which the test-writer may not edit. The implementer adds it, plus
  `ingest: d.ingest` in `load.ts`. The tests read it through a cast (`ingestOf`) until then.
- The implementer must also update `config/example.json` (M1; not writable in the tests phase).
- No SPEC-QUESTION.

- **Phase and state:** spec done (draft, awaiting the spec gate, 2026-12-10).
- **Done:** owner interview (6 questions; every answer was the recommended default). Updated
  `src/config/SPEC.md` (§Public API types `IngestConfig` and `PendingMatchOverride`, plus
  `BankProfile.stable_id_field` and `BankProfile.pending_match`; validation rules; acceptance
  criteria M1–M12 under "Ingest matching options (T010)"; property invariants; synthetic examples;
  config options; out of scope; open questions). Acceptance criteria copied here. Commit
  "T010: hand-off spec".
- **Next step:** owner runs `pnpm task approve T010 spec` (or reject with a reason). Then comes the
  tests phase: update `fixtures/config/valid.json` and the property generator (see Decisions), and
  write tests for M1–M12.
- **Failing checks:** none run (spec-only change).
- **Files changed:** `src/config/SPEC.md`, `docs/tasks/T010-config-ingest-matching.md`,
  `docs/STATUS.md`.
- No open TEST-DISPUTE, SPEC-QUESTION or SCOPE line.

## Decisions and assumptions (with labels)

- Field names and meanings come from the ingest SPEC (T004), whose spec and merge gates have passed
  (PR #22).
- Owner decisions at the spec interview (behaviour, 2026-12-10):
  - `stable_id_field` is required when `pending_has_stable_id` is true and rejected when it is
    false. This is the same pattern as `tax.table_number`.
  - An empty `pending_match: {}` is rejected; an override must set at least one field.
  - No cross-field rule between `pending_stale_after_days` and any window. The stale flag only
    emits an event.
  - No upper bounds on the new fields beyond the safe-integer limit, as for `consent_days` and the
    other money fields.
  - `config/example.json` shows both branches: `ingest` 5 / 5000 / 10 (the ingest SPEC's synthetic
    values), `pending_match: {"window_days": 3}` on the existing card profile, and a second profile,
    not referenced by any bank, with `pending_has_stable_id: true` and
    `stable_id_field: "entry_reference"`.
  - Types: `stable_id_field?: string` and `pending_match?: PendingMatchOverride` are absent when not
    given, never `null`. `ingestRules` in `src/ingest` maps an absent `stable_id_field` to `null` and
    does the per-field merge.
- Leaving a profile unreferenced by any bank is valid under the current rules [L]; the SPEC has an
  open question about it.
- No new public fact is needed: every new field is an instance-chosen policy value, not a published
  rate or limit [L].
- Making `ingest` required makes the shared valid fixture invalid. The tests phase must therefore
  add the new fields to `fixtures/config/valid.json` (used by `tests/helpers/config.ts`
  `validConfig()` and `config.load.test.ts`) and to the T002 property generator in
  `config.properties.test.ts`. Approved tests are not edited during implementation [L].
