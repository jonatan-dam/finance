// T189 reconcile, SB1 route: the results for lags, signs and pushes (src/reconcile/SPEC.md § Synthetic examples on the
// SB1 route; criteria BV1 and BV2). Each stage is a test: "after 3" has the first three balances and the records with a
// number up to 3. The examples are in fixtures/reconcile/sb1-lag-examples.json and sb1-push-examples.json. All data is
// synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  idsOf,
  LAG_FILE,
  LAG_STAGES,
  PUSH_FILE,
  PUSH_STAGES,
} from "../../tests/helpers/reconcile-sb1.js";
import { compareBalances, compareWithActual } from "./index.js";

const numbered = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `Q${String(from + i)}`);

describe("BV1 lags: compareBalances at each stage", () => {
  it("the fixture is synthetic and has Q1 to Q13 with 37 stages, and all together give their results", () => {
    expect(readJson(LAG_FILE)).toHaveProperty("_synthetic", true);
    expect(new Set(LAG_STAGES.map(({ name }) => name)).size).toBe(LAG_STAGES.length);
    expect(idsOf(LAG_STAGES)).toEqual(numbered(1, 13));
    expect(LAG_STAGES).toHaveLength(37);
    expect(LAG_STAGES.map(({ input }) => compareBalances(input))).toStrictEqual(
      LAG_STAGES.map(({ expected }) => expected),
    );
  });

  // Not it.each: that cuts a long name off before the stage.
  for (const { name, input, expected } of LAG_STAGES)
    it(name, () => {
      expect(compareBalances(input)).toStrictEqual(expected);
    });
});

describe("BV2 after a push: compareWithActual at each stage", () => {
  it("the fixture is synthetic and has Q14 to Q16 with 7 stages, and all together give their results", () => {
    expect(readJson(PUSH_FILE)).toHaveProperty("_synthetic", true);
    expect(idsOf(PUSH_STAGES)).toEqual(numbered(14, 16));
    expect(PUSH_STAGES).toHaveLength(7);
    expect(PUSH_STAGES.map(({ input }) => compareWithActual(input))).toStrictEqual(
      PUSH_STAGES.map(({ expected }) => expected),
    );
  });

  // Not it.each: that cuts a long name off before the stage.
  for (const { name, input, expected } of PUSH_STAGES)
    it(name, () => {
      expect(compareWithActual(input)).toStrictEqual(expected);
    });

  it("Q16: the balance check of the same account is equal with difference 0, whatever the limit", () => {
    const named = PUSH_STAGES.filter(({ balanceCheck }) => balanceCheck !== null);
    expect(idsOf(named)).toEqual(["Q16"]);
    for (const { input, balanceCheck } of named)
      expect(compareBalances(input)).toStrictEqual(balanceCheck);
  });
});
