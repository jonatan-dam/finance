---
id: T099
title: "Config: the interest that the tax card counts on"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#tax-card-interest
allow_deps: false
depends_on: [T097]
paths: []
created: 2026-12-27
source: roadmap G5
---
## Goal
The instance config can hold the deductible interest that the tax card for `tax.income_year` counts on. This adds the optional field
`tax.card_interest_ore` (Money or null, default null), which `src/tax/SPEC.md` § Config options (T097) defines, to the SPEC, schema and
types of `src/config` and to `config/example.json` (synthetic values). A config without the field stays valid, and the loader then
returns null, so `TaxConfig` always has the field. It is the first follow-up task of the tax-card gap in `src/tax/SPEC.md` § Out of
scope. The spec phase writes a new section § Tax card interest in `src/config/SPEC.md` first, because that SPEC rejects unknown keys.

Not in this task:
- Computing the gap (`taxCardGap` of `src/tax`), showing it, or the alert for it. Each has its own follow-up task.
- A change to `tax.expected_interest_ore`, `tax.income_year` or `alerts.tax_card_gap_ore`, or a check across these fields.
- Computing the amount from the factor of the facts `tax.card.interest_factor.<year>`.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `tax` has no `card_interest_ore`, and its
`expected_interest_ore` is `null`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at
that path.

- [ ] TI1 Approved tests: only `src/tax/withholding.card.test.ts` changes. Its two helpers `tableTax` and `percentTax`
      build a `TaxConfig`, so each gets the line `card_interest_ore: null`. Nothing else in that file changes, and no
      other approved test, helper or fixture does. If another approved test fails, the phase stops and reports it.
- [ ] TI2 Example: `config/example.json` has `tax.card_interest_ore` `10000000`, and its `tax.expected_interest_ore`
      stays `null`. It loads with `ok: true`, and the returned `tax` has the same two values.
- [ ] TI3 Absent and null: the fixture loads, and the returned `tax` has the key `card_interest_ore` (`in` is true) with
      the value `null`. With `card_interest_ore` `null` in the input, the whole returned config deep-equals that one.
- [ ] TI4 `tax.card_interest_ore` accepts `0`, `1`, `10000000` and `9007199254740991`. Each is returned unchanged, and the
      rest of the returned config is the same as without the field.
- [ ] TI5 `tax.card_interest_ore` rejects `-1`, `-0`, `0.5`, `2500.5`, `9007199254740992`, `"10000000"`, `""`, `true`,
      `false`, `[]`, `[10000000]` and `{}` at `tax.card_interest_ore`.
- [ ] TI6 Keys: `tax.card_interest` `10000000` (misspelled) is rejected at `tax.card_interest`. With `card_interest_ore`
      `10000000` and no `expected_interest_ore`, the config is rejected at `tax.expected_interest_ore`, which stays
      required.
- [ ] TI7 No cross-field check; each of these loads, with both amounts returned unchanged: `card_interest_ore` `10000000`
      with `expected_interest_ore` `null`, `0`, `5000000`, `10000000` and `15000000`; `card_interest_ore` `null` with
      `expected_interest_ore` `15000000`; `card_interest_ore` `10000000` with `withholding` `"percent"`,
      `withholding_percent` `"30"` and no `table_number`; `card_interest_ore` `10000000` with `finnmark_zone` `true`.
- [ ] TI8 Together and without values: a config with `version` `2` and `card_interest_ore` `987654.5` gives exactly two
      issues, at `version` and at `tax.card_interest_ore`. With `card_interest_ore` `"zz-distinct-interest-zz"` instead,
      the paths are the same. No issue `message` and no `formatConfigIssues` line contains `987654.5` or
      `zz-distinct-interest-zz`.
- [ ] TI9 Types and freezing (type-level test, plus `Object.isFrozen`): `Pick<TaxConfig, "card_interest_ore">` is exactly
      `{ readonly card_interest_ore: Money | null }`, so the field is not optional in the type. In a loaded config with
      `card_interest_ore` `10000000`, the returned `tax` is frozen.
- [ ] TI10 Property tests (fast-check) check every T099 invariant (`src/config/SPEC.md` § Invariants, T099). The
      generators cover `card_interest_ore` absent, null, 0, other valid amounts up to the largest safe integer, and
      invalid values.

## Progress / hand-off (written by /end-session)
- **Phase and state:** tests done, waits for the tests gate.
- **Done:** the tests and the type stub (commit "T099: hand-off tests"):
  - `src/config/config.card-interest.test.ts`: TI2 to TI8.
  - `src/config/config.card-interest-types.test.ts`: TI9 (the exact type, compiled at test time, and freezing).
  - `src/config/config.card-interest.properties.test.ts`: TI10, one property per T099 invariant.
  - `src/tax/withholding.card.test.ts`: TI1, the line `card_interest_ore: null` in its two helpers and nothing else.
  - Proof: 47 tests in 4 files pass with the throwaway implementation. Shown to fail: 23 on the stubs, 18 on 19 deliberate faults, 6 by
    the type check only. Not checked (names that existed before): 0. Slow (over 1 s): none.
- **Next step:** the tests gate, then the plan phase. The implementation also makes `card_interest_ore` required in `TaxConfig`, removes
  the stub comment there, and adds the amount to `config/example.json` (TI2).
- **Failing checks:** `pnpm test`: 23 of the new tests fail until the field is built, as intended. `pnpm typecheck` and
  `pnpm fixtures:check` pass.
- **Files changed:** the four test files above, `src/config/types.ts`, `docs/tasks/T099-config-card-interest.md`, `docs/STATUS.md`.

## Decisions and assumptions (with labels)
- The name, type, default and example come from `src/tax/SPEC.md` § Config options and are not chosen again here. [V] (read there)
- The risk is money: the field is an amount that decides a gap in tax. [U]
- The amount is validated like `tax.expected_interest_ore` (integer øre, ≥ 0). Null means unknown and 0 is a known amount. [U]
- `src/tax/withholding.card.test.ts` builds a `TaxConfig` in two helpers without the new field, so its type check fails once the field is
  required in the type. The new SPEC section names that file, so that the tests phase may add the field there. The spec phase checks
  whether other approved tests build a `TaxConfig` or compare a whole returned config with its input. [L]
- `fixtures/config/valid.json` stays without the field, so it shows that an existing config stays valid. [U]
- Checked in the spec phase by searching and reading the tests, not by running them with the new field: no other approved test builds a
  `TaxConfig`, and none compares a whole returned config or `tax` section with its input. TI1 therefore names one file. [L]
- The spec run was unattended, so there was no interview. These choices were made without the owner: [U]
  - An amount without the other one, or one that may belong to another year, loads without a message. Config has no warning channel.
  - The example config gets the card's amount only. Its expected interest stays null, because this task does not change that field.
  - A misspelled key gives one issue, at the unknown key. The absent field gives none, because it is optional.
- The JSON number `-0` is rejected, because core `isMoney` refuses it and the other money fields use the same rule. [V] (read in
  `src/core/money.ts` and `src/config/schema.ts`)
- `src/tax/SPEC.md` and `src/alerts/SPEC.md` still say that the field is new or does not exist yet. That is right until this task is
  built, so the spec phase leaves it. T100 is the next task there and should correct those lines. [U]
- 10 acceptance criteria (TI1 to TI10), so the task is not split. [U]
- No new fact and no ADR is needed. [L]
- The field is optional in the type stub only, because the loader returns the schema's output and a required field would fail
  `pnpm typecheck` before the schema has it. The type test of TI9 fails until the field is required. T038 did the same. [U]
- The proof ran all other tests with the new field: no other approved test fails because of it, so TI1 rightly names one file. [L]
