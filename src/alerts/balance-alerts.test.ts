// T098 alerts: balanceAlerts (src/alerts/SPEC.md § Balance that does not match; acceptance criteria AL6 and AL7 and
// the examples B1 to B6 of AL12). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALERT,
  BALANCE_EXAMPLES,
  CODES,
  compared,
  failed,
  failedKey,
  gap,
  REASONS,
  unknown,
} from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import { balanceAlerts } from "./index.js";

const CONFIRMED = gap("2026-03-02", "2026-03-03", true);
const OPEN = gap("2026-03-08", "2026-03-09", false);

describe("AL12 the balance examples of the SPEC", () => {
  it("the fixture holds B1 to B6", () => {
    expect(BALANCE_EXAMPLES.map(({ name }) => name.split(" ")[0])).toEqual(
      Array.from({ length: 6 }, (_, i) => `B${String(i + 1)}`),
    );
    for (const { checks, expected } of BALANCE_EXAMPLES)
      expect(balanceAlerts(checks)).toStrictEqual(expected);
  });

  it.each(BALANCE_EXAMPLES)("$name", ({ checks, expected }) => {
    expect(balanceAlerts(checks)).toStrictEqual(expected);
  });
});

describe("AL6 a mismatch gives one alert per confirmed gap", () => {
  it("in the order of the gaps, with the day `to` in the key, and none for a gap that is not confirmed", () => {
    const gaps = [
      gap("2025-12-30", "2026-01-02", true, -1),
      gap("2026-01-31", "2026-02-01", true, MAX),
      gap("2026-02-01", "2026-02-10", true, -MAX),
      gap("2026-02-10", "2026-02-11", false, 7_000),
    ];
    expect(balanceAlerts([compared("acc-001", "mismatch", gaps)])).toStrictEqual({
      due: [
        ALERT.gap("2026-01-02", "acc-001"),
        ALERT.gap("2026-02-01", "acc-001"),
        ALERT.gap("2026-02-10", "acc-001"),
      ],
      over: [failedKey("acc-001")],
    });
  });

  it("the same day in two accounts gives two keys, in the order of the accounts", () => {
    expect(
      balanceAlerts([
        compared("acc-009", "mismatch", [CONFIRMED, OPEN]),
        compared("acc-002", "mismatch", [CONFIRMED]),
      ]),
    ).toStrictEqual({
      due: [ALERT.gap("2026-03-03", "acc-009"), ALERT.gap("2026-03-03", "acc-002")],
      over: [failedKey("acc-009"), failedKey("acc-002")],
    });
  });

  it("the result does not depend on newerNotCompared", () => {
    for (const newer of [0, 1, 40, MAX]) {
      expect(balanceAlerts([compared("acc-001", "equal", [], newer)])).toStrictEqual({
        due: [],
        over: [failedKey("acc-001")],
      });
      expect(balanceAlerts([compared("acc-001", "unconfirmed", [OPEN], newer)])).toStrictEqual({
        due: [],
        over: [failedKey("acc-001")],
      });
      expect(balanceAlerts([compared("acc-001", "mismatch", [CONFIRMED], newer)])).toStrictEqual({
        due: [ALERT.gap("2026-03-03", "acc-001")],
        over: [failedKey("acc-001")],
      });
    }
  });

  it("unknown gives no alert, whatever the reason", () => {
    expect(REASONS).toHaveLength(3);
    for (const reason of REASONS)
      expect(balanceAlerts([unknown("acc-001", reason)]), reason).toStrictEqual({
        due: [],
        over: [failedKey("acc-001")],
      });
  });
});

describe("AL7 an error gives the alert `check failed`, and every other kind says that it is over", () => {
  it("each code gives the same one alert, and nothing in `over`", () => {
    expect(CODES).toHaveLength(3);
    for (const code of CODES)
      expect(balanceAlerts([failed("acc-001", code)]), code).toStrictEqual({
        due: [ALERT.failed("acc-001")],
        over: [],
      });
  });

  it("all kinds together: each account has its own alerts and its own key, in the order of the input", () => {
    expect(
      balanceAlerts([
        failed("acc-006", "storage"),
        compared("acc-005", "equal"),
        compared("acc-004", "mismatch", [CONFIRMED, OPEN]),
        failed("acc-003", "amount-out-of-range"),
        compared("acc-002", "unconfirmed", [OPEN]),
        unknown("acc-001", "balance-includes-pending"),
      ]),
    ).toStrictEqual({
      due: [ALERT.failed("acc-006"), ALERT.gap("2026-03-03", "acc-004"), ALERT.failed("acc-003")],
      over: ["acc-005", "acc-004", "acc-002", "acc-001"].map(failedKey),
    });
  });
});
