// T017 loans Amortisation: scheduleFromPayment (src/loans/SPEC.md § Amortisation › Rules › Fixed
// payment, Early row bound; acceptance criteria A6, A7, A8, A9 (fixed payment), A17; examples X6, X7, X8, X16).
import { describe, expect, it } from "vitest";
import type { RoundingMode } from "../core/index.js";
import { scheduleFromPayment } from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { conv, m, MODES, pct, row, unwrap, withoutFees } from "../../tests/helpers/loans.js";

const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;
const DEFAULT_MODE: RoundingMode = "half-away-from-zero";

/** A test that must return quickly: an implementation that iterates to maxRows 10⁹ would not. */
const FAST = { timeout: 2_000 };

describe("A6 a payment above row 1's interest gives rows with principal min(payment − interest, balance)", () => {
  it("X6: scheduleFromPayment(100 000, 12 %, 30 000, 0): four rows, last payment 12 248", () => {
    const rows = unwrap(scheduleFromPayment(m(100_000), pct("12"), m(30_000), m(0)));
    expect(rows).toEqual([
      row(1, 30_000, 1_000, 29_000, 0, 71_000),
      row(2, 30_000, 710, 29_290, 0, 41_710),
      row(3, 30_000, 417, 29_583, 0, 12_127),
      row(4, 12_248, 121, 12_127, 0, 0),
    ]);
  });

  it("X8: scheduleFromPayment(1 000, rate 0, 300, 0): payment 300, 300, 300, 100", () => {
    const rows = unwrap(scheduleFromPayment(m(1_000), pct("0"), m(300), m(0)));
    expect(rows).toEqual([
      row(1, 300, 0, 300, 0, 700),
      row(2, 300, 0, 300, 0, 400),
      row(3, 300, 0, 300, 0, 100),
      row(4, 100, 0, 100, 0, 0),
    ]);
  });

  it("a payment of at least balance + interest clears the balance in one row", () => {
    const rows = unwrap(scheduleFromPayment(m(100_000), pct("12"), m(500_000), m(0)));
    expect(rows).toEqual([row(1, 101_000, 1_000, 100_000, 0, 0)]);
  });

  it("a payment 1 øre above row 1's interest is accepted when maxRows allows the rows", () => {
    // Rate 0 and payment 1: each row repays 1 øre, so 5 øre take exactly 5 rows.
    const rows = unwrap(scheduleFromPayment(m(5), pct("0"), m(1), m(0), conv(DEFAULT_MODE, 5)));
    expect(rows.map((r) => r.principal)).toEqual([1, 1, 1, 1, 1]);
    expect(rows.map((r) => r.balanceAfter)).toEqual([4, 3, 2, 1, 0]);
  });
});

describe("A7 a payment ≤ row 1's interest gives payment-too-low without iterating to maxRows", () => {
  it("X7: scheduleFromPayment(100 000, 12 %, 1 000, 0): payment equals the interest", () => {
    expect(scheduleFromPayment(m(100_000), pct("12"), m(1_000), m(0))).toEqual(TOO_LOW);
  });

  it("a payment below row 1's interest is payment-too-low", () => {
    expect(scheduleFromPayment(m(100_000), pct("12"), m(999), m(0))).toEqual(TOO_LOW);
  });

  it.each(MODES)("X7 with maxRows 10⁹ (%s) returns payment-too-low at once", FAST, (mode) => {
    // ceil(100 000 ÷ 1 000) = 100 ≤ 10⁹, so only the interest check can stop early here.
    expect(
      scheduleFromPayment(m(100_000), pct("12"), m(1_000), m(0), conv(mode, 1_000_000_000)),
    ).toEqual(TOO_LOW);
  });

  it(
    "payment 500 at 12 % on 100 000 with maxRows 10⁹ returns payment-too-low at once",
    FAST,
    () => {
      expect(
        scheduleFromPayment(m(100_000), pct("12"), m(500), m(0), conv(DEFAULT_MODE, 1_000_000_000)),
      ).toEqual(TOO_LOW);
    },
  );
});

describe("A8 more than maxRows rows gives payment-too-low; exactly maxRows rows succeeds", () => {
  it("X7: payment 1 001 with maxRows 2 is payment-too-low", () => {
    expect(
      scheduleFromPayment(m(100_000), pct("12"), m(1_001), m(0), conv(DEFAULT_MODE, 2)),
    ).toEqual(TOO_LOW);
  });

  it("X8 with maxRows 3 (four rows needed) is payment-too-low", () => {
    expect(scheduleFromPayment(m(1_000), pct("0"), m(300), m(0), conv(DEFAULT_MODE, 3))).toEqual(
      TOO_LOW,
    );
  });

  it("X8 with maxRows 4 (exactly four rows) succeeds with the X8 rows", () => {
    const rows = unwrap(
      scheduleFromPayment(m(1_000), pct("0"), m(300), m(0), conv(DEFAULT_MODE, 4)),
    );
    expect(rows.map((r) => r.payment)).toEqual([300, 300, 300, 100]);
  });

  it("interest that adds a row beyond ceil(balance ÷ payment) still counts against maxRows", () => {
    // Derived by hand from the Rules: 100 000 at 12 % with payment 25 000 (half-away-from-zero)
    // has interest 1 000, 760, 518, 273, 26 and needs 5 rows, although ceil(100 000 ÷ 25 000) = 4.
    expect(
      scheduleFromPayment(m(100_000), pct("12"), m(25_000), m(0), conv(DEFAULT_MODE, 4)),
    ).toEqual(TOO_LOW);
    const rows = unwrap(
      scheduleFromPayment(m(100_000), pct("12"), m(25_000), m(0), conv(DEFAULT_MODE, 5)),
    );
    expect(rows).toEqual([
      row(1, 25_000, 1_000, 24_000, 0, 76_000),
      row(2, 25_000, 760, 24_240, 0, 51_760),
      row(3, 25_000, 518, 24_482, 0, 27_278),
      row(4, 25_000, 273, 24_727, 0, 2_551),
      row(5, 2_577, 26, 2_551, 0, 0),
    ]);
  });
});

describe("A9 feePerPayment on a fixed-payment schedule: on every row, nothing else changes", () => {
  it("X6 with fee 2 500: fee 2 500 on all four rows; otherwise the X6 rows", () => {
    const withFee = unwrap(scheduleFromPayment(m(100_000), pct("12"), m(30_000), m(2_500)));
    const noFee = unwrap(scheduleFromPayment(m(100_000), pct("12"), m(30_000), m(0)));
    expect(withFee.map((r) => r.fee)).toEqual([2_500, 2_500, 2_500, 2_500]);
    expect(withoutFees(withFee)).toEqual(noFee);
  });

  it("a fee does not count towards the payment: X7's payment 1 000 with fee 5 000 is still too low", () => {
    expect(scheduleFromPayment(m(100_000), pct("12"), m(1_000), m(5_000))).toEqual(TOO_LOW);
  });
});

describe("A17 early row bound: ceil(balance ÷ payment) > maxRows gives payment-too-low without iterating", () => {
  it(
    "X16: scheduleFromPayment(10¹⁰, rate 0, 1, 0) with maxRows 10⁹ returns payment-too-low at once",
    FAST,
    () => {
      expect(
        scheduleFromPayment(
          m(10_000_000_000),
          pct("0"),
          m(1),
          m(0),
          conv(DEFAULT_MODE, 1_000_000_000),
        ),
      ).toEqual(TOO_LOW);
    },
  );

  it(
    "one above the bound: 10¹⁰ at 0.1 % with payment 10 000 001 and maxRows 999 is payment-too-low",
    FAST,
    () => {
      // Row 1's interest 10¹⁰ × 0.1 % ÷ 12 ≈ 833 333 is below the payment, and
      // ceil(10¹⁰ ÷ 10 000 001) = 1 000 > 999: the same result as the row loop.
      expect(
        scheduleFromPayment(
          m(10_000_000_000),
          pct("0.1"),
          m(10_000_001),
          m(0),
          conv(DEFAULT_MODE, 999),
        ),
      ).toEqual(TOO_LOW);
    },
  );

  it("X8: ceil(1 000 ÷ 300) = 4 = maxRows does not short-circuit and succeeds", () => {
    const rows = unwrap(
      scheduleFromPayment(m(1_000), pct("0"), m(300), m(0), conv(DEFAULT_MODE, 4)),
    );
    expect(rows).toHaveLength(4);
  });

  it("X8: ceil(1 000 ÷ 300) = 4 > maxRows 3 gives payment-too-low", () => {
    expect(scheduleFromPayment(m(1_000), pct("0"), m(300), m(0), conv(DEFAULT_MODE, 3))).toEqual(
      TOO_LOW,
    );
  });

  it("a balance that divides evenly: ceil(1 200 ÷ 300) = 4 = maxRows succeeds in four rows", () => {
    const rows = unwrap(
      scheduleFromPayment(m(1_200), pct("0"), m(300), m(0), conv(DEFAULT_MODE, 4)),
    );
    expect(rows.map((r) => r.payment)).toEqual([300, 300, 300, 300]);
  });
});
