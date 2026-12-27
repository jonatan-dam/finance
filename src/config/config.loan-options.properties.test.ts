// T033 config: property-test invariants of the loan schedule options (src/config/SPEC.md § Invariants ›
// Property-test invariants (T033)). The generators cover the two options (present or absent), both kinds
// of loan and both forms (term set, monthly_payment_ore). Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type JsonObject, setAt } from "../../tests/helpers/json.js";
// Also sets the fixed fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MODES, modeArb } from "../../tests/helpers/money.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const DEFAULTS = { interest_rounding: "half-away-from-zero", max_schedule_rows: 1200 } as const;

const moneyArb = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
const rowsArb = fc.oneof(
  fc.constantFrom(1, 1200, Number.MAX_SAFE_INTEGER),
  fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
);

/** The two options, each present or absent. */
const optionsArb = fc.record(
  { interest_rounding: modeArb, max_schedule_rows: rowsArb },
  { requiredKeys: [] },
);
const termSetArb = fc.record({
  principal_ore: moneyArb,
  term_months: fc.integer({ min: 1, max: 2000 }),
  start_date: fc.constantFrom("2000-01-01", "2026-01-31", "2028-02-29", "2060-12-31"),
});
const paymentArb = fc.record({ monthly_payment_ore: moneyArb });

/** The schedule fields of an annuity that has only monthly_payment_ore. */
const paymentOnlyArb = fc
  .tuple(paymentArb, optionsArb)
  .map(([payment, options]): JsonObject => ({ amortisation: "annuity", ...payment, ...options }));
/** The schedule fields of a loan with the term set: serial or annuity, with or without a payment. */
const withTermArb = fc
  .tuple(
    fc.constantFrom("serial", "annuity"),
    termSetArb,
    fc.option(paymentArb, { nil: {} }),
    optionsArb,
  )
  .map(
    ([amortisation, term, payment, options]): JsonObject => ({
      amortisation,
      ...term,
      ...payment,
      ...options,
    }),
  );
const loanFieldsArb = fc.oneof({ weight: 3, arbitrary: withTermArb }, paymentOnlyArb);

/** The valid fixture with its loans replaced by one loan per item of `all`. */
function configWith(all: readonly JsonObject[]): JsonObject {
  const loans = all.map(
    (fields, i): JsonObject => ({
      id: `loan-${String(i)}`,
      nickname: "example",
      kind: "other",
      rate: { source: "config", value: "4.5" },
      payment_day: 20,
      detection: { from_account: "acc-001", payee_name_contains: "EXAMPLE LENDER" },
      balance_entry: "monthly_manual",
      ...fields,
    }),
  );
  return setAt(validConfig(), "loans", loans);
}

const loansArb = fc.array(loanFieldsArb, { minLength: 1, maxLength: 4 });

describe("property (T033): every loan of an ok config has both options and, when serial, the term set", () => {
  it("one of the five modes, a safe integer ≥ 1, and no serial loan without its term set", () => {
    fc.assert(
      fc.property(loansArb, (all) => {
        const { loans } = valueOf(parseConfig(configWith(all), FILE));
        expect(loans).toHaveLength(all.length);
        for (const loan of loans) {
          expect(MODES).toContain(loan.interest_rounding);
          expect(Number.isSafeInteger(loan.max_schedule_rows)).toBe(true);
          expect(loan.max_schedule_rows).toBeGreaterThanOrEqual(1);
          if (loan.amortisation === "serial") {
            expect(loan.principal_ore).toBeDefined();
            expect(loan.term_months).toBeDefined();
            expect(loan.start_date).toBeDefined();
          }
        }
      }),
    );
  });
});

describe("property (T033): removing an option changes only that field of that loan, to its default", () => {
  for (const option of ["interest_rounding", "max_schedule_rows"] as const) {
    it(option, () => {
      fc.assert(
        fc.property(loansArb, fc.nat(), (all, n) => {
          const index = n % all.length;
          const full = valueOf(parseConfig(configWith(all), FILE));
          const without = deleteAt(configWith(all), `loans[${String(index)}].${option}`);
          const expectedLoans = full.loans.map((loan, i) =>
            i === index ? { ...loan, [option]: DEFAULTS[option] } : loan,
          );
          expect(valueOf(parseConfig(without, FILE))).toEqual({ ...full, loans: expectedLoans });
        }),
      );
    });
  }
});

describe('property (T033): an annuity with only monthly_payment_ore cannot become "serial"', () => {
  it("the valid config becomes invalid, with an invalid-schema issue at that loan", () => {
    fc.assert(
      fc.property(loansArb, paymentOnlyArb, (others, annuity) => {
        const c = configWith([...others, annuity]);
        valueOf(parseConfig(c, FILE)); // the control: valid before the change
        const path = `loans[${String(others.length)}]`;
        setAt(c, `${path}.amortisation`, "serial");
        expectIssueAt(parseConfig(c, FILE), "invalid-schema", path);
      }),
    );
  });
});
