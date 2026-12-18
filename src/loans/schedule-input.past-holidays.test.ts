// T040 loans, criterion D11: scheduleInputFromConfig and past payment holidays (src/loans/SPEC.md § Dated
// plan in the schedule from config › Remaining months with past holidays; table P of § Synthetic
// examples). Under "extend", a payment day inside a configured holiday does not use up the term; under
// "keep-end", and for the `payment` form, holidays change nothing. Also D16: the loan is not mutated and
// frozen lists are accepted. The rows of E14–E16 are in schedule-from-config.dated-plan.test.ts. Every
// value is synthetic.
import { describe, expect, it } from "vitest";
import type { IsoDate } from "../config/index.js";
import { scheduleInputFromConfig } from "./index.js";
import type { AfterHoliday, HolidayKind } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m, pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  extra,
  frozenLoan,
  holiday,
  LOAN_C,
  loanCH,
  withDated,
} from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { LOAN_P, remainingMonths } from "../../tests/helpers/schedule-input.js";

const KINDS: readonly HolidayKind[] = ["principal", "full"];
const OPTIONS: readonly AfterHoliday[] = ["extend", "keep-end"];
const BALANCE = 100_000;

type Remaining = number | "term-ended";

/** Table P: Loan CH (holiday 2030-03-01..2030-05-31), balance 100 000. */
const TABLE_P: readonly {
  readonly name: string;
  readonly asOf: IsoDate;
  readonly extend: Remaining;
  readonly "keep-end": Remaining;
}[] = [
  { name: "P1", asOf: "2030-01-10", extend: 12, "keep-end": 12 },
  { name: "P2", asOf: "2030-03-19", extend: 10, "keep-end": 10 },
  { name: "P3", asOf: "2030-03-20", extend: 10, "keep-end": 9 },
  { name: "P4", asOf: "2030-05-20", extend: 10, "keep-end": 7 },
  { name: "P5", asOf: "2030-06-20", extend: 9, "keep-end": 6 },
  { name: "P6", asOf: "2030-12-20", extend: 3, "keep-end": "term-ended" },
  { name: "P7", asOf: "2031-03-19", extend: 1, "keep-end": "term-ended" },
  { name: "P8", asOf: "2031-03-20", extend: "term-ended", "keep-end": "term-ended" },
];

describe("D11: table P, the remaining months of Loan CH with a past holiday", () => {
  for (const p of TABLE_P)
    for (const option of OPTIONS)
      for (const kind of KINDS)
        it(`${p.name}: as of ${p.asOf} under ${option}, holiday kind ${kind}: ${String(p[option])}`, () => {
          expect(remainingMonths(loanCH(option, kind), p.asOf, BALANCE)).toBe(p[option]);
        });
});

describe("D11: holidays change nothing under keep-end and for the payment form", () => {
  const holidays = [
    holiday("2030-03-01", "2030-05-31", "principal"),
    holiday("2030-08-15", "2030-09-20", "full"),
  ];
  for (const { name, asOf } of TABLE_P) {
    it(`keep-end, as of ${asOf} (${name}): the same result with and without payment_holidays`, () => {
      const without = withDated(LOAN_C, { afterHoliday: "keep-end" });
      const result = scheduleInputFromConfig(
        withDated(without, { holidays }),
        m(BALANCE),
        pct("12"),
        asOf,
      );
      expect(result).toEqual(scheduleInputFromConfig(without, m(BALANCE), pct("12"), asOf));
    });
    for (const afterHoliday of OPTIONS)
      it(`payment form under ${afterHoliday}, as of ${asOf} (${name}): the same result with and without payment_holidays`, () => {
        // The term fields are set too; the payment form ignores them (T033).
        const without = withDated(
          { ...LOAN_P, term_months: 12, start_date: "2030-01-01" },
          { afterHoliday },
        );
        const result = scheduleInputFromConfig(
          withDated(without, { holidays }),
          m(BALANCE),
          pct("12"),
          asOf,
        );
        expect(result.ok && result.value.kind).toBe("payment");
        expect(result).toEqual(scheduleInputFromConfig(without, m(BALANCE), pct("12"), asOf));
      });
  }
});

describe("D16: scheduleInputFromConfig does not mutate the loan and accepts frozen lists", () => {
  it("Loan CH with an extra, all lists and entries frozen: 10 months as of 2030-05-20, and the loan is unchanged", () => {
    const loan = frozenLoan(
      withDated(loanCH("extend"), { extras: [extra("2030-02-01", 100_000)] }),
    );
    const copy = structuredClone(loan);
    expect(remainingMonths(loan, "2030-05-20", BALANCE)).toBe(10);
    expect(loan).toEqual(copy);
  });
});
