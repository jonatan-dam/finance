// T034 loans: resolveLoanRate (src/loans/SPEC.md § Schedule from config › Rate rules; acceptance
// criteria N1–N4, and the resolveLoanRate part of N9). Index FX and the examples Z1–Z12 are in
// § Synthetic examples; FX is fixtures/loans/facts-fx.json. Every value is synthetic.
import { describe, expect, it } from "vitest";
import { resolveLoanRate } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { pct } from "../../tests/helpers/loans.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  emptyIndex,
  factRate,
  fxIndex,
  fxIndexWithout,
  INVALID_AS_OF,
} from "../../tests/helpers/schedule-from-config.js";

const FX = fxIndex();
const LOAN_RATE = factRate("example.loan_rate");

const P1 = {
  ok: true,
  value: {
    source: "fact",
    annualRate: pct("4.0"),
    factId: "example.loan_rate.p1",
    label: "V",
  },
};
const P2 = {
  ok: true,
  value: {
    source: "fact",
    annualRate: pct("5.0"),
    factId: "example.loan_rate.p2",
    label: "L",
  },
};

const unavailable = (reason: string, prefix: string, factId?: string) => ({
  ok: false,
  error: {
    kind: "rate-unavailable",
    reason,
    prefix,
    ...(factId === undefined ? {} : { factId }),
  },
});
const INVALID_AS_OF_RESULT = { ok: false, error: { kind: "invalid-input", field: "asOf" } };

describe("N1: a config rate is rate.value, whatever the index holds", () => {
  for (const value of ["4.5", "0", "29.99"]) {
    it(`config ${value} %: { source: "config", annualRate: rate.value } with index FX and with an index with no facts (Z12)`, () => {
      const rate = { source: "config", value: pct(value) } as const;
      const expected = { ok: true, value: { source: "config", annualRate: pct(value) } };
      expect(resolveLoanRate(rate, "2030-01-10", FX)).toEqual(expected);
      expect(resolveLoanRate(rate, "2030-01-10", emptyIndex())).toEqual(expected);
    });
  }

  it("Z12: config 0 % as of 2026-12-31 with an index with no facts", () => {
    expect(
      resolveLoanRate({ source: "config", value: pct("0") }, "2026-12-31", emptyIndex()),
    ).toEqual({ ok: true, value: { source: "config", annualRate: pct("0") } });
  });

  it("the annualRate of a config rate is the rate.value object itself", () => {
    const value = pct("4.5");
    const result = resolveLoanRate({ source: "config", value }, "2030-01-10", emptyIndex());
    expect(result.ok && result.value.annualRate).toBe(value);
  });
});

describe("N2: a fact rate is the fact of the series that covers asOf, with its label as stored", () => {
  it("Z1: as of 2030-01-10 it is p1, 4 %, label V", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-01-10", FX)).toEqual(P1);
  });

  it("Z1 with asOf 2030-01-01: the first day of p1 selects p1", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-01-01", FX)).toEqual(P1);
  });

  it("Z2: as of 2030-06-30, the last day of p1, it is p1", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-06-30", FX)).toEqual(P1);
  });

  it("Z3: as of 2030-07-01, the first day of p2, it is p2, 5 %, label L copied as stored", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-07-01", FX)).toEqual(P2);
  });

  it("Z6 date: as of 2030-12-20 it is p2; the last day of p2, 2030-12-31, is p2 too", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-12-20", FX)).toEqual(P2);
    expect(resolveLoanRate(LOAN_RATE, "2030-12-31", FX)).toEqual(P2);
  });

  it("the undated fact example.loan_rate.note never changes the result", () => {
    const withoutNote = fxIndexWithout("example.loan_rate.note");
    for (const asOf of [
      "2029-12-31",
      "2030-01-01",
      "2030-03-15",
      "2030-06-30",
      "2030-07-01",
      "2030-12-31",
      "2031-01-01",
    ])
      expect(resolveLoanRate(LOAN_RATE, asOf, FX), asOf).toEqual(
        resolveLoanRate(LOAN_RATE, asOf, withoutNote),
      );
  });
});

describe("N3: rate errors are results, each with the prefix and, when a fact was found, its id", () => {
  it("Z4: as of 2029-12-31, before p1, gives no-period", () => {
    expect(resolveLoanRate(LOAN_RATE, "2029-12-31", FX)).toEqual(
      unavailable("no-period", "example.loan_rate"),
    );
  });

  it("Z5: as of 2031-01-01, after p2 ends, gives no-period", () => {
    expect(resolveLoanRate(LOAN_RATE, "2031-01-01", FX)).toEqual(
      unavailable("no-period", "example.loan_rate"),
    );
  });

  for (const prefix of ["example.missing", "example.undated_rate"]) {
    it(`Z7: prefix ${prefix} gives unknown-series, without any exception`, () => {
      expect(() => resolveLoanRate(factRate(prefix), "2030-01-10", FX)).not.toThrow();
      expect(resolveLoanRate(factRate(prefix), "2030-01-10", FX)).toEqual(
        unavailable("unknown-series", prefix),
      );
    });
  }

  it("Z7: a fact prefix with an index with no facts gives unknown-series", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-01-10", emptyIndex())).toEqual(
      unavailable("unknown-series", "example.loan_rate"),
    );
  });

  it("Z8: prefix example.flat_rate (unit percent) gives unit-mismatch with factId example.flat_rate.p1", () => {
    expect(resolveLoanRate(factRate("example.flat_rate"), "2030-01-10", FX)).toEqual(
      unavailable("unit-mismatch", "example.flat_rate", "example.flat_rate.p1"),
    );
  });

  it("Z9: prefix example.open_rate (value unknown) gives unknown-value with factId example.open_rate.p1", () => {
    expect(resolveLoanRate(factRate("example.open_rate"), "2030-01-10", FX)).toEqual(
      unavailable("unknown-value", "example.open_rate", "example.open_rate.p1"),
    );
  });

  it("example.open_flat: a fact both unknown and of unit percent gives unknown-value", () => {
    expect(resolveLoanRate(factRate("example.open_flat"), "2030-01-10", FX)).toEqual(
      unavailable("unknown-value", "example.open_flat", "example.open_flat.p1"),
    );
  });

  it("Z10: prefix example.neg_rate resolves to −1 %, returned as it is", () => {
    expect(resolveLoanRate(factRate("example.neg_rate"), "2030-01-10", FX)).toEqual({
      ok: true,
      value: {
        source: "fact",
        annualRate: pct("-1.0"),
        factId: "example.neg_rate.p1",
        label: "V",
      },
    });
  });
});

describe("N4: resolveLoanRate checks asOf first, for both sources", () => {
  const rates = [
    ["a config rate", { source: "config", value: pct("4.5") }],
    ["the fact rate example.loan_rate", LOAN_RATE],
    ["the fact rate example.missing", factRate("example.missing")],
  ] as const;
  for (const [what, rate] of rates)
    for (const asOf of INVALID_AS_OF)
      it(`${what}, asOf ${JSON.stringify(asOf)}: invalid-input asOf, nothing thrown`, () => {
        expect(resolveLoanRate(rate, asOf, FX)).toEqual(INVALID_AS_OF_RESULT);
      });

  it("an invalid asOf with an index with no facts is invalid-input asOf too", () => {
    expect(resolveLoanRate(LOAN_RATE, "2030-02-30", emptyIndex())).toEqual(INVALID_AS_OF_RESULT);
    expect(resolveLoanRate({ source: "config", value: pct("1") }, "", emptyIndex())).toEqual(
      INVALID_AS_OF_RESULT,
    );
  });
});

describe("N9 (resolveLoanRate): no call with index FX throws", () => {
  it("every prefix of FX, a missing prefix and dates in and out of the periods return a result", () => {
    const prefixes = [
      "example.loan_rate",
      "example.flat_rate",
      "example.open_rate",
      "example.open_flat",
      "example.neg_rate",
      "example.undated_rate",
      "example.missing",
      "example",
      "example.loan_rate.p1",
    ];
    for (const prefix of prefixes)
      for (const asOf of ["2029-12-31", "2030-01-10", "2031-01-01", "2030-02-30"]) {
        let result: unknown;
        expect(() => {
          result = resolveLoanRate(factRate(prefix), asOf, FX);
        }, `${prefix} ${asOf}`).not.toThrow();
        expect(result, `${prefix} ${asOf}`).toHaveProperty("ok");
      }
  });
});
