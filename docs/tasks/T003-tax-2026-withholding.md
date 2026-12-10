---
id: T003
title: Tax 2026 withholding with golden tests
module: tax
type: feature
risk: money
spec: src/tax/SPEC.md#withholding
effort: high
allow_deps: false
paths: []
created: 2026-12-06
---
## Goal

Implement table withholding for income year 2026 in `src/tax` from published rules and
`data/tax/2026.json`. Golden tests compare against Skatteetaten's withholding tables in text format.
`pnpm golden:fetch` downloads them to `.cache/` and verifies a pinned SHA-256; the tables are never
committed. Tests skip with a clear message when the file is missing locally; CI always fetches, so it
never skips.

## Acceptance criteria (copied from the SPEC section)

From `src/tax/SPEC.md` § Acceptance criteria › Withholding (T003), draft awaiting the spec gate
(rewritten 2026-12-09 for table lookup, ADR 0008).

Exports and boundaries
- [ ] `src/tax/index.ts` exports exactly the Withholding names in the SPEC (types and functions), and
      nothing else from this module is imported from outside.
- [ ] `src/tax` imports only `src/core/index.ts`, `src/config/index.ts` and `src/facts/index.ts`, does
      no I/O, and has no rate, limit or tax literal (boundaries test).

Parsing (synthetic text fixtures)
- [ ] A synthetic table text parses with `ok: true`; with LF and with CRLF line endings, and with or
      without a final newline, the results give identical lookups.
- [ ] Shuffling the lines of a synthetic text gives identical lookups for every line.
- [ ] A line that is not exactly 18 digits (17 digits, 19 digits, a letter, an empty line in the middle)
      gives `{ kind: "bad-line", line }` with the 1-based line number.
- [ ] Period code `0`, `8` or `9` gives `unknown-period-code`; table type other than `0` gives
      `unknown-table-type`; both name the line and the code.
- [ ] The same table, period and basis twice gives `duplicate-line` naming the second line.
- [ ] An amount that falls as the basis rises within one table and period gives `not-monotone`
      naming the table and period.
- [ ] An empty text (or only a newline) gives `{ kind: "empty" }`.
- [ ] With `options.tables: ["1234"]`, a lookup in table 1234 works and a lookup in another table of
      the same text gives `unknown-table`; a bad line in a filtered-out table still fails the parse.

Rules
- [ ] `withholdingRules(loadData("data"), 2026, tables)` returns `ok: true` with tables parsed for
      2026, and with `tables` null.
- [ ] A year with no tax file returns `{ kind: "missing-year", year }`.
- [ ] A year whose tax file has `status: "proposal"` returns `{ kind: "proposal-year", year }`.
- [ ] Tables parsed for another year return `{ kind: "table-year-mismatch", year, tablesYear }`.
- [ ] Each of the eight facts listed under Rules resolution, made unknown (`?`) in synthetic
      `FactsData`, returns `{ kind: "unknown-value", source }` naming that fact id (with the year
      substituted); with two unknown, the first in sorted order is named.

Card
- [ ] `cardFromConfig` maps a `"table"` config to `{ method: "table", tableNumber, holidayPayMonth,
      halfTaxMonth, holidayPayRule }` and a `"percent"` config to `{ method: "percent", percent, ... }`.
- [ ] `holidayPayMonth` is 6 when `tax.holiday_pay_month` is absent from the config.

Period withholding (golden, from Skatteetaten's text-format tables)
- [ ] `tests/golden/sources.json` pins the 2026 zip (name, url from fact `tax.text_tables.2026.url`,
      sha256 of the zip); `pnpm golden:fetch` downloads and verifies it into `.cache/golden/`. The
      golden test extracts its single entry with `node:zlib` (no new dependency) and checks the text
      file's SHA-256 against a second pinned value; a mismatch fails the test.
- [ ] The whole file parses with `ok: true`, no filter.
- [ ] For every line of the 2026 file, `periodWithholding(rules, tableCard, period, basis)` returns
      `ok: true` with `amount` equal to the line's amount (both × 100 øre), `lineBasis` equal to the
      line's basis, and `capped` false. Tolerance zero.
- [ ] For every line except the first of its series, gross = previous line's basis + 1 øre gives
      `ok: true` with amount = min(line amount, gross rounded down to whole krone) and `lineBasis`
      equal to this line's basis.
- [ ] For every series, gross = highest basis + 1 øre gives `above-table` with that `highestBasis`.
- [ ] For tables 0100 and 0101, each of `"4-days"`, `"3-days"`, `"2-days"`, `"1-day"` gives
      `no-period-in-table`.
- [ ] The golden test fails if it compares zero lines or if any `PayPeriod` has no line in the file.
      It prints the number of lines, series and tables compared.
- [ ] On mismatch the failure message gives the number of lines compared, the number of mismatches,
      and the first 20 mismatches (table, period, gross, expected, actual).
- [ ] When the file is missing and `CI` is not set, the golden test is skipped with a message that
      names the expected path and says to run `pnpm golden:fetch`. When `CI` is set, a missing file
      fails the test.
- [ ] No part of the fetched file is committed; `.cache/` stays ignored (existing `public:check`).

Period withholding (unit, synthetic tables)
- [ ] `gross` 0 gives `amount` 0 for every period of a valid synthetic table, including a series whose
      first line has an amount above 0.
- [ ] A negative `gross` returns `{ kind: "negative-amount", field: "gross" }`.
- [ ] A gross between two lines uses the higher line; a gross below the first line uses the first line.
- [ ] A line amount above gross gives amount = gross rounded down to whole krone and `capped: true`.
- [ ] A table card with rules built from `tables` null returns `{ kind: "no-tables" }`.
- [ ] A table number not in the tables returns `unknown-table`; a period without lines in the table
      returns `no-period-in-table`; gross above the highest basis returns `above-table`.
- [ ] A percentage card returns (gross rounded down to whole krone) × percent, rounded down to whole
      krone, for every period, with `lineBasis` null; it works with rules built from `tables` null.
- [ ] `basis.sources` equals the set listed under Sources for each case, sorted and unique, and every
      entry names a fact id present in the data or an existing `data/tax/<year>.json#<path>`.

Month and year withholding
- [ ] In a month that is neither the holiday-pay month nor the half-tax month, `monthWithholding`
      equals `periodWithholding(..., "month", wages)` except for `monthRule: "ordinary"`.
- [ ] Half-tax month, table card: amount = the month amount on `wages` ÷ 2 rounded down to whole krone
      (an odd number of kroner loses 50 øre); `monthRule: "half-tax-month"`.
- [ ] Half-tax month, percentage card: amount = (wages ÷ 2 rounded down to whole krone) × percent,
      rounded down to whole krone.
- [ ] Holiday-pay month with `"holiday-pay-exempt"`: amount equals the month amount on `wages`, for any
      `holidayPay`; with `"month-pay-exempt"`: amount equals the month amount on `holidayPay`, for any
      `wages`; both for table and percentage cards; `monthRule: "holiday-pay-month"`.
- [ ] `holidayPay` above 0 in any other month returns `{ kind: "holiday-pay-outside-month", month }`;
      negative `wages` or `holidayPay` return `negative-amount` with that field (wages first).
- [ ] `yearWithholding` returns 12 entries, months 1 to 12 in order; entry m equals `monthWithholding`
      for month m (holiday pay only in the holiday-pay month), and `total` is their sum. An error in
      any month is returned as the result (lowest month first).
- [ ] A month outside 1–12 at runtime throws `RangeError`.

Config (src/config, T003 change)
- [ ] `tax.holiday_pay_month` accepts integers 1–12 and is optional; 0, 13, fractions and strings are
      rejected with `invalid-schema` at `tax.holiday_pay_month`.
- [ ] `tax.half_tax_month` is required and accepts 11 or 12; any other value or absence is rejected
      with `invalid-schema` at `tax.half_tax_month`.
- [ ] An explicit `tax.holiday_pay_month` equal to `tax.half_tax_month` is rejected with
      `invalid-schema` at `tax.holiday_pay_month` (the default 6 never clashes).
- [ ] `tax.holiday_pay_rule` is required and accepts `"holiday-pay-exempt"` or `"month-pay-exempt"`;
      any other value or absence is rejected with `invalid-schema` at `tax.holiday_pay_rule`.
- [ ] `config/example.json` carries all three fields with synthetic values and still loads with
      `ok: true`.

## Progress / hand-off (written by /end-session)

- TEST-DISPUTE: src/tax/withholding.properties.test.ts > Invariant: every amount is a safe integer ≥ 0
  in whole kroner, and never above gross > percentage card, period withholding, every period: the
  generator `fc.maxSafeInteger()` also yields negative integers (90 of 200 samples are negative; shrunk
  counterexample `-1`), and the test requires `ok: true` for each. The SPEC (§ Period withholding,
  step 1) says a negative `gross` returns `negative-amount`, which the approved period test (example 9)
  also expects. The SPEC invariant is stated "over ... random non-negative gross". A non-negative
  generator (for example `fc.maxSafeNat()`) would match the SPEC. The implementation follows the SPEC.
- **Phase and state:** implement phase, blocked by the TEST-DISPUTE above. Plan steps 1–6 are
  implemented and committed; step 7 (golden run, `pnpm check`) not started.
- **Done:** "T003: config fields for holiday-pay month, half-tax month and holiday-pay rule" (step 1;
  `pnpm vitest run src/config` 416/416 pass). "T003: table parser, rules, card, period, month and year
  withholding" (steps 2–6; `pnpm vitest run src/tax` 234/235 pass; typecheck and lint clean).
- **Next step:** the tests gate settles the dispute. Once the generator is non-negative, a fresh
  implement session re-runs `pnpm vitest run src/tax`, then plan step 7: `pnpm test:golden` (record
  the run time and the printed lines, series and tables here), then `pnpm check`.
- **Failing checks:** `pnpm test`: 1 failure, the disputed property test. Golden suite not run; it
  skips locally while the zip is not at `.cache/golden/<zip name>` (a copy sits under
  `.cache/golden/2026/`; the owner runs `pnpm golden:fetch`). `pnpm check` not run.
- **Files changed:** src/config/types.ts, src/config/schema.ts, src/config/rules.ts,
  config/example.json, src/tax/tables.ts, src/tax/rules.ts, src/tax/card.ts, src/tax/period.ts,
  src/tax/month.ts, src/tax/index.ts, docs/tasks/T003-tax-2026-withholding.md, docs/STATUS.md.
- **Approved tests (frozen):** `src/tax/withholding.{exports,boundaries,parse,rules,card,period,month,properties}.test.ts`,
  `src/config/config.tax-withholding.test.ts`, `tests/golden/withholding-2026.test.ts`; helpers
  `tests/helpers/tax.ts`, `tests/helpers/zip.ts`; fixtures `fixtures/tax/withholding-synthetic.json`,
  `fixtures/config/valid.json`; pins in `tests/golden/sources.json`.
- SCOPE: runtime fetch and load of the tables for the running app is task T009.

## Decisions and assumptions (with labels)

- Never copy or vendor Skatteetaten's trekktabell Java code: it has no licence file [V].
- The text-format tables are published for testing payroll systems [V]; reuse terms [?], hence fetch
  with checksum instead of commit.
- Withholding is spread over 10.5 months [V] (fact `tax.withholding.months`).
- Depends on T001 (Money) and T002 (facts loader).
- Scope (owner, spec session 2026-12-09): wage tables only; all pay-period types; golden test over
  every wage line, zero tolerance; percentage withholding included; month and year functions with the
  holiday-pay month and half-tax month; result carries the amount plus a basis.
- Pension tables: superseded 2026-12-09. The 2026 scheme has no pension tables [V] (fact
  `tax.withholding.table_number_scheme.2026`); a table-type code other than wages fails the parse. The
  `pension-table` error and the skipped-line count are removed [decision].
- T003 also changes `src/config`: optional `tax.holiday_pay_month` (default 6 [U], a common choice,
  not a rule), required `tax.half_tax_month` (11 or 12, the payer's choice) and required
  `tax.holiday_pay_rule` (`"holiday-pay-exempt"` or `"month-pay-exempt"`, the two exemptions in
  fact `tax.withholding.holiday_pay_month_rule` [V]). Required, not defaulted, because a wrong default
  would silently misstate a month. An explicit holiday-pay month equal to the half-tax month is
  rejected. Existing instance configs fail to load until they add the fields [decision].
- Spec session 2026-12-09 (owner answers, recorded as requirements):
  - Table amounts by **lookup** in the published text tables, not computed: the 2026 method is not
    published [V]. ADR 0008 (proposed). `src/tax` exports a pure parser
    `parseWithholdingTables(text, year)`; this supersedes "src/tax exports no parser" [decision].
  - Between lines and below the first line: the line **at or above** the gross [U: owner's choice;
    the rule is not published].
  - Above the highest line: typed error `above-table` [decision; rule unknown ?].
  - Amount capped at gross, rounded down to whole krone (`capped: true`) [U: decision]; no 2026 line
    has an amount above its basis (checked against the cached file). New placeholder fact
    `tax.withholding.amount_above_pay_rule` [?].
  - Tables 0100 and 0101 with day periods: typed error `no-period-in-table` [decision].
  - `"month-pay-exempt"`: `wages` is taken as the exempt ordinary month's pay; the table is applied to
    `holidayPay` [decision].
  - Half-tax month: month amount on full wages ÷ 2, rounded down; percentage card: percent of half the
    wages [L, from `tax.withholding.half_tax_month_rule` and `percent_card_month_rules`].
  - Runtime fetch and load of the tables for the running app: a follow-up task, not T003 [decision].
  - `withholdingRules(data, year, tables | null)`: percentage cards need no table file [decision].
- `withholdingRules` refuses a proposal year (`proposal-year`): no withholding from unadopted rules
  [decision].
- Rules for table withholding are not yet in `data/`: 11 placeholder facts were added on 2026-12-09
  (`tax.text_tables.2026.url`, `tax.withholding.text_table_format`, `tax.withholding.periods`,
  `tax.withholding.table_number_scheme.2026`, `tax.withholding.calculation_method.2026`,
  `tax.withholding.income_bands.2026`, `tax.withholding.rounding`,
  `tax.withholding.above_table_rule.2026`, `tax.withholding.holiday_pay_month_rule`,
  `tax.withholding.half_tax_month_rule`, `tax.withholding.percent_card_month_rules`), all [?].
  The fact-checker records numeric parameters as separate facts with units; the plan lists their ids.
  Update 2026-12-09: all 11 checked; 9 [V], 2 [L]; each keeps its unknown parts as "unknown".
- Gate: the tests phase starts only after those facts are verified with `pnpm task facts`, and after
  the owner pins the SHA-256 of the 2026 text file (first download) in `tests/golden/sources.json` (tests
  phase) [decision].
- The golden test lives in `tests/golden/`, reads the zip from `.cache/golden/`, extracts its single
  entry with `node:zlib` and passes the text to `parseWithholdingTables`; `src/tax` does no I/O
  [decision]. Both SHA-256 values (zip and text file) are in `docs/facts-log.md`; the tests phase pins
  them.
- Plan phase 2026-12-09 [decision, untested; details in `docs/tasks/T003-plan.md`]: `"\r\n"` alone is
  `empty`; the period code is checked before the table type; a rule fact absent from facts.json gives
  `unknown-value`; `duplicate-line` and `not-monotone` are checked over all series before the
  `options.tables` filter; a hand-built card with `holidayPayMonth === halfTaxMonth` makes
  `monthWithholding` throw `RangeError`. The config default 6 for `holiday_pay_month` is a named
  constant in `src/config/schema.ts` [U].
- Implement phase 2026-12-10 [decision]: plan steps 2–6 were written together and committed as one
  commit, because each file depends on the parser and rules types; step 1 is its own commit. Each
  series is an `Int32Array` in øre with a lower-bound binary search; source lists are precomputed once
  per rules. The digit bounds come from `"0".charCodeAt(0)` and `"9".charCodeAt(0)`, so no numeric
  literal outside the structural set appears.
