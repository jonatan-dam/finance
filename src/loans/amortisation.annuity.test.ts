// T017 loans Amortisation: annuity schedules (src/loans/SPEC.md § Amortisation › Rules › Annuity;
// acceptance criteria A3, A4, A5; examples X3, X4, X4b).
import { describe, expect, it } from "vitest";
import type { Rate, RoundingMode } from "../core/index.js";
import type { LoanTerms } from "./index.js";
import { amortisationSchedule, scheduleFromPayment } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { conv, m, pct, row, unwrap } from "../../tests/helpers/loans.js";

function annuity(principal: number, annualRate: Rate, termMonths: number, fee = 0): LoanTerms {
  return {
    principal: m(principal),
    annualRate,
    termMonths,
    amortisation: "annuity",
    feePerPayment: m(fee),
  };
}

const NOT_CEIL: RoundingMode[] = ["half-away-from-zero", "half-even", "floor", "toward-zero"];

describe("A3 annuity: every row but the last pays the same payment; the last pays the rest and is ≤ it", () => {
  it("X3: 1 000 at rate 0 over 3 months pays 334, 334, 332", () => {
    const rows = unwrap(amortisationSchedule(annuity(1_000, pct("0"), 3)));
    expect(rows).toEqual([
      row(1, 334, 0, 334, 0, 666),
      row(2, 334, 0, 334, 0, 332),
      row(3, 332, 0, 332, 0, 0),
    ]);
  });

  it.each(NOT_CEIL)("X4 (%s): 100 000 at 12 percent over 2 months pays 50 751, 50 751", (mode) => {
    const rows = unwrap(amortisationSchedule(annuity(100_000, pct("12"), 2), conv(mode, 1200)));
    expect(rows).toEqual([
      row(1, 50_751, 1_000, 49_751, 0, 50_249),
      row(2, 50_751, 502, 50_249, 0, 0),
    ]);
  });

  it("X4b: 100 000 at 12 % over 1 month is one row: interest 1 000, principal 100 000, payment 101 000", () => {
    const rows = unwrap(amortisationSchedule(annuity(100_000, pct("12"), 1)));
    expect(rows).toEqual([row(1, 101_000, 1_000, 100_000, 0, 0)]);
  });

  it("an annuity has at most termMonths rows and its last payment is ≤ the level payment", () => {
    const rows = unwrap(amortisationSchedule(annuity(2_500_000, pct("5.25"), 36)));
    expect(rows.length).toBeLessThanOrEqual(36);
    const level = rows[0]?.payment ?? 0;
    expect(rows.slice(0, -1).every((r) => r.payment === level)).toBe(true);
    expect(rows.at(-1)?.payment).toBeLessThanOrEqual(level);
  });
});

describe("A4 annuity minimality: P − 1 does not clear within termMonths rows; P gives the same rows", () => {
  it("X3: payment 333 with maxRows 3 is payment-too-low; 334 gives the annuity rows", () => {
    const rows = unwrap(amortisationSchedule(annuity(1_000, pct("0"), 3)));
    expect(rows[0]?.payment).toBe(334);
    expect(
      scheduleFromPayment(m(1_000), pct("0"), m(333), m(0), conv("half-away-from-zero", 3)),
    ).toEqual({ ok: false, error: { kind: "payment-too-low" } });
    expect(
      scheduleFromPayment(m(1_000), pct("0"), m(334), m(0), conv("half-away-from-zero", 3)),
    ).toEqual({ ok: true, value: rows });
  });

  it.each(NOT_CEIL)("X4 (%s): payment 50 750 with maxRows 2 is payment-too-low", (mode) => {
    expect(scheduleFromPayment(m(100_000), pct("12"), m(50_750), m(0), conv(mode, 2))).toEqual({
      ok: false,
      error: { kind: "payment-too-low" },
    });
  });

  it("X4 ceil: payment 50 751 with maxRows 2 is payment-too-low; 50 752 gives the annuity rows", () => {
    const rows = unwrap(amortisationSchedule(annuity(100_000, pct("12"), 2), conv("ceil", 1200)));
    expect(scheduleFromPayment(m(100_000), pct("12"), m(50_751), m(0), conv("ceil", 2))).toEqual({
      ok: false,
      error: { kind: "payment-too-low" },
    });
    expect(scheduleFromPayment(m(100_000), pct("12"), m(50_752), m(0), conv("ceil", 1200))).toEqual(
      { ok: true, value: rows },
    );
  });

  it("the annuity schedule is exactly scheduleFromPayment with its payment and fee", () => {
    const terms = annuity(2_500_000, pct("5.25"), 36, 4_500);
    const rows = unwrap(amortisationSchedule(terms));
    const p = rows[0]?.payment ?? m(0);
    expect(scheduleFromPayment(terms.principal, terms.annualRate, p, terms.feePerPayment)).toEqual({
      ok: true,
      value: rows,
    });
    expect(
      scheduleFromPayment(
        terms.principal,
        terms.annualRate,
        m(p - 1),
        terms.feePerPayment,
        conv("half-away-from-zero", 36),
      ),
    ).toEqual({ ok: false, error: { kind: "payment-too-low" } });
  });
});

describe("A5 the interest rounding convention changes the annuity as in X4", () => {
  it("X4 ceil: payment 50 752; row 1 balance 50 248; row 2 interest 503, payment 50 751", () => {
    const rows = unwrap(amortisationSchedule(annuity(100_000, pct("12"), 2), conv("ceil", 1200)));
    expect(rows).toEqual([
      row(1, 50_752, 1_000, 49_752, 0, 50_248),
      row(2, 50_751, 503, 50_248, 0, 0),
    ]);
  });

  it("X4: ceil gives a payment 1 øre higher than each of the other four modes", () => {
    const payment = (mode: RoundingMode): number | undefined =>
      unwrap(amortisationSchedule(annuity(100_000, pct("12"), 2), conv(mode, 1200)))[0]?.payment;
    for (const mode of NOT_CEIL) expect(payment(mode), mode).toBe(50_751);
    expect(payment("ceil")).toBe(50_752);
  });
});
