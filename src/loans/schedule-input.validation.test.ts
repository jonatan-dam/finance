// T033 loans: invalid arguments and thrown errors of scheduleInputFromConfig (src/loans/SPEC.md §
// Schedule input from config › Validation and Thrown errors; acceptance criteria M10 and M11).
// Every value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { Money, Rate } from "../core/index.js";
import type { ScheduleInputError } from "./index.js";
import { scheduleInputFromConfig } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_A, LOAN_P, LOAN_S, without } from "../../tests/helpers/schedule-input.js";

const BALANCE = m(100_000);
const RATE = pct("12");
const NEGATIVE_RATE = pct("-1");
const AS_OF = "2026-01-05";

type Field = Extract<ScheduleInputError, { kind: "invalid-input" }>["field"];
const invalid = (field: Field) => ({ ok: false, error: { kind: "invalid-input", field } });

const FORMS: [string, LoanConfig][] = [
  ["term", LOAN_S],
  ["payment", LOAN_P],
];

for (const [form, loan] of FORMS) {
  describe(`M10: invalid input for a ${form} loan`, () => {
    const balances: [string, unknown][] = [
      ["-1", -1],
      ["1.5", 1.5],
      ["NaN", Number.NaN],
      ["2**53 (not a safe integer)", 2 ** 53],
    ];
    for (const [what, balance] of balances) {
      it(`balance ${what} → invalid-input balance`, () => {
        expect(scheduleInputFromConfig(loan, balance as Money, RATE, AS_OF)).toEqual(
          invalid("balance"),
        );
      });
    }

    it('annualRate parsePercent("-1") → invalid-input annualRate', () => {
      expect(scheduleInputFromConfig(loan, BALANCE, NEGATIVE_RATE, AS_OF)).toEqual(
        invalid("annualRate"),
      );
    });

    const dates: unknown[] = [
      "",
      "2026-02-30",
      "2027-02-29",
      "2100-02-29", // a century that is not a leap year
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "2026-01-00",
      "2026-1-5",
      "2026-01-05T00:00:00Z",
      " 2026-01-05",
      "2026-01-05\n",
      null,
      20260105,
    ];
    for (const asOf of dates) {
      it(`asOf ${JSON.stringify(asOf)} → invalid-input asOf`, () => {
        expect(scheduleInputFromConfig(loan, BALANCE, RATE, asOf as IsoDate)).toEqual(
          invalid("asOf"),
        );
      });
    }

    it("the limits are valid: balance 0, rate 0, and 29 February of a leap year", () => {
      for (const asOf of ["2000-02-29", "2028-02-29"])
        expect(scheduleInputFromConfig(loan, m(0), pct("0"), asOf), asOf).toMatchObject({
          ok: true,
          value: { kind: form },
        });
    });

    it("the first invalid argument is reported: balance, then annualRate, then asOf", () => {
      expect(scheduleInputFromConfig(loan, m(-1), NEGATIVE_RATE, "2026-02-30")).toEqual(
        invalid("balance"),
      );
      expect(scheduleInputFromConfig(loan, BALANCE, NEGATIVE_RATE, "2026-02-30")).toEqual(
        invalid("annualRate"),
      );
    });
  });
}

describe("M10: invalid input is reported before term-ended", () => {
  // Every payment day of this loan has passed on this date.
  const ended: LoanConfig = { ...LOAN_S, term_months: 12 };
  const LATE = "2030-01-01";

  it("the loan gives term-ended with valid input (control)", () => {
    expect(scheduleInputFromConfig(ended, BALANCE, RATE, LATE)).toEqual({
      ok: false,
      error: { kind: "term-ended" },
    });
  });

  it("an invalid balance, annualRate or asOf", () => {
    expect(scheduleInputFromConfig(ended, 1.5 as Money, RATE, LATE)).toEqual(invalid("balance"));
    expect(scheduleInputFromConfig(ended, BALANCE, NEGATIVE_RATE, LATE)).toEqual(
      invalid("annualRate"),
    );
    expect(scheduleInputFromConfig(ended, BALANCE, RATE, "2030-02-30")).toEqual(invalid("asOf"));
  });
});

describe("M11: programmer errors throw TypeError", () => {
  for (const [form, loan] of FORMS) {
    it(`an annualRate of {} cast to Rate, for a ${form} loan`, () => {
      const notARate = {} as unknown as Rate;
      expect(() => scheduleInputFromConfig(loan, BALANCE, notARate, AS_OF)).toThrow(TypeError);
    });
  }

  const kinds: [string, LoanConfig][] = [
    ["a serial loan", LOAN_S],
    ["a serial loan with monthly_payment_ore", { ...LOAN_S, monthly_payment_ore: m(250_000) }],
    ["an annuity without monthly_payment_ore", LOAN_A],
  ];
  for (const [what, base] of kinds) {
    for (const key of ["term_months", "start_date"] as const) {
      it(`${what} without ${key}; the message contains no id, nickname or other text of the loan`, () => {
        const loan = without(
          { ...base, id: "zz-distinct-id", nickname: "zz distinct nickname" },
          key,
        );
        let thrown: unknown;
        try {
          scheduleInputFromConfig(loan, BALANCE, RATE, AS_OF);
        } catch (e) {
          thrown = e;
        }
        expect(thrown).toBeInstanceOf(TypeError);
        const { message } = thrown as TypeError;
        for (const value of [
          "zz-distinct-id",
          "zz distinct nickname",
          "EXAMPLE LENDER",
          "acc-001",
          "2026-01-01",
          "10000000",
        ])
          expect(message).not.toContain(value);
      });
    }
  }
});
