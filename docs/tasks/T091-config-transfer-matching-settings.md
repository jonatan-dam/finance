---
id: T091
title: "Config: transfer matching settings"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#transfer-matching-options
allow_deps: false
depends_on: []
paths: []
created: 2026-12-27
source: roadmap G4
---
## Goal
The instance config can say how many days may lie between the booking dates of the two sides of a transfer. This adds the optional
section `reconcile`, with exactly the field `transfer_match_days` (an integer from 0 to 31), to the SPEC, schema and types of
`src/config` and to `config/example.json` (synthetic value), as `src/reconcile/SPEC.md` § Config options (T086) defines it.
`src/config/index.ts` exports the type `ReconcileConfig`. A config without the section stays valid. It is the first follow-up task of
transfer matching in `src/reconcile/SPEC.md` § Out of scope. The spec phase writes a new section in `src/config/SPEC.md` first,
because that SPEC rejects unknown keys.

Not in this task:
- Reading the setting: `findTransfers` of `src/reconcile` does that (T092).
- A change to the settings of the balance check (T087) or to `alerts.balance_mismatch_tolerance_ore`.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged and has no `reconcile` key. `T` is
`{"transfer_match_days": 3}`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that
path.

- [ ] RC1 Approved tests: no approved test, helper or fixture changes, because none lists all top-level keys of the
      config. If an approved test fails, the phase stops and reports it.
- [ ] RC2 Example: `config/example.json` has `reconcile` equal to `T`. It loads with `ok: true`, and the returned
      `reconcile` deep-equals `T`.
- [ ] RC3 Without the section: the fixture loads, and the returned config has no `reconcile` key (`in` is false). With
      `reconcile` `T` added it also loads, the returned `reconcile` deep-equals `T`, and every other key of the
      returned config is the same as without it.
- [ ] RC4 `reconcile.transfer_match_days` accepts `0`, `1`, `3`, `30` and `31`, each returned unchanged. It rejects
      `-1`, `32`, `1.5`, `30.5`, `9007199254740992`, `"3"`, `""`, `null`, `true`, `[3]` and `{}` at
      `reconcile.transfer_match_days`.
- [ ] RC5 `reconcile` as a whole: `null`, `[]`, `"x"`, `3` and `true` are rejected at `reconcile`. `{}` is rejected at
      `reconcile.transfer_match_days`. `T` with an extra key `note` is rejected at `reconcile.note`.
      `{"transfer_match_day": 3}` gives exactly two `invalid-schema` issues, one at `reconcile.transfer_match_day` and
      one at `reconcile.transfer_match_days`.
- [ ] RC6 No cross-field check; each of these loads: `T` after `accounts[1]` and `loans[1]` are removed, so that one
      account is left; `transfer_match_days` `31` with `ingest.pending_match_window_days` `0`; `transfer_match_days`
      `0` with `ingest.pending_match_window_days` `100`; `T` with `profile-b` `balance_check`
      `{"includes_pending": false, "sign": "owed_negative"}`.
- [ ] RC7 Together and without values: a config with `version` `2` and `transfer_match_days` `987654.5` gives exactly
      two issues, at `version` and at `reconcile.transfer_match_days`. With `transfer_match_days`
      `"zz-distinct-days-zz"` instead, the paths are the same. No issue `message` and no `formatConfigIssues` line
      contains `987654.5` or `zz-distinct-days-zz`.
- [ ] RC8 Types and freezing (type-level test, plus `Object.isFrozen`): `ReconcileConfig` is exported from
      `src/config/index.ts` and is exactly `{ readonly transfer_match_days: number }`. `InstanceConfig` has
      `readonly reconcile?: ReconcileConfig`. In a loaded config with `T`, the returned `reconcile` is frozen.
- [ ] RC9 Property tests (fast-check) check every T091 invariant (`src/config/SPEC.md` § Invariants, T091). The
      generators cover `reconcile` absent, valid and invalid, and integers inside, at and outside both bounds.

## Progress / hand-off (written by /end-session)
- **Phase and state:** implement phase done; all 3 steps of the plan are built, without a deviation.
- **Done:** the schema and the loader (commit "T091: validate and return the transfer matching section"), and the example (commit
  "T091: add the transfer matching section to the example config"). RC1: this phase changed no test, helper, fixture or SPEC
  (`git diff`). Before it, in the tests phase, the type `ReconcileConfig`, its export and `InstanceConfig.reconcile`, and three
  test files (commit "T091: hand-off tests"):
  - `src/config/config.transfer-matching.test.ts`: RC2 to RC7.
  - `src/config/config.transfer-matching-types.test.ts`: RC8.
  - `src/config/config.transfer-matching.properties.test.ts`: RC9, one property for each of the six T091 invariants.
  - RC1 needs no test of its own: no approved test, helper or fixture changed, and the proof run found no approved test that the
    change breaks.
- Proof: 45 tests in 3 files pass with the throwaway implementation. Shown to fail: 37 on the stubs, 8 on 17 deliberate faults, 0 by
  the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the review of the branch, then the merge gate.
- **Failing checks:** `pnpm test`: 9 tests fail, all of them B11 and B14 of `src/actual-sync`, which fail inside the AI sandbox only.
  They would stop `pnpm check` halfway, so its parts were run one by one, as step 3 of the plan says: `typecheck`, `lint`,
  `format:check`, `test:tools`, `test:golden`, `fixtures:check`, `secrets:scan` and `public:check` pass.
- **Files changed:** `src/config/schema.ts`, `src/config/load.ts`, `config/example.json`,
  `docs/tasks/T091-config-transfer-matching-settings.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The names, the type, the range and what happens without the section come from `src/reconcile/SPEC.md` § Config options and are not
  chosen again here. [V] (read there)
- No default is filled in, neither for the section nor for the field: without the section, transfers are `not-configured`. [V] (read
  there)
- The upper bound 31 is a technical range check, not a bank's limit, so it is no fact in `data/`. [V] (read there)
- The risk is money: the setting decides which stored records are shown as one transfer. [U]
- No approved test lists all keys of the config, so none has to change, says `src/reconcile/SPEC.md` § Out of scope. The spec phase
  checks this once more. If one does list them, the new SPEC section names it. [U]
- `fixtures/config/valid.json` stays without the section, so it shows that an existing config stays valid, as in T087. [U]
- `src/reconcile/SPEC.md` § Config options says that the section is not in `src/config` yet. T092 corrects that text. [U]
- Checked in the spec phase by searching and reading the tests, not by running them with the new section: the type tests look at
  single fields of `InstanceConfig`, the tests of the example config look only at the fields they name, and no test compares the
  list of top-level keys. RC1 therefore allows no change to an approved test. [L]
- The spec run was unattended, so there was no interview. These choices were made without the owner: [U]
  - A section that has no effect, such as with one account, loads without a message, as in T087. Config has no warning channel.
  - There is no rule between `transfer_match_days` and the day counts of `ingest`, because those match a pending item with its
    booking in one account.
  - A misspelled key gives two issues, the unknown key and the missing one. The installed zod reports both. [V] (local run,
    2026-12-27)
- 9 acceptance criteria (RC1 to RC9), so the task is not split. [U]
- No new fact and no ADR is needed. [L]
- Tests phase: the SPEC does not name the JSON number `-0`. It equals 0 by value, so the property tests do not treat it as invalid,
  and no test covers it on purpose. [U]
