// T035 loans: property tests of every invariant of loanScheduleFromConfig with rate changes
// (src/loans/SPEC.md § Invariants › Rate changes within a schedule, second list; acceptance criterion
// K18, config part). Ranges from K18 and N11: a series of 1–6 periods in 2000–2060 with rates 0–30 % in
// steps of 0.01 %, now and then with gaps between periods, an "unknown" period, a negative period and a
// closed last period; asOf in 2000–2060; both rate sources; the loans and balances of M14. Periods are
// mostly short, so that schedules cross several of them. Every value is synthetic. fast-check runs with
// the fixed seed of tests/helpers/money.ts.
// Amended by T040 (criterion D17): the expected result built from singleRateScheduleOf has planned rows
// (extra 0, capitalised 0, holiday null). composeReference follows the T040 composition.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig, LoanRate } from "../config/index.js";
import type { Money, Rate } from "../core/index.js";
import type { FactIndex, Label } from "../facts/index.js";
import { allFacts, asRate, UnknownFactError } from "../facts/index.js";
import type { LoanSchedule, RateStep, ScheduleInput } from "./index.js";
import {
  amortisationSchedule,
  loanScheduleFromConfig,
  monthlyInterest,
  resolveLoanRate,
  scheduleFromPayment,
  scheduleInputFromConfig,
} from "./index.js";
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
  principalArb,
  termArb,
  unwrap,
} from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { formatScaled } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { composeReference, emptyIndex, indexOf } from "../../tests/helpers/schedule-from-config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays, LOAN_S } from "../../tests/helpers/schedule-input.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { planned } from "../../tests/helpers/planned.js";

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

// ---- Generated facts: one series of 1–6 periods, with gaps, unknown and negative periods ----

/** The unit of a series: facts accepts only one unit per dated series. `percent` gives unit-mismatch. */
type SeriesUnit = "percent_per_year" | "percent";

/** One period: a known rate ≥ 0, an unknown value, or a negative rate, in the unit of the series. */
type Period = {
  readonly id: string;
  readonly from: IsoDate;
  readonly to: IsoDate | null;
  readonly kind: "rate" | "unknown" | "negative";
  readonly unit: SeriesUnit;
  readonly value: string; // the stored percent string, e.g. "4.25" or "-1.50"
  readonly label: Exclude<Label, "?">;
};

type Series = { readonly periods: readonly Period[]; readonly index: FactIndex };

const periodShapeArb = fc.record({
  // Mostly a few months, so that a schedule meets several periods; now and then years.
  length: fc.oneof(
    { weight: 3, arbitrary: fc.integer({ min: 1, max: 120 }) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 6000 }) },
  ),
  gap: fc.oneof(
    { weight: 3, arbitrary: fc.constant(0) },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: 200 }) },
  ),
  kind: fc.oneof(
    { weight: 8, arbitrary: fc.constant("rate" as const) },
    { weight: 1, arbitrary: fc.constant("unknown" as const) },
    { weight: 1, arbitrary: fc.constant("negative" as const) },
  ),
  bp: bpArb,
  label: fc.constantFrom<Exclude<Label, "?">>("V", "L", "U"),
});

/** The stored value of a period: bp as a percent string, negative (−0.01 % or less) for a negative period. */
function periodValue(kind: Period["kind"], bp: number): string {
  return kind === "negative"
    ? `-${formatScaled(BigInt(Math.max(1, bp)), 2)}`
    : formatScaled(BigInt(bp), 2);
}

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
    shapes: fc.array(periodShapeArb, { minLength: 1, maxLength: 6 }),
    unit: fc.oneof(
      { weight: 8, arbitrary: fc.constant<SeriesUnit>("percent_per_year") },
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
        value: periodValue(s.kind, s.bp),
        label: s.label,
      });
      day = end + 1 + s.gap;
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

// ---- Generated loans and balances (the ranges of M14, as in N11) ----

const paymentDayArb = fc.oneof(fc.integer({ min: 1, max: 31 }), fc.constantFrom(28, 29, 30, 31));

/** A start date for a loan: any date, or one near `asOf` so that the term is still running. */
function startDateArb(asOf: IsoDate): fc.Arbitrary<IsoDate> {
  return fc.oneof(
    dateArb,
    fc.integer({ min: -3000, max: 400 }).map((n) => addDays(asOf, n)),
  );
}

/** A loan that gives `term`: serial with or without monthly_payment_ore, or an annuity without it. */
function termLoanArb(asOf: IsoDate): fc.Arbitrary<LoanConfig> {
  return fc
    .record({
      form: fc.constantFrom("serial", "serial with payment", "annuity"),
      start_date: startDateArb(asOf),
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
}

/** An annuity with monthly_payment_ore, with or without the term set: it gives `payment`. */
function paymentLoanArb(asOf: IsoDate): fc.Arbitrary<LoanConfig> {
  return fc
    .tuple(termLoanArb(asOf), fc.integer({ min: 1, max: 1_000_000_000 }), fc.boolean())
    .map(([loan, payment, withTerm]) => {
      const { principal_ore, term_months, start_date, ...rest } = loan;
      return {
        ...rest,
        amortisation: "annuity",
        monthly_payment_ore: m(payment),
        ...(withTerm ? { principal_ore: principal_ore ?? m(1), term_months, start_date } : {}),
      };
    });
}

/** Both rate sources: the generated series (mostly), a prefix with no series, or a config rate. */
const loanRateArb: fc.Arbitrary<LoanRate> = fc.oneof(
  { weight: 6, arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: PREFIX }) },
  {
    weight: 1,
    arbitrary: fc.constant<LoanRate>({ source: "fact", fact_prefix: "example.missing" }),
  },
  { weight: 2, arbitrary: bpArb.map((bp): LoanRate => ({ source: "config", value: bpRate(bp) })) },
);

function loanArb(asOf: IsoDate): fc.Arbitrary<LoanConfig> {
  return fc
    .tuple(fc.oneof(termLoanArb(asOf), paymentLoanArb(asOf)), loanRateArb)
    .map(([loan, rate]) => ({ ...loan, rate }));
}

/** Balance 0–10¹⁰ øre (M14), now and then an invalid one (−1, or 1.5 cast to Money). */
const balanceArb: fc.Arbitrary<Money> = fc.oneof(
  { weight: 12, arbitrary: principalArb.map((b) => m(b)) },
  { weight: 1, arbitrary: fc.constantFrom(m(-1), 1.5 as Money) },
);

type Case = {
  readonly series: Series;
  readonly loan: LoanConfig;
  readonly balance: Money;
  readonly asOf: IsoDate;
};

/** One case: a series, an asOf of interest for it, a loan (started near asOf now and then) and a balance. */
const caseArb: fc.Arbitrary<Case> = seriesArb.chain((series) =>
  asOfFor(series).chain((asOf) =>
    fc.record({
      series: fc.constant(series),
      loan: loanArb(asOf),
      balance: balanceArb,
      asOf: fc.constant(asOf),
    }),
  ),
);

const run = (c: Case) => loanScheduleFromConfig(c.loan, c.balance, c.asOf, c.series.index);

/** The rows of the T034 schedule function that `input.kind` names (one rate for the whole schedule). */
function singleRateScheduleOf(input: ScheduleInput) {
  return input.kind === "term"
    ? amortisationSchedule(input.terms, input.conventions)
    : scheduleFromPayment(
        input.balance,
        input.annualRate,
        input.payment,
        input.feePerPayment,
        input.conventions,
      );
}

/** The rate of row k from rateSteps: the step with the largest fromRow ≤ k. */
function rateOfRow(steps: readonly RateStep[], k: number): Rate {
  let rate: Rate | undefined;
  for (const s of steps) if (s.fromRow <= k) rate = s.rate.annualRate;
  if (rate === undefined) throw new Error(`no step covers row ${String(k)}`);
  return rate;
}

/** The rate steps of an ok result; a missing field fails the test (the SPEC makes it required). */
function stepsOf(value: LoanSchedule): readonly RateStep[] {
  expect(Array.isArray(value.rateSteps), "rateSteps is set").toBe(true);
  return value.rateSteps;
}

describe("K18: rate and input are what T034 gives; rows and steps follow the per-row reference", () => {
  it("the result equals the reference composition, which calls factOn for every row's rate date; failures are T034's or step 5's", () => {
    expect(addDays(FIRST_DAY, DAY_COUNT), "the generated dates end on 2060-12-31").toBe(LAST_DAY);
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        expect(result).toEqual(composeReference(c.loan, c.balance, c.asOf, c.series.index));
        if (!result.ok) expect(ERROR_KINDS).toContain(result.error.kind);
      }),
    );
  });

  it("an ok result has rate = resolveLoanRate on asOf and input = scheduleInputFromConfig with that rate", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok) return;
        const rate = unwrap(resolveLoanRate(c.loan.rate, c.asOf, c.series.index));
        expect(result.value.rate).toEqual(rate);
        expect(result.value.input).toEqual(
          unwrap(scheduleInputFromConfig(c.loan, c.balance, rate.annualRate, c.asOf)),
        );
      }),
    );
  });

  it("no invalid-terms field starts with changes", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok && result.error.kind === "invalid-terms")
          expect(result.error.field.startsWith("changes")).toBe(false);
      }),
    );
  });
});

describe("K18: the shape of rateSteps", () => {
  it("rateSteps starts with { fromRow: 1, rate, carried: null }; fromRow rises strictly and is at most the row count (or 1)", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok) return;
        const steps = stepsOf(result.value);
        expect(steps[0]).toEqual({ fromRow: 1, rate: result.value.rate, carried: null });
        for (let i = 1; i < steps.length; i += 1)
          expect((steps[i] as RateStep).fromRow).toBeGreaterThan(
            (steps[i - 1] as RateStep).fromRow,
          );
        const last = steps[steps.length - 1] as RateStep;
        expect(last.fromRow).toBeLessThanOrEqual(Math.max(1, result.value.rows.length));
      }),
    );
  });

  it("two adjacent steps differ in rate or carried; a carried step has the same rate as the step before it", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok) return;
        const steps = stepsOf(result.value);
        for (let i = 1; i < steps.length; i += 1) {
          const previous = steps[i - 1] as RateStep;
          const current = steps[i] as RateStep;
          expect({ rate: current.rate, carried: current.carried }).not.toEqual({
            rate: previous.rate,
            carried: previous.carried,
          });
          if (current.carried !== null) expect(current.rate).toEqual(previous.rate);
        }
      }),
    );
  });

  it("each row's interest is monthlyInterest(opening balance, annualRate of the step that covers it, interestRounding)", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok) return;
        const steps = stepsOf(result.value);
        const { input } = result.value;
        const mode = input.conventions.interestRounding;
        let opening: number = input.kind === "term" ? input.terms.principal : input.balance;
        for (const r of result.value.rows) {
          expect(r.interest, `row ${String(r.index)}`).toBe(
            monthlyInterest(m(opening), rateOfRow(steps, r.index), mode),
          );
          opening = r.balanceAfter;
        }
      }),
    );
  });

  it("every fact rate in rateSteps is a fact of the series with its stored label and asRate value; a carried factId names a fact of the series", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const result = run(c);
        if (!result.ok) return;
        const stored = new Map(allFacts(c.series.index).map((f) => [f.id, f]));
        for (const s of stepsOf(result.value)) {
          if (s.rate.source === "fact") {
            const f = stored.get(s.rate.factId);
            expect(f, s.rate.factId).toBeDefined();
            if (f === undefined) continue;
            expect(s.rate.factId.startsWith(`${PREFIX}.p`)).toBe(true);
            expect(s.rate.label).toBe(f.label);
            expect(s.rate.annualRate).toEqual(unwrap(asRate(f)));
          }
          if (s.carried !== null && s.carried.reason !== "no-period")
            expect(stored.has(s.carried.factId), s.carried.factId).toBe(true);
        }
      }),
    );
  });
});

describe("K18: one rate when nothing changes", () => {
  /** T034's single-rate result for the case, with one step; a failure of the schedule function as is. */
  function singleRateResult(c: Case) {
    const rate = unwrap(resolveLoanRate(c.loan.rate, c.asOf, c.series.index));
    const input = scheduleInputFromConfig(c.loan, c.balance, rate.annualRate, c.asOf);
    if (!input.ok) return input;
    const rows = singleRateScheduleOf(input.value);
    if (!rows.ok) return rows;
    return {
      ok: true,
      value: {
        rate,
        input: input.value,
        rateSteps: [{ fromRow: 1, rate, carried: null }],
        rows: rows.value.map(planned), // T040 (D17): planned rows
      },
    };
  }

  it("a config rate gives the single-rate rows of T034 and one step, whatever the series", () => {
    fc.assert(
      fc.property(caseArb, bpArb, (c, bp) => {
        const loan: LoanConfig = { ...c.loan, rate: { source: "config", value: bpRate(bp) } };
        const configCase = { ...c, loan };
        if (!(c.balance >= 0 && Number.isSafeInteger(c.balance))) return;
        expect(run(configCase)).toEqual(singleRateResult(configCase));
        expect(run(configCase)).toEqual(
          loanScheduleFromConfig(loan, c.balance, c.asOf, emptyIndex()),
        );
      }),
    );
  });

  it("an open last period that covers asOf also covers every later rate date: the single-rate rows of T034 and one step", () => {
    const openCase = caseArb
      .filter(
        (c) => c.loan.rate.source === "fact" && c.balance >= 0 && Number.isSafeInteger(c.balance),
      )
      .map((c) => {
        const last = c.series.periods[c.series.periods.length - 1] as Period;
        const open: Period = {
          ...last,
          to: null,
          kind: "rate",
          value: "4.25",
          unit: "percent_per_year",
        };
        // facts accepts one unit per dated series, so the whole series takes the unit of the open period.
        const periods = [...c.series.periods.slice(0, -1), open].map(
          (p): Period => ({ ...p, unit: "percent_per_year" }),
        );
        const index = indexOf([...DISTRACTORS, ...periods.map(periodFact)]);
        const asOf = c.asOf < open.from ? open.from : c.asOf;
        const loan: LoanConfig = { ...c.loan, rate: { source: "fact", fact_prefix: PREFIX } };
        return { series: { periods, index }, loan, balance: c.balance, asOf };
      });
    fc.assert(
      fc.property(openCase, (c) => {
        expect(run(c)).toEqual(singleRateResult(c));
      }),
    );
  });
});

describe("K18: nothing thrown, pure and deterministic", () => {
  it("UnknownFactError is never thrown, and nothing else is thrown for a loan config accepts", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        let thrown: unknown;
        try {
          run(c);
        } catch (error) {
          thrown = error;
        }
        expect(thrown instanceof UnknownFactError).toBe(false);
        expect(thrown).toBeUndefined();
      }),
    );
  });

  it("the same input gives the same result; a deeply frozen loan and the facts index are not changed", () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const loanBefore = structuredClone(c.loan);
        const factsBefore = structuredClone(allFacts(c.series.index));
        for (const part of reachable(c.loan)) Object.freeze(part);
        const first = run(c);
        expect(run(c)).toEqual(first);
        expect(c.loan).toEqual(loanBefore);
        expect(allFacts(c.series.index)).toEqual(factsBefore);
      }),
    );
  });
});
