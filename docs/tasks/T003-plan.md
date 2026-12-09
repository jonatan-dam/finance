# Plan: T003 Tax 2026 withholding with golden tests

Spec: `src/tax/SPEC.md#withholding` (Rules, Sources, Synthetic examples) and `src/config/SPEC.md`
(T003 tax fields). ADR 0008. Approved tests: listed in the task's Progress (tests phase); they are
frozen. Type `feature`, risk `money`, `allow_deps: false`: no new dependency.

## Steps (at most 7)

1. **Config fields** (`src/config`, T003 change): `src/config/types.ts`, `src/config/schema.ts`,
   `src/config/rules.ts`, `config/example.json`.
   - `TaxConfig` gains `holiday_pay_month: number` (always set after load), `half_tax_month: 11 | 12`,
     `holiday_pay_rule: "holiday-pay-exempt" | "month-pay-exempt"`.
   - Schema: `holiday_pay_month` integer 1–12 with `.default(DEFAULT_HOLIDAY_PAY_MONTH)` (named
     constant beside the other SPEC bounds in `schema.ts`, value 6, comment "SPEC default, a common
     choice [U], not a rule"); `half_tax_month` `z.union([z.literal(11), z.literal(12)])`;
     `holiday_pay_rule` enum. Each with an error message in the existing style.
   - `rules.ts`: when the raw input *has* `tax.holiday_pay_month` and it equals `tax.half_tax_month`,
     add `invalid-schema` at `tax.holiday_pay_month`, so the default never clashes.
   - `config/example.json`: add `"holiday_pay_month": 6, "half_tax_month": 12,
     "holiday_pay_rule": "holiday-pay-exempt"`.
   Done when `pnpm test -- src/config` passes, including `config.tax-withholding.test.ts` and the
   existing config tests that read `fixtures/config/valid.json`.

2. **Table parser** (internal): new `src/tax/tables.ts`. Exports `parseWithholdingTables` and, for the
   module only, an internal `Tables` class (see Design notes) with `series(table, period)` and a
   lower-bound binary search. Field slicing per fact `tax.withholding.text_table_format` (cite the id
   beside the layout constants). Line pass in file order, with an early return on the first error:
   18-digit check, then period code, then table type, then duplicate (table, period, basis).
   After the pass: `empty` if there were no lines, then sort each series by basis and check
   `not-monotone` in table order, then period-code order. Then apply `options.tables`.
   Done when `pnpm test -- src/tax/withholding.parse.test.ts` passes.

3. **Rules** (internal): new `src/tax/rules.ts` with `withholdingRules` and an internal `Rules` class
   (year, `Tables | null`, precomputed frozen source lists). Order: `taxYear(data, year)` →
   `missing-year`; `status === "proposal"` → `proposal-year`; `tables.year !== year` →
   `table-year-mismatch`; then the eight rule fact ids, with `<year>` built from the argument and
   checked in sorted order; the first one with label `?`, or absent from the data, gives
   `unknown-value`. Look facts up through `allFacts(data.facts)` (or catch `UnknownFactError`), not
   `getFact` alone, which throws.
   Done when `pnpm test -- src/tax/withholding.rules.test.ts` passes.

4. **Card and period withholding**: new `src/tax/card.ts` (`cardFromConfig`) and
   `src/tax/period.ts` (`periodWithholding`, plus internal `halfDownToKrone`/`floorKrone` helpers).
   Follow SPEC § Period withholding, steps 1–6, exactly. Percentage: `roundTo(gross, KRONE,
   "floor")`, then `multiply(..., percent, "floor")`, then `roundTo(..., KRONE, "floor")`. Table:
   `no-tables`, then `unknown-table`, then `no-period-in-table`, then `above-table`; then a lower-bound
   lookup (smallest basis ≥ gross, in øre) and the cap (line amount > gross → `roundTo(gross, KRONE,
   "floor")`, `capped: true`). `basis.sources` comes from the precomputed lists in `Rules`.
   Done when `pnpm test -- src/tax/withholding.card.test.ts src/tax/withholding.period.test.ts`
   passes.

5. **Month and year withholding**: new `src/tax/month.ts` (`monthWithholding`, `yearWithholding`).
   Order: month not an integer in 1–12 → throw `RangeError`; negative `wages`, then `holidayPay` →
   `negative-amount`; `holidayPay > 0` outside `holidayPayMonth` → `holiday-pay-outside-month`;
   then the holiday-pay-month, half-tax-month or ordinary rule per SPEC § Month withholding. For the
   half-tax month with a table card, halve the period result's amount with `halfDownToKrone`
   (`appliedTo` = wages; `lineBasis` and `capped` from the period result). With a percentage card,
   call period withholding on `halfDownToKrone(wages)`. Year: months 1–12, first error returned,
   `total = sum(...)`.
   Done when `pnpm test -- src/tax/withholding.month.test.ts` passes.

6. **Public index and invariants**: `src/tax/index.ts` becomes re-exports only (types from
   `./types.js`, functions from the new files). Remove the stub `eslint-disable`. Make the property,
   exports and boundaries suites pass: no import outside `./*` and `../{core,config,facts}/index.js`,
   no `node:`/`process`/`console`/clock, no numeric literal outside the structural set
   (0–12, 18, 100), no year literal.
   Done when `pnpm test -- src/tax` passes in full and `pnpm lint` is clean.

7. **Golden run and full check**: run `pnpm test:golden`, which needs the zip at
   `.cache/golden/alletabelleneienfiltilskatteetatenno.zip` (see Risks). Record its run time, and the
   lines, series and tables it prints, in Progress. Then run `pnpm check`.
   Done when the golden suite passes with zero mismatches, not skipped, and `pnpm check` is green.
   If the file is still missing, record the skip in Progress as an open item for the owner; do not
   mark the golden criteria met.

## Design notes (for the implementer)

- **Opaque types:** `WithholdingTables` and `WithholdingRules` are branded types. Return instances
  of the internal `Tables`/`Rules` classes cast through `unknown`, and unwrap them with an
  `instanceof` check that throws `TypeError` on a foreign value. This is the same pattern as
  `FactIndex` in `src/facts/lookup.ts`.
- **Storage:** `Map<tableNumber, Map<PayPeriod, { bases: Int32Array; amounts: Int32Array }>>` in øre.
  The largest 6-digit NOK value × 100 = 99 999 900 < 2³¹ [V, arithmetic]. Plain number arrays are
  fine too. The binary search returns the first index with `bases[i] >= gross`.
- **Speed:** the parser handles about 1.06 million lines (fact `tax.withholding.text_table_format`
  [V]) and the golden test makes about 3 million `periodWithholding` calls (golden `TIMEOUT` is 600 s).
  Avoid a regex and `slice` + `Number` per field per line if practical: char codes for the digit check
  and the field values. Never sort or allocate source lists per call; precompute the eight
  (method × month-rule) lists once in `withholdingRules`, sorted, unique and frozen.
- **Duplicate detection:** use a per-series `Set<number>` of bases during the line pass, so that
  `duplicate-line` is found in file order together with the other line errors. Sorting afterwards and
  comparing neighbours would miss a duplicate that comes before a later bad line.
- **Line splitting:** split on `\n`, strip one trailing `\r` per line, drop one final empty element.
  If the text is then `""` or a single empty line (`""`, `"\n"`, `"\r\n"`), return `empty`. Any other
  empty line is `bad-line`.
- **Literals:** `KRONE = 100` (øre per krone, structural) and the field offsets/widths 0, 4, 5, 6, 12,
  18 are all in the boundaries test's structural set. Halving is `toOre(roundTo(m, 2 * KRONE,
  "floor")) / 2`: exact, and the result is a multiple of 100. Write it this way so that no `200` or
  `0.5` literal appears. Map period codes through an ordered `PERIODS` array indexed by code − 1, and
  check that the table type equals `"0"` (both format constants; cite the fact ids).
- **Card:** `TaxConfig.holiday_pay_month` is `number` in the config type. Narrow it to `Month` with a
  range check that throws `RangeError` (the loader guarantees 1–12). `withholding: "table"` without
  `table_number` (or `"percent"` without `withholding_percent`) cannot pass the loader. Throw
  `TypeError` there instead of inventing a default.

## Decisions on open spec questions (labelled; none tested)

- `"\r\n"` alone is `empty`, like `"\n"` [decision: "only a newline" includes CRLF].
- A line with both a bad period code and a bad table type gives `unknown-period-code` (fields
  checked in column order) [decision].
- A rule fact absent from `data/facts.json` (for example a future year's
  `table_number_scheme.<year>`) gives `unknown-value` naming that id, not a throw: it is a data
  failure, and the result type covers it [decision].
- `options.tables`: `duplicate-line` and `not-monotone` are checked over all series before the filter
  drops any ("all lines are still validated") [decision].
- A hand-built card with `holidayPayMonth === halfTaxMonth` makes `monthWithholding` throw
  `RangeError`. It is a programmer error, and the config loader rejects it [decision]. No approved
  test builds such a card.

## Files to touch

- `src/config/types.ts`: three new `TaxConfig` fields.
- `src/config/schema.ts`: schema for the three fields; `DEFAULT_HOLIDAY_PAY_MONTH` and month bounds as
  named constants.
- `src/config/rules.ts`: explicit `holiday_pay_month` equal to `half_tax_month` → issue at
  `tax.holiday_pay_month`.
- `config/example.json`: the three fields with synthetic values.
- `src/tax/tables.ts` (new): parser, `Tables`, lookup.
- `src/tax/rules.ts` (new): `withholdingRules`, `Rules`, source lists.
- `src/tax/card.ts` (new): `cardFromConfig`.
- `src/tax/period.ts` (new): `periodWithholding`, krone rounding helpers.
- `src/tax/month.ts` (new): `monthWithholding`, `yearWithholding`.
- `src/tax/index.ts`: re-exports only; stub bodies and the `eslint-disable` removed.
- `src/tax/types.ts`: unchanged unless the type check needs a non-exported helper type, which goes
  in the new files instead.
- `docs/tasks/T003-tax-2026-withholding.md` (Progress), `docs/STATUS.md` at hand-off.

Not touched: any test file, `tests/helpers/*`, `tests/golden/*`, fixtures, `data/`, SPEC files.

## Acceptance criteria

Exports and boundaries
- [ ] Index exports exactly the SPEC names: step 6, `src/tax/withholding.exports.test.ts`.
- [ ] Imports only core/config/facts indexes, no I/O, no literals: step 6,
      `src/tax/withholding.boundaries.test.ts`.

Parsing
- [ ] LF/CRLF, with or without a final newline, identical lookups: step 2, `withholding.parse.test.ts`.
- [ ] Shuffled lines give identical lookups: step 2, `withholding.parse.test.ts`,
      `withholding.properties.test.ts`.
- [ ] Not exactly 18 digits → `bad-line` with its 1-based line: step 2, `withholding.parse.test.ts`.
- [ ] `unknown-period-code` / `unknown-table-type` with line and code: step 2,
      `withholding.parse.test.ts`.
- [ ] `duplicate-line` names the second line: step 2, `withholding.parse.test.ts`.
- [ ] `not-monotone` names the table and period: step 2, `withholding.parse.test.ts`.
- [ ] Empty text or only a newline → `empty`: step 2, `withholding.parse.test.ts`.
- [ ] `options.tables` filter; a bad line in a filtered-out table still fails: step 2,
      `withholding.parse.test.ts`.

Rules
- [ ] `ok: true` for 2026 with tables and with null: step 3, `withholding.rules.test.ts`.
- [ ] `missing-year`: step 3, `withholding.rules.test.ts`.
- [ ] `proposal-year`: step 3, `withholding.rules.test.ts`.
- [ ] `table-year-mismatch`: step 3, `withholding.rules.test.ts`.
- [ ] Each of the eight facts at `?` → `unknown-value`; first in sorted order: step 3,
      `withholding.rules.test.ts`.

Card
- [ ] `"table"` / `"percent"` config mapping: steps 1 and 4, `withholding.card.test.ts`.
- [ ] `holidayPayMonth` 6 when absent: steps 1 and 4, `withholding.card.test.ts`,
      `src/config/config.tax-withholding.test.ts`.

Period withholding (golden)
- [ ] `sources.json` pins the zip and the entry; `node:zlib` extraction; checksum mismatch fails:
      already met by the tests phase (pins and helper); confirmed in step 7, `pnpm test:golden`.
- [ ] The whole file parses, no filter: steps 2 and 7, `tests/golden/withholding-2026.test.ts`.
- [ ] Every line: amount, `lineBasis`, `capped` false, zero tolerance: steps 2, 4 and 7, golden test.
- [ ] Previous basis + 1 øre → this line, amount = min(line, floor krone): steps 4 and 7, golden test.
- [ ] Highest basis + 1 øre → `above-table`: steps 4 and 7, golden test.
- [ ] Tables 0100/0101 day periods → `no-period-in-table`: steps 4 and 7, golden test.
- [ ] Fails on zero lines or a missing `PayPeriod`; prints counts: step 7, golden test (test code,
      already written).
- [ ] Mismatch message with counts and the first 20: step 7, golden test (test code).
- [ ] Missing file: skip locally with the message, fail under `CI`: step 7, golden test (test code);
      check with `pnpm test:golden` and `CI=1 pnpm test:golden` while the file is absent.
- [ ] Nothing fetched is committed; `.cache/` ignored: step 7, golden test and `pnpm public:check`.

Period withholding (unit)
- [ ] `gross` 0 → amount 0 for every period: step 4, `withholding.period.test.ts`.
- [ ] Negative `gross` → `negative-amount`: step 4, `withholding.period.test.ts`.
- [ ] Between lines → the higher line; below the first → the first: step 4,
      `withholding.period.test.ts`, `withholding.properties.test.ts`.
- [ ] Line amount above gross → floor krone, `capped: true`: step 4, `withholding.period.test.ts`.
- [ ] Table card with null tables → `no-tables`: step 4, `withholding.period.test.ts`.
- [ ] `unknown-table`, `no-period-in-table`, `above-table`: step 4, `withholding.period.test.ts`.
- [ ] Percentage card rule, `lineBasis` null, works without tables: step 4,
      `withholding.period.test.ts`.
- [ ] `basis.sources` per case, sorted, unique and existing: steps 3 and 4,
      `withholding.period.test.ts`, `withholding.month.test.ts`.

Month and year withholding
- [ ] Ordinary month equals the period result with `monthRule: "ordinary"`: step 5,
      `withholding.month.test.ts`.
- [ ] Half-tax month, table card: step 5, `withholding.month.test.ts`.
- [ ] Half-tax month, percentage card: step 5, `withholding.month.test.ts`.
- [ ] Holiday-pay month, both rules, both card types: step 5, `withholding.month.test.ts`.
- [ ] `holiday-pay-outside-month`; `negative-amount` with wages checked first: step 5,
      `withholding.month.test.ts`.
- [ ] `yearWithholding` gives 12 entries, the total, and the lowest-month error: step 5,
      `withholding.month.test.ts`, `withholding.properties.test.ts`.
- [ ] Month outside 1–12 → `RangeError`: step 5, `withholding.month.test.ts`.

Config
- [ ] `holiday_pay_month` optional, 1–12: step 1, `src/config/config.tax-withholding.test.ts`.
- [ ] `half_tax_month` required, 11 or 12: step 1, `config.tax-withholding.test.ts`.
- [ ] An explicit `holiday_pay_month` equal to `half_tax_month` is rejected: step 1,
      `config.tax-withholding.test.ts`.
- [ ] `holiday_pay_rule` required, two values: step 1, `config.tax-withholding.test.ts`.
- [ ] `config/example.json` carries the three fields and loads: step 1,
      `config.tax-withholding.test.ts`, `config.boundaries.test.ts`.

## Risks

- **Golden file not at the expected path:** a local copy exists under `.cache/golden/2026/`, but the
  test reads `.cache/golden/<zip name>`, so the golden suite is skipped locally. The implementer role
  cannot write `.cache/` (guard). Mitigation: the owner runs `pnpm golden:fetch` before or during the
  implement phase; step 7 records a skip as open rather than as met. CI always fetches, so the merge
  gate still runs it [V: `package.json` script, test code].
- **Golden run time** [?]: about 1.06 M lines and about 3 M lookups. Mitigation: char-code parsing,
  typed arrays, binary search, precomputed sources (Design notes). Record the measured time in step 7.
  If parse plus lookups exceed about 60 s, profile before touching anything else. The test timeout of
  600 s is frozen test code.
- **Scope across modules:** step 1 changes `src/config` and `config/example.json`, outside
  `module: tax`. The SPEC lists these as T003 changes (§ Config, `src/config/SPEC.md`). If the guard
  blocks the implementer there, stop and report; do not work around it.
- **Existing instance configs fail to load** until they add `half_tax_month` and `holiday_pay_rule`
  [decision, recorded in the task]. Outside the repo; the owner updates their private config. Flag it
  in the merge notes.
- **Unverified rules in the SPEC:** the "at or above" lookup [U], the cap at gross [U], the unit whole
  NOK [U] and the half-tax rule [L]. The plan implements the SPEC as written; the golden test cannot
  detect a wrong unit or a wrong between-lines rule (ADR 0008). Fact
  `tax.withholding.amount_above_pay_rule` is still open [?] (owner: `pnpm task facts
  tax.withholding.amount_above_pay_rule`).
- **Literal check false positives:** any numeric literal equal to a value in `data/` fails the
  boundaries test. Mitigation: keep all numbers within 0–12, 18 and 100, and build the others from
  named constants (Design notes).
- **Size:** 7 steps fit one session if the parser is right the first time. If the context limit
  comes first, hand off after step 5; steps 6–7 resume cleanly in a fresh session. No split is
  needed.

## Check commands

- `pnpm check:fast` after each step; plus the per-step `pnpm test -- <file>` named under each step.
- `pnpm test:golden` (and `CI=1 pnpm test:golden` only to see the missing-file failure, when the file
  is absent).
- `pnpm check` before `/end-session`.
