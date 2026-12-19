// T048 Actual push: the synthetic examples X1 to X19 (src/actual-sync/SPEC.md § Synthetic examples;
// acceptance criterion P14). Inputs and expected results are in fixtures/actual-sync/push-examples.json.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { EXAMPLES, entry, plan, record, TARGET } from "../../tests/helpers/actual-sync.js";
import { actualBalance, planPush, resolvePushTargets } from "./index.js";

describe("P14 every synthetic example of the SPEC", () => {
  for (const x of EXAMPLES.plans) {
    it(`${x.id} ${x.title}`, () => {
      const result = plan([record(x.record)], x.entries.map(entry), x.pushed);
      expect(result).toStrictEqual({ target: TARGET, ...x.expected });
    });
  }

  it("X14 error: booked without a booking date", () => {
    expect(planPush(TARGET, [record(EXAMPLES.error.record)], [], [])).toStrictEqual({
      ok: false,
      error: EXAMPLES.error.expected,
    });
  });

  it("X15 accounts: one target, and the issues unmapped, closed and not-found", () => {
    const { configured, actual, expected } = EXAMPLES.accounts;
    expect(resolvePushTargets(configured, actual)).toStrictEqual(expected);
  });

  it("X16 balance: cleared 988000, uncleared −5000", () => {
    const { entries, expected } = EXAMPLES.balance;
    expect(actualBalance(entries.map(entry))).toStrictEqual(expected);
  });
});
