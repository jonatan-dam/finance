# Plan: T033 Config: map loans to loan terms and add the schedule options

Specs: `src/config/SPEC.md` § Loan schedule options (LO1–LO9), `src/loans/SPEC.md` § Schedule input from
config (M1–M14). Baseline: 164 tests in 7 files fail, all new; 5161 pass [V: `pnpm test`, 2026-12-16].

## Design (decisions for the implementer)

Config:
- D1 The schema and the types change in one step. `LoanConfig` may only require the two fields once the
  schema fills them in; otherwise the type check fails.
- D2 `interest_rounding`: `z.enum` over a constant list of the five modes with
  `as const satisfies readonly RoundingMode[]`, a fixed error message and `.default(...)`.
  `max_schedule_rows`: the existing `int(1, undefined, message)` helper with `.default(...)`. Neither
  message quotes the input (LO7).
- D3 The default 1200 is a named constant with a comment: a SPEC convention default, not a public fact. It
  repeats `DEFAULT_LOAN_CONVENTIONS`, because config may not import loans; M4 guards that they stay equal.
- D4 The serial rule goes in `rules.ts`, in the existing loan check, as `if`/`else if`, so one loan gives at
  most one such issue. Two separate checks would give two issues, because `dedupeIssues` compares the message
  too. Serial without the full term set: a new message. Otherwise the present rule, message unchanged.

Loans:
- D5 One new file, `src/loans/schedule-input.ts`. `index.ts` only re-exports from it; the stub and its type
  imports go. `amortisation.ts` does not change.
- D6 Import from config as a whole statement: `import type { LoanConfig } from "../config/index.js"` (M13).
- D7 Order: `balance` (`isMoney`, ≥ 0), `annualRate` (`rateSign`, which throws `TypeError` itself), `asOf`,
  then the form, then the months. All three arguments are checked for both forms.
- D8 Date parser: takes `unknown`, returns year, month and day as integers, or `null`. Pattern
  `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` without the `m` flag, then month 1–12 and day 1 to the month's length. No
  `Date` object (A16). Leap year: divisible by 4 and not by 100, or divisible by 400.
- D9 Months without a loop, with `index = year × 12 + month`:
  - `payDay(month) = min(payment_day, days in month)`
  - `first = index(start_date)`, plus 1 when the day of `start_date` is after `payDay` of its month
  - `passed = max(0, index(asOf) − first + (day of asOf ≥ payDay of its month ? 1 : 0))`
  - `remaining = max(0, term_months − passed)`
  These are month counts, not money. Worked through table R by hand; M14 compares it with a reference that
  lists the payment days one by one.
- D10 `remaining = 0`: `term-ended` when `balance > 0`, else `termMonths` 1.
- D11 Missing `term_months` or `start_date` in the `term` form: `TypeError` with a fixed message. A
  `start_date` that does not parse throws the same way [U: decision; config already rejects it].

## Steps (at most 7)
1. Config options (D1–D3): the two schema fields with defaults; both `LoanConfig` fields required, the stub
   note removed. Files: `src/config/schema.ts`, `src/config/types.ts`. Done when LO1–LO3 and LO5–LO8 pass and
   `pnpm typecheck` is clean.
2. Serial rule (D4). File: `src/config/rules.ts`. Done when LO4 and the three config property tests pass, and
   `config.schema.test.ts` still does.
3. Example config: on `loan-002`, `"interest_rounding": "floor"` and `"max_schedule_rows": 600` after
   `fees_per_payment_ore`; `loan-001` stays as it is. File: `config/example.json`. Done when LO9 and all of
   `pnpm test -- src/config` pass.
4. Mapping (D5–D11): validation, form, fields, conventions and months; `index.ts` re-exports it. Files:
   `src/loans/schedule-input.ts` (new), `src/loans/index.ts`. Done when `pnpm test -- src/loans` passes.
5. Full check and hand-off. Done when `pnpm check` is green and `git diff` shows no change in the test files,
   `fixtures/`, SPEC.md or `package.json`.

## Files to touch
- `src/config/schema.ts`: the two loan fields, the list of modes, the default constants
- `src/config/types.ts`: remove both `?` and the stub note
- `src/config/rules.ts`: the term set for serial loans
- `config/example.json`: both options on one loan (synthetic)
- `src/loans/schedule-input.ts`: new, the mapping and its internal month rules
- `src/loans/index.ts`: a re-export instead of the stub

## Acceptance criteria
- [ ] LO1 defaults on every loan: met by step 1, checked by `config.loan-options.test.ts`
- [ ] LO2 `interest_rounding` values: step 1, `config.loan-options.test.ts`
- [ ] LO3 `max_schedule_rows` values: step 1, `config.loan-options.test.ts`
- [ ] LO4 serial term set, exactly one issue: step 2, `config.loan-options.test.ts` and
      `config.loan-options.properties.test.ts`
- [ ] LO5 no rule between term and cap: step 1, `config.loan-options.test.ts`
- [ ] LO6 unknown key, problems reported together: step 1, `config.loan-options.test.ts`
- [ ] LO7 no value in a message: step 1, `config.loan-options.test.ts`
- [ ] LO8 required types: step 1, `config.loan-options-types.test.ts`
- [ ] LO9 example config, approved config tests unchanged: step 3, `pnpm test -- src/config`
- [ ] M1–M4 form, fields, `principal_ore`, conventions: step 4, `schedule-input.mapping.test.ts` (M4 also
      needs step 1)
- [ ] M5–M9 remaining months and term end: step 4, `schedule-input.months.test.ts`
- [ ] M10–M11 validation and thrown errors: step 4, `schedule-input.validation.test.ts`
- [ ] M12 no cap check: step 4, `schedule-input.mapping.test.ts`
- [ ] M13 exports, imports, no clock or float: step 4, `schedule-input.exports.test.ts` and
      `amortisation.exports.test.ts`
- [ ] M14 property tests: step 4, `schedule-input.properties.test.ts`

## Risks
- A count that is one month off changes every later instalment: D9 is checked by table R, the month-end
  cases (M7) and the reference in M14.
- An instance config with a serial loan that has only `monthly_payment_ore` stops loading. This is intended
  and fails closed; the message names the missing fields. Mention it in the PR text. [U: decision, spec
  interview]
- Whether a balance dated on a payment day already includes that payment [?]. The SPEC assumes it does;
  not blocking.
- The SPEC status lines for T033 still say draft although the spec gate is approved [V: runner state]. The
  implementer may not edit SPEC.md; left for the owner or a later chore.

## Check commands
- `pnpm check:fast` after each step (the loans tests fail until step 4; that is expected)
- `pnpm test -- src/config` after steps 1–3, `pnpm test -- src/loans` after step 4
- `pnpm check` before /end-session
