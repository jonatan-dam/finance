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

- **Phase and state:** plan done (2026-12-11), ready for the plan gate. The spec gate passed
  2026-12-10 and the tests gate 2026-12-11.
- **Done:** `docs/tasks/T010-plan.md`, 5 steps: (1) zod schema for `ingest`, `pending_match` and
  `stable_id_field` in `schema.ts`; (2) the stable-id pairing and non-empty `pending_match` rules in
  `rules.ts`; (3) `InstanceConfig.ingest` in `types.ts` and `ingest: d.ingest` in `load.ts`;
  (4) the T010 fields in `config/example.json`; (5) `pnpm check`. Commit "T010: hand-off plan".
- **Next step:** owner runs `pnpm task approve T010 plan`; then the implement phase follows the plan.
- **Failing checks:** `pnpm test -- src/config`: the approved T010 tests and the fixture-based
  config tests fail until implementation (expected, unchanged since the tests phase).
- **Files changed:** `docs/tasks/T010-plan.md`, `docs/tasks/T010-config-ingest-matching.md`,
  `docs/STATUS.md`.
- Earlier phases: the spec (commit "T010: hand-off spec") and tests (commit "T010: hand-off tests")
  are done. The test-writer left `InstanceConfig.ingest` out of `types.ts` on purpose, and
  `config/example.json` unchanged. Both are plan steps 3 and 4.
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
- Plan (2026-12-11): the stable-id pairing and the non-empty `pending_match` check go in `rules.ts`,
  not in zod refinements. Zod skips object refinements once an object has an issue, and M9 needs
  every issue reported [L].
- The `src/config/SPEC.md` status line still reads "draft, awaiting spec gate", though the spec
  gate passed on 2026-12-10 [V] (approvals log). The owner or the merge step should update it.
