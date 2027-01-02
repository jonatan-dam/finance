---
id: T207
title: "Config: amounts for the tax projection and the own share of loan interest"
module: config
type: feature
risk: money
spec: src/config/SPEC.md#tax-projection
allow_deps: false
depends_on: [T142, T157]
paths: []
created: 2027-01-02
source: roadmap G11
---
## Goal
The instance config can have the optional object `tax.projection` (`as_of`, `monthly_wages_ore`, `holiday_month_wages_ore`, `holiday_pay_base_ore`) and, per loan, the optional
field `own_interest_percent`. `src/tax/SPEC.md` § Config options (T157) already fixes their names, types, limits and defaults. The functions that project the tax of a year and read the
loan interest need them. A config without them stays valid: the loader then returns null for both keys.

The spec phase first writes a new section "Tax projection" with the anchor `tax-projection` in `src/config/SPEC.md`, as T142 did for its field, with at most 12 criteria for both
parts together. Then the schema, the types (`TaxProjectionConfig` is new and exported) and `config/example.json` (synthetic values) get the fields. The spec phase also corrects the two places in
`src/loans/SPEC.md` that § Config options names: § A shared loan ("The config has no field for a share") and the line about a config field for a share under "Not planned".

Not in this task:
- The function `projectTax`, the reading of the stored interest, and any other code in `src/tax` or `src/loans`.
- A change to the year-end check: its amounts stay those of the whole loans.
- A check of `as_of` against the clock or the income year, or of one amount against another. § Config options says that there is none.
- A new or changed fact, or a value from `data/`.

## Acceptance criteria (copied from the approved SPEC section)
Every case starts from `fixtures/config/valid.json`, which stays unchanged: its `tax` has no `projection`, and neither of its two loans has
`own_interest_percent`. `J` is `{"as_of": "2030-01-15", "monthly_wages_ore": 4000000, "holiday_month_wages_ore": 1000000,
"holiday_pay_base_ore": 48000000}`. A case about a field of the object sets `tax.projection` to `J` with that field changed. "Each amount" is each
of the three fields of `J` that end in `_ore`. "Rejected at" a path means `ok: false` with exactly one issue, `invalid-schema`, at that path.
"Exactly" a number of issues at some paths means these and no others, all `invalid-schema`. Shares are compared with core `rateEquals`.

- [ ] TJ1 Approved tests: only four files change, by one line for each of seven objects. In `src/tax/withholding.card.test.ts`, what `tableTax`
      and `percentTax` return gets `projection: null,`. The loans `LOAN_F` and `LOAN_Q` in `tests/helpers/schedule-from-config.ts`, `LOAN_S` and
      `LOAN_P` in `tests/helpers/schedule-input.ts`, and the one that `loanOf` returns in `tests/helpers/stored-baseline.ts` get
      `own_interest_percent: null,`. Nothing else in these files changes, and no other approved test, helper or fixture does. If another
      approved test fails, the phase stops and reports it.
- [ ] TJ2 Example: `config/example.json` has `tax.projection` equal to `J` with `as_of` `"2026-01-15"`. Its `loans[1]` has
      `own_interest_percent` `"50"`, and `loans[0]` does not have the field. It loads with `ok: true`. The returned `projection` deep-equals the
      one in the file, and the returned shares are `parsePercent("50")` for `loans[1]` and `null` for `loans[0]`.
- [ ] TJ3 Absent and null: the fixture loads. The returned `tax` has the key `projection`, and each returned loan the key `own_interest_percent`
      (`in` is true), all with the value `null`. With `null` in the input for all three, the whole returned config deep-equals that one.
- [ ] TJ4 Present: with `J`, the returned `projection` deep-equals `J`, and the rest of the returned config is the same as without it. With
      `own_interest_percent` `"50"` on one loan, for each of the two in turn, that loan returns `parsePercent("50")`, and the rest of the
      returned config, the other loan included, is the same as without the field.
- [ ] TJ5 `as_of` accepts `"2030-01-15"`, `"2028-02-29"`, `"1999-12-31"` and `"2101-01-01"`, returned unchanged. It rejects `"2030-02-29"`,
      `"2030-13-01"`, `"2030-1-15"`, `"15.01.2030"`, `"2030-01-15T00:00:00Z"`, `" 2030-01-15"`, `"2030-01-15\n"` (a line break), `""`,
      `20300115`, `null`, `true`, `[]` and `{}` at `tax.projection.as_of`.
- [ ] TJ6 Each amount accepts `null`, `0`, `1`, `4000000` and `9007199254740991`, returned unchanged. Each rejects `-1`, `-0`, `0.5`, `2500.5`,
      `9007199254740992`, `"4000000"`, `""`, `true`, `false`, `[]`, `[4000000]` and `{}` at `tax.projection.<field>`.
- [ ] TJ7 `own_interest_percent` accepts `"0"`, `"0.01"`, `"33.33"`, `"50"`, `"99.99"`, `"100"` and `"100.00"` on `loans[0]` and on `loans[1]`.
      The returned value equals `parsePercent` of the string, so `"0"` is returned as a share of zero and not as `null`. On `loans[0]` it rejects
      `"100.01"`, `"150"`, `"-1"`, `"-0"`, `"+50"`, `"1e1"`, `"50%"`, `"50,5"`, `" 50"`, `".5"`, `"50."`, `""`, `"abc"`, `"0."` followed by 19 times
      `1`, `50`, `0.5`, `true`, `false`, `[]`, `["50"]` and `{}` at `loans[0].own_interest_percent`. `"100.01"` on `loans[1]` is rejected at
      `loans[1].own_interest_percent`.
- [ ] TJ8 Keys and kind: `J` without any one field is rejected at `tax.projection.<field>`, and `{}` gives exactly four issues, one at each field.
      `[]`, `[J]`, `"2030-01-15"`, `""`, `4000000`, `0`, `true` and `false` are rejected at `tax.projection`. `J` with one more key `note` or
      `_comment` is rejected at that key's path. `J` with `monthly_wage_ore` in place of `monthly_wages_ore` gives exactly two issues, at these
      two keys of `tax.projection`. `J` as `tax.projections`, `J` as `projection` at the top level, and `"50"` as `loans[0].own_interest` are
      rejected at `tax.projections`, `projection` and `loans[0].own_interest`.
- [ ] TJ9 No cross-field check; each of these loads, with the new fields returned unchanged: `J` with each `tax.income_year` `2000`, `2029` and
      `2100`; `J` with `holiday_month_wages_ore` `5000000`; `J` with all three amounts `null`; `J` with `tax.expected_interest_ore` `null` and
      `15000000`; `"100"` on both loans; `"50"` on `loans[0]` only, without and with `J`.
- [ ] TJ10 Together and without values: a config with `version` `2`, with `tax.projection` `{"as_of": "zz-distinct-day-zz", "monthly_wages_ore":
      987654.5, "holiday_month_wages_ore": "zz-distinct-wages-zz", "holiday_pay_base_ore": -7654321}`, and with `own_interest_percent`
      `"zz-distinct-share-zz"` on `loans[0]` and `"765.4321"` on `loans[1]`, gives exactly seven issues: at `version`, at the four fields of the
      object and at the field of each loan. No issue `message` and no `formatConfigIssues` line contains `zz-distinct`, `987654.5`, `7654321` or
      `765.4321`.
- [ ] TJ11 Types and freezing (type-level test, plus `Object.isFrozen`): `TaxProjectionConfig` is exported from `src/config/index.ts` and is exactly
      the type of `src/config/SPEC.md` § Tax projection, with four required readonly fields. `Pick<TaxConfig, "projection">` is exactly
      `{ readonly projection: TaxProjectionConfig | null }`, and `Pick<LoanConfig, "own_interest_percent">` is exactly
      `{ readonly own_interest_percent: Rate | null }`, so neither is optional in the type. In a config loaded with `J` and a share on `loans[0]`,
      the returned `tax`, its `projection` and both loans are frozen.
- [ ] TJ12 Property tests (fast-check) check every T207 invariant (`src/config/SPEC.md` § Invariants, T207). The generators cover the object absent,
      null, valid and with one invalid field; each amount null, 0, other valid amounts up to the largest safe integer, and invalid values; and, for
      each of the two loans, the share absent, null, from 0 to 100 with up to 18 decimals, above 100, and other invalid values.

## Progress / hand-off (written by /end-session)
- **Phase and state:** plan phase done; `docs/tasks/T207-plan.md` is ready for the plan gate.
- **Done:** the plan, with 4 steps and no open question (commit "T207: hand-off plan"). Before that, the tests, the type stubs and the seven lines of TJ1 (commit "T207: hand-off tests").
  - `src/config/config.tax-projection.test.ts`: TJ2 to TJ10.
  - `src/config/config.tax-projection-types.test.ts`: TJ11.
  - `src/config/config.tax-projection.properties.test.ts`: TJ12, at least one test for each of the eight T207 invariants.
  - `src/tax/withholding.card.test.ts`, `tests/helpers/schedule-from-config.ts`, `tests/helpers/schedule-input.ts` and `tests/helpers/stored-baseline.ts`: TJ1, one line in each of the seven objects.
    No other approved test, helper or fixture changed. TJ1 has no test of its own; `git diff` shows it.
  - `src/config/types.ts` and `src/config/index.ts`: `TaxProjectionConfig` and the two keys, optional in the stub only (see Decisions).
- Proof: 163 tests in 4 files pass with the throwaway implementation. Shown to fail: 156 on the stubs, 7 on 39 deliberate faults, 0 by the type check only. Not checked (names that existed before): 0.
  Slow (over 1 s): none.
- **Next step:** after the gate, the implement phase, from step 1 of the plan: move the share rule up in `src/config/schema.ts`.
- **Failing checks:** `pnpm exec vitest run src/config src/tax`: 156 tests in the three new files fail until the fields are built, as intended; the other 2908 pass. `pnpm typecheck` passes. The plan
  phase did not run the other parts of `pnpm check`, because it changed only documents.
- **Files changed:** in the plan phase `docs/tasks/T207-plan.md`, `docs/STATUS.md` and this file.

## Decisions and assumptions (with labels)
- Names, types, limits and defaults come from T157 and are not chosen again here. [V] (read in `src/tax/SPEC.md` § Config options)
- This task does not wait for the facts that the projection function needs: none of them changes the form of these fields. [V] (read in `src/tax/SPEC.md` § Rules that are not in data yet)
- Both keys are required in the types, so approved tests and helpers that write out a whole tax section or loan stop type checking. § Config options lists four files with seven objects, and each gets
  one line in the tests phase. The spec phase searches again, because code was added after T157. If the list is no longer complete, it corrects the list before the tests phase. [U]
- `fixtures/config/valid.json` stays without the new fields, so it shows that an existing config stays valid. [U]
- No message holds a value from the file, as for the other fields. [U]
- The risk is money: the amounts and the share decide the projected tax. [U]
- The list of four files with seven objects is still complete. Checked in the spec phase with the TypeScript compiler, with the new types and schema fields in memory only: with the two keys required,
  the type check fails, and with the seven lines it gives no error. The tests themselves were not run with the new fields, so the proof of the tests phase still has to show that no other one fails. [L]
- The accepted and rejected values of TJ3 to TJ8 and TJ10, most of TJ9 and the freezing of TJ11 were tried the same way, on the real loader with the new fields in memory: all behaved as the criteria say. [L]
- 12 criteria for both parts together, so the task is not split: they share the approved files, the example and the type check. [U]
- `tax.projection` also accepts an explicit `null`, and so does `own_interest_percent`, because T157 gives both the type "or null". [V] (read in `src/tax/SPEC.md` § Config options)
- The rule of `own_interest_percent` is that of `planner.savings.percent`: the same kind of share, and a check that exists already. [U]
- In the example, the share is on `loans[1]`, which already shows the other options, so `loans[0]` still shows the defaults. `as_of` is in the example's income year 2026. [U]
- In `src/loans`, the comment on `amountsOf` ("no share of a loan is known") stays in the SPEC and the code: this task changes no code there. For that check it still holds, because it reads no share. [U]
- No new fact: the two open questions are about facts that T157 already added. [V] (read in `data/facts.json`)
- The two keys are optional in the type stub only, because the loader returns the schema's output and required keys would fail `pnpm typecheck` before the schema has them. Two tests of TJ11 fail until
  the keys are required. T099 and T142 did the same. [U]
- The proof ran the type check, lint and all other tests with the keys required: no approved test fails because of them, so the seven lines of TJ1 are enough. [L]
- The rejection tests first check that valid values load, because today's schema rejects the unknown keys at some of the same paths. [U]
- The share uses the existing rule `percentShare` of the planner options, moved up in the schema file because `loan` stands before it. Its message text stays as it is. [U]
- The generated dates have years from 0001 to 9999, and the generated shares have no extra leading zeros: the criteria say nothing about year 0000 or about such zeros. [U]
