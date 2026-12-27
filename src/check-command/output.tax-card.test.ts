// T102 check command: taxCardLine (src/check-command/SPEC.md § Output, Tax card; criteria CG2 and CG3). Every kind of
// result and every reason of `unknown` has its expected text here. All values are synthetic.
import { beforeAll, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { TaxCardCheck } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deepFreeze } from "../../tests/helpers/reconcile.js";
import { ore } from "../core/index.js";
import type { TaxCardGapUnknown } from "../tax/index.js";

/** The internal function, with the signature of the SPEC (§ Check command, "Internal"). */
type Output = {
  readonly taxCardLine: (check: TaxCardCheck, showAmounts: boolean) => string;
};
let output: Output;
beforeAll(async () => {
  // output.ts is not part of the public API, so there is no stub of it: it is found when the tests run.
  const file = new URL("./output.ts", import.meta.url).href;
  output = (await import(/* @vite-ignore */ file)) as Output;
});

/** The line of a result; frozen, because the function is pure. */
const line = (check: TaxCardCheck, showAmounts: boolean): string =>
  output.taxCardLine(deepFreeze(check), showAmounts);

/** A gap of `gap` øre, with interest amounts that differ from each other and from the gap. */
const gapOf = (gap: number, card = 1_234_567, expected = 7_654_321): TaxCardCheck => ({
  kind: "gap",
  year: 2031,
  cardInterest: ore(card),
  expectedInterest: ore(expected),
  gap: ore(gap),
  sources: ["data/tax/2031.json#ordinary_income.rate", "tax.interest_deduction.scope"],
});
const START =
  "tax card: gap computed, income year 2031, interest on the card 12345.67 kr, expected interest 76543.21 kr, gap ";
const MAX = Number.MAX_SAFE_INTEGER;
const GAPS = [
  { gap: 5, end: "0.05 kr in yearly tax, too much is withheld" },
  { gap: 123_456, end: "1234.56 kr in yearly tax, too much is withheld" },
  { gap: MAX, end: "90071992547409.91 kr in yearly tax, too much is withheld" },
  { gap: -5, end: "-0.05 kr in yearly tax, too little is withheld" },
  { gap: -MAX, end: "-90071992547409.91 kr in yearly tax, too little is withheld" },
  { gap: 0, end: "0.00 kr in yearly tax" },
];

const unknown = (reason: TaxCardGapUnknown): TaxCardCheck => ({
  kind: "unknown",
  year: 2031,
  reason,
});
const REASONS: Readonly<Record<Exclude<TaxCardGapUnknown["kind"], "unknown-value">, true>> = {
  "no-card-interest": true,
  "no-expected-interest": true,
  "missing-year": true,
  "proposal-year": true,
};
const reasons = Object.keys(REASONS) as (keyof typeof REASONS)[];
const SOURCES = [
  "data/tax/2031.json#ordinary_income.rate",
  "data/tax/2031.json#ordinary_income.rate_finnmark_nord_troms",
  "tax.interest_deduction.scope",
];
const ERROR: TaxCardCheck = { kind: "error", code: "data-not-loaded" };

describe("CG2 the line of the tax card without showAmounts", () => {
  it.each(GAPS)("a gap of $gap øre: the same line for every gap", ({ gap }) => {
    expect(line(gapOf(gap), false)).toBe("tax card: gap computed");
  });

  it.each(reasons)("unknown, %s", (kind) => {
    expect(line(unknown({ kind }), false)).toBe(`tax card: unknown, ${kind}`);
  });

  it.each(SOURCES)("unknown, unknown-value: without its source %s", (source) => {
    const check = unknown({ kind: "unknown-value", source });
    expect(line(check, false)).toBe("tax card: unknown, unknown-value");
  });

  it("error, data-not-loaded", () => {
    expect(line(ERROR, false)).toBe("tax card: error, data-not-loaded");
  });
});

describe("CG3 the line of the tax card with showAmounts", () => {
  it.each(GAPS)("a gap of $gap øre ends with: $end", ({ gap, end }) => {
    expect(line(gapOf(gap), true)).toBe(`${START}${end}`);
  });

  it("a gap of 0 between equal amounts, and the smallest and the largest amounts of interest", () => {
    expect(line(gapOf(0, 0, 0), true)).toBe(
      "tax card: gap computed, income year 2031, interest on the card 0.00 kr, expected interest 0.00 kr, gap 0.00 kr in yearly tax",
    );
    expect(line(gapOf(-5, MAX, 5), true)).toBe(
      "tax card: gap computed, income year 2031, interest on the card 90071992547409.91 kr, expected interest 0.05 kr, gap -0.05 kr in yearly tax, too little is withheld",
    );
  });

  it.each(SOURCES)("unknown, unknown-value goes on with its source %s", (source) => {
    const check = unknown({ kind: "unknown-value", source });
    expect(line(check, true)).toBe(`tax card: unknown, unknown-value, ${source}`);
  });

  it.each(reasons)("unknown, %s: the same line as without the option", (kind) => {
    expect(line(unknown({ kind }), true)).toBe(`tax card: unknown, ${kind}`);
  });

  it("error: the same line as without the option", () => {
    expect(line(ERROR, true)).toBe("tax card: error, data-not-loaded");
  });
});
