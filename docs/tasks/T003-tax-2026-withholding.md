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

## Acceptance criteria (copied from the approved SPEC section)

From `src/tax/SPEC.md` § Acceptance criteria › Withholding (T003), draft awaiting the spec gate.

Exports and boundaries
- [ ] `src/tax/index.ts` exports exactly the Withholding names in the SPEC (types and functions), and
      nothing else from this module is imported from outside.
- [ ] `src/tax` imports only `src/core/index.ts`, `src/config/index.ts` and `src/facts/index.ts`, does
      no I/O, and has no rate, limit or tax literal (boundaries test).

Rules
- [ ] `withholdingRules(loadData("data"), 2026)` returns `ok: true` once the withholding facts are
      verified.
- [ ] A year with no tax file returns `{ kind: "missing-year", year }`.
- [ ] A year whose tax file has `status: "proposal"` returns `{ kind: "proposal-year", year }`.
- [ ] A needed fact or tax-year value that is unknown (`?`) returns `{ kind: "unknown-value", source }`
      naming that fact id or `data/tax/<year>.json#<path>`; tested with synthetic `FactsData`.

Card
- [ ] `cardFromConfig` maps a `"table"` config to `{ method: "table", tableNumber, holidayPayMonth,
      halfTaxMonth }` and a `"percent"` config to `{ method: "percent", percent, ... }`.
- [ ] `holidayPayMonth` is 6 when `tax.holiday_pay_month` is absent from the config.

Period withholding (golden, from Skatteetaten's text-format tables)
- [ ] `tests/golden/sources.json` pins the 2026 text-format tables (name, url, sha256);
      `pnpm golden:fetch` downloads and verifies them into `.cache/golden/`.
- [ ] For every wage-table line of the 2026 file, across all period types,
      `periodWithholding(rules, tableCard, period, kroner(income))` returns `ok: true` with `amount`
      equal to the line's withholding (whole NOK × 100 øre). Tolerance zero.
- [ ] The golden test fails if it compares zero lines, if any `PayPeriod` has no line in the file, or
      if the file holds a period or table-type code the parser does not know.
- [ ] On mismatch the failure message gives the number of lines compared, the number of mismatches,
      and the first 20 mismatches (table, period, income, expected, actual).
- [ ] Pension-table lines are skipped and counted; the count is printed.
- [ ] When the file is missing and `CI` is not set, the golden test is skipped with a message that
      names the expected path and says to run `pnpm golden:fetch`. When `CI` is set, a missing file
      fails the test.
- [ ] No part of the fetched file is committed; `.cache/` stays ignored (existing `public:check`).

Period withholding (unit)
- [ ] `gross` 0 gives `amount` 0 for every period and a valid table.
- [ ] A negative `gross` returns `{ kind: "negative-amount", field: "gross" }`.
- [ ] A table number outside the 2026 scheme returns `{ kind: "unknown-table", tableNumber }`; a
      pension table number returns `{ kind: "pension-table", tableNumber }`.
- [ ] Income above a table's highest line follows `tax.withholding.above_table_rule.2026` and sets
      `basis.aboveTable` to true; below or at the top line it is false. Expected values in these tests
      are derived by hand from the verified fact and labelled with that fact's label.
- [ ] A percentage card returns `multiply(gross, percent, <rounding from fact>)` for every period.
- [ ] `basis.sources` is non-empty, sorted and unique, and every entry names a fact id present in the
      data or an existing `data/tax/<year>.json#<path>`.

Month and year withholding
- [ ] In a month that is neither the holiday-pay month nor the half-tax month,
      `monthWithholding` equals `periodWithholding(..., "month", wages)` and `monthRule` is `"ordinary"`.
- [ ] In the half-tax month the amount follows `tax.withholding.half_tax_month_rule` and `monthRule` is
      `"half-tax-month"`.
- [ ] In the holiday-pay month the amount follows `tax.withholding.holiday_pay_month_rule` and
      `monthRule` is `"holiday-pay-month"`.
- [ ] A percentage card follows `tax.withholding.percent_card_month_rules` in those two months.
- [ ] `holidayPay` above 0 in any other month returns `{ kind: "holiday-pay-outside-month", month }`;
      negative `wages` or `holidayPay` return `negative-amount` with that field.
- [ ] `yearWithholding` returns 12 entries, months 1 to 12 in order; entry m equals `monthWithholding`
      for month m (holiday pay only in the holiday-pay month), and `total` is their sum.
- [ ] A month outside 1–12 at runtime throws `RangeError`.

Config (src/config, T003 change)
- [ ] `tax.holiday_pay_month` accepts integers 1–12 and is optional; 0, 13, fractions and strings are
      rejected with `invalid-schema` at `tax.holiday_pay_month`.
- [ ] `tax.half_tax_month` is required and accepts 11 or 12; any other value or absence is rejected
      with `invalid-schema` at `tax.half_tax_month`.
- [ ] `config/example.json` carries both fields with synthetic values and still loads with `ok: true`.

## Progress / hand-off (written by /end-session)

- **Phase and state:** spec phase reopened (owner rejects the spec gate so a spec session can apply the
  verified facts). Facts work is done; the SPEC has not been changed since "T003: hand-off spec".
- **Done (ad-hoc session, 2026-12-09):** re-verified the 11 withholding facts: 8 [V], 2 [L]
  (`tax.withholding.half_tax_month_rule`, `tax.withholding.percent_card_month_rules`), and
  `tax.withholding.income_bands.2026` [V] from the 2026 text file itself. The owner downloaded the file
  to `.cache/golden/2026/` (git-ignored); its layout, tables, steps and highest lines were counted from
  it; both SHA-256 values are in `docs/facts-log.md` (entry "2026 text file inspected"). Merged `main`
  twice (facts-log: both entries kept). Commits: "T003: re-verify the 2026 withholding facts",
  "T003: record the 2026 text-table layout and income bands from the file", "Merge main into T003: keep
  both facts-log entries, refresh STATUS", "status: Trekktabell 2027 published; weekly trigger now for
  rate updates".
- **Next step:** spec session (`pnpm task next --id T003` after the reject). Read the 11 facts in
  `data/facts.json` and update `src/tax/SPEC.md`:
  1. `PayPeriod` set and codes from `tax.withholding.periods` (codes 1-7) and the table-choice rules.
  2. Ask for separate fact ids with units for the numbers now only in text values: band step and
     highest basis line per period (`tax.withholding.income_bands.2026`), the NOK 400,000 limit and
     the NOK 1,000 table step (`tax.withholding.table_number_scheme.2026`). Only the fact-checker may
     add them; list the ids the spec expects.
  3. Golden source: the zip URL from `tax.text_tables.2026.url`; the zip's SHA-256 from the facts log
     goes into `tests/golden/sources.json` in the tests phase. The file is ASCII, CRLF, no header,
     lines not ordered by table: the parser must not rely on line order.
  4. Tables 0100 and 0101 have month, 14-day and week lines only: decide how the API and the golden
     test treat the other periods for them.
  5. Remaining unknowns (do not guess; state behaviour for each or mark out of scope): field units
     (not stated; whole NOK only consistent), lookup between lines and below the first line,
     withholding above the highest line, periods counted per year.
  6. Holiday-pay, half-tax and percentage-card rules from their facts; the two [L] facts stay [L].
  Then the owner's spec gate.
- **Failing checks:** none (`pnpm check` passes).
- **Files changed:** `data/facts.json`, `docs/facts-log.md`, `docs/STATUS.md`,
  `docs/tasks/T003-tax-2026-withholding.md` (plus files from `main` via merge).
- SPEC-QUESTION: `PayPeriod` literals in `src/tax/SPEC.md` are still [U]; `tax.withholding.periods` is
  now [V], so the spec session can settle them.

## Decisions and assumptions (with labels)

- Never copy or vendor Skatteetaten's trekktabell Java code: it has no licence file [V].
- The text-format tables are published for testing payroll systems [V]; reuse terms [?], hence fetch
  with checksum instead of commit.
- Withholding is spread over 10.5 months [V] (fact `tax.withholding.months`).
- Depends on T001 (Money) and T002 (facts loader).
- Scope (owner, spec session 2026-12-09): wage tables only; all pay-period types; golden test over
  every wage line, zero tolerance; percentage withholding included; month and year functions with the
  holiday-pay month and half-tax month; result carries the amount plus a basis.
- Pension tables are out of scope and return a typed error; their golden lines are skipped and
  counted [decision].
- T003 also changes `src/config`: optional `tax.holiday_pay_month` (default 6 [U], a common choice,
  not a rule) and required `tax.half_tax_month` (11 or 12, the payer's choice). Required, not
  defaulted, because a wrong default would silently misstate November or December. Existing
  instance configs fail to load until they add the field [decision].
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
- The golden test lives in `tests/golden/` and parses the text file there; `src/tax` exports no parser
  and does no I/O [decision].
- `periodWithholding` takes the line's income as is; how incomes between lines are looked up follows
  `tax.withholding.income_bands.2026`; that fact now gives steps and highest lines [V] but the lookup
  rule between lines is still unknown [?].
