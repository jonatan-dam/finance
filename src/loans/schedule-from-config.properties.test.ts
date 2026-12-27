// T034 loans: property tests of every invariant of resolveLoanRate and loanScheduleFromConfig
// (src/loans/SPEC.md § Invariants › Schedule from config; acceptance criterion N11). Ranges from N11: a
// series of 1–5 adjacent periods in 2000–2060 (the last one open or closed), rates 0–30 % in steps of
// 0.01 %, asOf in 2000–2060, both rate sources, and the loans and balances of M14. Every value is
// synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig, LoanRate } from "../config/index.js";
import type { Money } from "../core/index.js";
import type { FactIndex, Label } from "../facts/index.js";
import { allFacts, asRate, factOn, UnknownFactError } from "../facts/index.js";
import { loanScheduleFromConfig, resolveLoanRate } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fact, unknownFact } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, reachable } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bpArb,
  bpRate,
  feeArb,
  m,
  modeArb,
  pct,
  principalArb,
  termArb,
  unwrap,
} from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formatScaled } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  composeReference,
  emptyIndex,
  indexOf,
  INVALID_AS_OF,
} from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, LOAN_S } from "../../tests/helpers/schedule-input.js";

const PREFIX = "example.loan_rate";
const FIRST_DAY = "2000-01-01";
const LAST_DAY = "2060-12-31";
const DAY_COUNT = 22_280; // FIRST_DAY + DAY_COUNT days is LAST_DAY (checked below)
const ERROR_KINDS = [
  "invalid-input",
  "rate-unavailable",
  "term-ended",
  "invalid-terms",
  "payment-too-low",
];

const dayArb = fc.integer({ min: 0, max: DAY_COUNT });
const dateArb: fc.Arbitrary<IsoDate> = fc.oneof(
  dayArb.map((n) => addDays(FIRST_DAY, n)),
  fc.constantFrom("2028-02-29", "2030-01-01", "2030-12-31", FIRST_DAY, LAST_DAY),
);

// ---- Generated facts: one series of 1–5 adjacent periods, plus facts that must never be picked ----

/** The unit of a series: facts accepts only one unit per dated series. `percent` gives unit-mismatch. */
type SeriesUnit = "percent_per_year" | "percent";

/** One period of the series: a known rate or an unknown value, in the unit of the series. */
type Period = {
  readonly id: string;
  readonly from: IsoDate;
  readonly to: IsoDate | null;
  readonly kind: "rate" | "unknown";
  readonly unit: SeriesUnit;
  readonly value: string; // the stored percent string, e.g. "4.25"
  readonly label: Exclude<Label, "?">;
};

type Series = { readonly periods: readonly Period[]; readonly index: FactIndex };

const periodShapeArb = fc.record({
  length: fc.integer({ min: 1, max: 6000 }),
  kind: fc.oneof(
    { weight: 6, arbitrary: fc.constant("rate" as const) },
    { weight: 1, arbitrary: fc.constant("unknown" as const) },
  ),
  bp: bpArb,
  label: fc.constantFrom<Exclude<Label, "?">>("V", "L", "U"),
});

/** The facts of a period, as stored in a facts document. */
function periodFact(p: Period): Json {
  const dates = { applies_from: p.from, applies_to: p.to };
  if (p.kind === "unknown") return { ...unknownFact(p.id, p.unit), ...dates };
  return fact(p.id, { value: p.value, unit: p.unit, label: p.label, ...dates });
}

/** Facts near the series that must never change its result: undated, deeper, and another series. */
const DISTRACTORS: Json[] = [
  fact(`${PREFIX}.note`, { value: "how the rate is set", unit: "text" }),
  fact(`${PREFIX}.undated`, { value: "29.99", unit: "percent_per_year" }),
  fact(`${PREFIX}.extra.p1`, {
    value: "29.99",
    unit: "percent_per_year",
    applies_from: FIRST_DAY,
    applies_to: null,
  }),
  fact("example.other_rate.p1", {
    value: "29.99",
    unit: "percent_per_year",
    applies_from: FIRST_DAY,
    applies_to: null,
  }),
];

const seriesArb: fc.Arbitrary<Series> = fc
  .record({
    start: dayArb,
    shapes: fc.array(periodShapeArb, { minLength: 1, maxLength: 5 }),
    unit: fc.oneof(
      { weight: 5, arbitrary: fc.constant<SeriesUnit>("percent_per_year") },
      { weight: 1, arbitrary: fc.constant<SeriesUnit>("percent") },
    ),
    lastOpen: fc.boolean(),
    reversed: fc.boolean(),
  })
  .map(({ start, shapes, unit, lastOpen, reversed }) => {
    const periods: Period[] = [];
    let day = start;
    for (const [i, s] of shapes.entries()) {
      if (day > DAY_COUNT) break;
      const end = Math.min(day + s.length - 1, DAY_COUNT);
      periods.push({
        id: `${PREFIX}.p${String(i + 1)}`,
        from: addDays(FIRST_DAY, day),
        to: addDays(FIRST_DAY, end),
        kind: s.kind,
        unit,
        value: formatScaled(BigInt(s.bp), 2),
        label: s.label,
      });
      day = end + 1;
    }
    const last = periods.length - 1;
    const final = periods[last];
    if (lastOpen && final !== undefined) periods[last] = { ...final, to: null };
    const facts = periods.map(periodFact);
    const index = indexOf([...DISTRACTORS, ...(reversed ? facts.reverse() : facts)]);
    return { periods, index };
  });

/** A date of interest for a series: any date, one inside a period, or a period boundary. */
function asOfFor(series: Series): fc.Arbitrary<IsoDate> {
  const edges = series.periods.flatMap((p) => [
    p.from,
    addDays(p.from, -1),
    ...(p.to === null ? [] : [p.to, addDays(p.to, 1)]),
  ]);
  const inside = fc
    .tuple(fc.constantFrom(...series.periods), fc.nat({ max: 6000 }))
    .map(([p, n]) => {
      const d = addDays(p.from, n);
      return p.to !== null && d > p.to ? p.to : d;
    });
  return fc.oneof(dateArb, inside, fc.constantFrom(...edges));
}

/** The period of the series that covers `asOf`, if any (SPEC Rate rules 3.2). */
function coveringPeriod(series: Series, asOf: IsoDate): Period | undefined {
  return series.periods.find((p) => p.from <= asOf && (p.to === null || asOf <= p.to));
}

/** The Rate rules of SPEC § Schedule from config, followed directly on the generated series. */
function referenceRate(series: Series, rate: LoanRate, asOf: IsoDate, asOfValid: boolean) {
  if (!asOfValid) return { ok: false, error: { kind: "invalid-input", field: "asOf" } };
  if (rate.source === "config")
    return { ok: true, value: { source: "config", annualRate: rate.value } };
  const prefix = rate.fact_prefix;
  if (prefix !== PREFIX)
    return { ok: false, error: { kind: "rate-unavailable", reason: "unknown-series", prefix } };
  const hit = coveringPeriod(series, asOf);
  if (hit === undefined)
    return { ok: false, error: { kind: "rate-unavailable", reason: "no-period", prefix } };
  // An unknown value is reported before the unit (Rate rules 3.3, then 3.4).
  if (hit.kind === "unknown" || hit.unit !== "percent_per_year") {
    const reason = hit.kind === "unknown" ? "unknown-value" : "unit-mismatch";
    return { ok: false, error: { kind: "rate-unavailable", reason, prefix, factId: hit.id } };
  }
  return {
    ok: true,
    value: { source: "fact", annualRate: pct(hit.value), factId: hit.id, label: hit.label },
  };
}

// ---- Generated loans and balances (the ranges of M14) ----

const paymentDayArb = fc.oneof(fc.integer({ min: 1, max: 31 }), fc.constantFrom(28, 29, 30, 31));

/** A loan that gives `term`: serial with or without monthly_payment_ore, or an annuity without it. */
const termLoanArb: fc.Arbitrary<LoanConfig> = fc
  .record({
    form: fc.constantFrom("serial", "serial with payment", "annuity"),
    start_date: dateArb,
    payment_day: paymentDayArb,
    term_months: termArb,
    principal: fc.integer({ min: 1, max: 10_000_000_000 }),
    fee: feeArb,
    interest_rounding: modeArb,
    max_schedule_rows: fc.integer({ min: 1, max: 1200 }),
  })
  .map(({ form, principal, fee, ...rest }) => ({
    ...LOAN_S,
    ...rest,
    amortisation: form === "annuity" ? "annuity" : "serial",
    principal_ore: m(principal),
    fees_per_payment_ore: m(fee),
    ...(form === "serial with payment" ? { monthly_payment_ore: m(250_000) } : {}),
  }));

/** An annuity with monthly_payment_ore, with or without the term set: it gives `payment`. */
const paymentLoanArb: fc.Arbitrary<LoanConfig> = fc
  .tuple(termLoanArb, fc.integer({ min: 1, max: 1_000_000_000 }), fc.boolean())
  .map(([loan, payment, withTerm]) => {
    const { principal_ore, term_months, start_date, ...rest } = loan;
    return {
      ...rest,
      amortisation: "annuity",
      monthly_payment_ore: m(payment),
      ...(withTerm ? { principal_ore: principal_ore ?? m(1), term_months, start_date } : {}),
    };
  });

/** Both rate sources: the generated series (mostly), a prefix with no series, or a config rate. */
const loanRateArb: fc.Arbitrary<LoanRate> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: PREFIX }) },
  {
    weight: 1,
    arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: "example.missing" }),
  },
  { weight: 2, arbitrary: bpArb.map((bp): LoanRate => ({ source: "config", value: bpRate(bp) })) },
);

const loanArb: fc.Arbitrary<LoanConfig> = fc
  .tuple(fc.oneof(termLoanArb, paymentLoanArb), loanRateArb)
  .map(([loan, rate]) => ({ ...loan, rate }));

/** Balance 0–10¹⁰ øre (M14), now and then an invalid one (−1, or 1.5 cast to Money). */
const balanceArb: fc.Arbitrary<Money> = fc.oneof(
  { weight: 12, arbitrary: principalArb.map((b) => m(b)) },
  { weight: 1, arbitrary: fc.constantFrom(m(-1), 1.5 as Money) },
);

/** One case: a series, a loan, a balance and an asOf (valid, or now and then one of M10's invalid strings). */
const caseArb = seriesArb.chain((series) =>
  fc.record({
    series: fc.constant(series),
    loan: loanArb,
    balance: balanceArb,
    asOf: fc.oneof(
      { weight: 12, arbitrary: asOfFor(series).map((d) => ({ value: d, valid: true })) },
      {
        weight: 1,
        arbitrary: fc.constantFrom(...INVALID_AS_OF).map((d) => ({ value: d, valid: false })),
      },
    ),
  }),
);

describe("N11: resolveLoanRate follows the Rate rules on generated series", () => {
  it("the result is the reference: asOf first, then config, unknown-series, no-period, unknown-value, unit-mismatch, the fact", () => {
    expect(addDays(FIRST_DAY, DAY_COUNT), "the generated dates end on 2060-12-31").toBe(LAST_DAY);
    fc.assert(
      fc.property(caseArb, ({ series, loan, asOf }) => {
        expect(resolveLoanRate(loan.rate, asOf.value, series.index)).toEqual(
          referenceRate(series, loan.rate, asOf.value, asOf.valid),
        );
      }),
    );
  });

  it("a fact rate that resolves names the fact factOn returns: its id, its stored label, and asRate of it", () => {
    fc.assert(
      fc.property(
        seriesArb.chain((s) => fc.tuple(fc.constant(s), asOfFor(s))),
        ([series, asOf]) => {
          const result = resolveLoanRate(
            { source: "fact", fact_prefix: PREFIX },
            asOf,
            series.index,
          );
          if (!result.ok) return;
          const found = unwrap(factOn(series.index, PREFIX, asOf));
          expect(result.value).toEqual({
            source: "fact",
            annualRate: unwrap(asRate(found)),
            factId: found.id,
            label: found.label,
          });
        },
      ),
    );
  });

  it("two dates in the same period give the same rate", () => {
    const twoDates = seriesArb.chain((series) =>
      fc
        .tuple(fc.constantFrom(...series.periods), fc.nat({ max: 6000 }), fc.nat({ max: 6000 }))
        .map(([p, a, b]) => {
          const clamp = (d: IsoDate) => (p.to !== null && d > p.to ? p.to : d);
          return { series, first: clamp(addDays(p.from, a)), second: clamp(addDays(p.from, b)) };
        }),
    );
    fc.assert(
      fc.property(twoDates, ({ series, first, second }) => {
        const rate = { source: "fact", fact_prefix: PREFIX } as const;
        expect(resolveLoanRate(rate, first, series.index)).toEqual(
          resolveLoanRate(rate, second, series.index),
        );
      }),
    );
  });
});

describe("N11: loanScheduleFromConfig is the composition of its steps", () => {
  it("an ok result is { rate, input, rows } of resolveLoanRate, scheduleInputFromConfig and the schedule function; a failure is the first failing step's", () => {
    fc.assert(
      fc.property(caseArb, ({ series, loan, balance, asOf }) => {
        const result = loanScheduleFromConfig(loan, balance, asOf.value, series.index);
        expect(result).toEqual(composeReference(loan, balance, asOf.value, series.index));
        if (!result.ok) expect(ERROR_KINDS).toContain(result.error.kind);
      }),
    );
  });

  it("a config rate gives a result that does not depend on facts", () => {
    fc.assert(
      fc.property(caseArb, bpArb, ({ series, loan, balance, asOf }, bp) => {
        const configLoan: LoanConfig = { ...loan, rate: { source: "config", value: bpRate(bp) } };
        expect(loanScheduleFromConfig(configLoan, balance, asOf.value, series.index)).toEqual(
          loanScheduleFromConfig(configLoan, balance, asOf.value, emptyIndex()),
        );
      }),
    );
  });

  it("UnknownFactError is never thrown, and nothing else is thrown for a loan config accepts", () => {
    fc.assert(
      fc.property(caseArb, ({ series, loan, balance, asOf }) => {
        let thrown: unknown;
        try {
          resolveLoanRate(loan.rate, asOf.value, series.index);
          loanScheduleFromConfig(loan, balance, asOf.value, series.index);
        } catch (error) {
          thrown = error;
        }
        expect(thrown instanceof UnknownFactError).toBe(false);
        expect(thrown).toBeUndefined();
      }),
    );
  });
});

describe("N11: pure and deterministic", () => {
  it("the same input gives the same result; a deeply frozen loan and the facts index are not changed", () => {
    fc.assert(
      fc.property(caseArb, ({ series, loan, balance, asOf }) => {
        const loanBefore = structuredClone(loan);
        const factsBefore = structuredClone(allFacts(series.index));
        for (const part of reachable(loan)) Object.freeze(part);
        const first = loanScheduleFromConfig(loan, balance, asOf.value, series.index);
        expect(loanScheduleFromConfig(loan, balance, asOf.value, series.index)).toEqual(first);
        expect(resolveLoanRate(loan.rate, asOf.value, series.index)).toEqual(
          resolveLoanRate(loan.rate, asOf.value, series.index),
        );
        expect(loan).toEqual(loanBefore);
        expect(allFacts(series.index)).toEqual(factsBefore);
      }),
    );
  });
});
