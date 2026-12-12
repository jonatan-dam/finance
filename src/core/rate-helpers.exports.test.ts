// T013 Rate helpers: exports and the TypeError for a Rate that core did not create
// (SPEC.md § Money › Rate helpers, "Errors"; acceptance criteria R12 and R13, exports part).
import { describe, expect, it } from "vitest";
import * as core from "./index.js";
import type { Rate } from "./index.js";
import {
  addRates,
  compareRates,
  maxRate,
  minRate,
  multiplyDivide,
  ore,
  parsePercent,
  rateEquals,
  rateSign,
  rateToDecimalString,
  rateToPercentString,
  subtractRates,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MODES, unwrap } from "../../tests/helpers/money.js";

const RATE_HELPERS = [
  "addRates",
  "subtractRates",
  "compareRates",
  "rateEquals",
  "maxRate",
  "minRate",
  "rateSign",
  "rateToDecimalString",
  "rateToPercentString",
  "multiplyDivide",
] as const;

describe("R13 the ten Rate helpers are exported from src/core/index.ts", () => {
  it.each(RATE_HELPERS)("%s is an exported function", (name) => {
    expect(typeof (core as Record<string, unknown>)[name]).toBe("function");
  });
});

describe("R12 each new function throws TypeError for a Rate argument that core did not create", () => {
  const good = (): Rate => unwrap(parsePercent("5"));

  /** Values typed as Rate that no core function created. */
  const nullPrototype: unknown = Object.create(null);
  const foreignRates: [string, Rate][] = [
    ["{}", {} as Rate],
    // Has the type's shape, so it type-checks without an assertion; core still did not create it.
    ['{ __brand: "Rate" }', { __brand: "Rate" }],
    ["a null-prototype object", nullPrototype as Rate],
  ];

  /** Every Rate argument position of every new function, called with `bad` in that position. */
  const calls: [string, (bad: Rate) => unknown][] = [
    ["addRates(bad, good)", (bad) => addRates(bad, good())],
    ["addRates(good, bad)", (bad) => addRates(good(), bad)],
    ["subtractRates(bad, good)", (bad) => subtractRates(bad, good())],
    ["subtractRates(good, bad)", (bad) => subtractRates(good(), bad)],
    ["compareRates(bad, good)", (bad) => compareRates(bad, good())],
    ["compareRates(good, bad)", (bad) => compareRates(good(), bad)],
    ["rateEquals(bad, good)", (bad) => rateEquals(bad, good())],
    ["rateEquals(good, bad)", (bad) => rateEquals(good(), bad)],
    ["maxRate(bad)", (bad) => maxRate(bad)],
    ["maxRate(bad, good)", (bad) => maxRate(bad, good())],
    ["maxRate(good, bad)", (bad) => maxRate(good(), bad)],
    ["maxRate(good, good, bad)", (bad) => maxRate(good(), good(), bad)],
    ["minRate(bad)", (bad) => minRate(bad)],
    ["minRate(bad, good)", (bad) => minRate(bad, good())],
    ["minRate(good, bad)", (bad) => minRate(good(), bad)],
    ["minRate(good, good, bad)", (bad) => minRate(good(), good(), bad)],
    ["rateSign(bad)", (bad) => rateSign(bad)],
    ["rateToDecimalString(bad)", (bad) => rateToDecimalString(bad)],
    ["rateToPercentString(bad)", (bad) => rateToPercentString(bad)],
    ...MODES.map((mode): [string, (bad: Rate) => unknown] => [
      `multiplyDivide(m, bad, 12, "${mode}")`,
      (bad) => multiplyDivide(ore(1000), bad, 12, mode),
    ]),
  ];

  const cases = calls.flatMap(([call, f]) =>
    foreignRates.map(([what, bad]) => ({ call, what, f, bad })),
  );

  it.each(cases)("$call with bad = $what", ({ f, bad }) => {
    expect(() => f(bad)).toThrow(TypeError);
  });
});
