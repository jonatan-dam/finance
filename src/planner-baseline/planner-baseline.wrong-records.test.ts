// T173 planner baseline: the two corrections of src/planner-baseline/SPEC.md § Errors and wrong use for `buildBaseline`
// (T170). A booked record without a booking day gives a `TypeError`, also when no month is counted; and
// `findLoanPayments` and `matchTransfers` are called, and so can throw, only when months are counted. The code exists
// already. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  A1,
  A2,
  build,
  buildError,
  configOf,
  FIRST,
  inputOf,
  type InputOver,
  loanOf,
  manualCategory,
  OFF,
  rec,
  tryBuild,
} from "../../tests/helpers/stored-baseline.js";
import type { BaselineInput } from "./index.js";

const CONFIG = configOf({ loans: [loanOf("loan-1", { payee_account: "SYNTHETIC-PAYEE" })] });

/** The TypeError that `buildBaseline` throws for this input. */
function typeErrorOf(input: BaselineInput): TypeError {
  let thrown: unknown = null;
  try {
    tryBuild(input);
  } catch (error) {
    thrown = error;
  }
  return thrown instanceof TypeError ? thrown : expect.fail(`no TypeError, but ${String(thrown)}`);
}

describe("§ Errors and wrong use: a booked record without a booking day", () => {
  /** A record of the account without a booking day, next to a valid one. */
  const inputWith = (accountId: string, over: Omit<InputOver, "records"> = {}) => {
    const { bookingDate: _day, ...record } = rec("2026-03-10", -98_765, {
      accountId,
      id: "synthetic-id",
      description: "SYNTHETIC DESCRIPTION",
    });
    expect(_day).toBe("2026-03-10");
    return inputOf(CONFIG, { ...over, records: [FIRST, { ...record, bookingDate: null }] });
  };

  function expectAccountsError(input: BaselineInput): void {
    const { message } = typeErrorOf(input);
    expect(message).toContain("accounts");
    for (const value of ["acc-", "synthetic-id", "SYNTHETIC", "98765", "2026"])
      expect(message).not.toContain(value);
  }

  it.each([A1, A2, OFF])(
    "in %s, on or off budget, gives a TypeError that names only accounts",
    (id) => {
      expectAccountsError(inputWith(id));
    },
  );

  it("also when no month is counted", () => {
    const valid = inputOf(CONFIG, { records: [FIRST], importedTo: null });
    expect(build(valid).months).toEqual({ kind: "none", reason: "not-imported" });
    for (const id of [A1, OFF]) expectAccountsError(inputWith(id, { importedTo: null }));
  });

  it("reserved-id comes before it", () => {
    const manual = { categories: [manualCategory("unsorted", [1])] };
    expect(buildError(inputWith(A1, { manual }))).toEqual({ kind: "reserved-id" });
  });

  it("it comes before manual-history-empty", () => {
    const manual = { categories: [manualCategory("cat-own", [])] };
    expect(buildError(inputOf(CONFIG, { records: [FIRST], manual }))).toEqual({
      kind: "manual-history-empty",
      id: "cat-own",
    });
    expectAccountsError(inputWith(A1, { manual }));
  });

  it("a pending or vanished record without a booking day is no wrong use", () => {
    for (const status of ["pending", "vanished"] as const) {
      const record = { ...rec("2026-03-10", -98_765, { status }), bookingDate: null };
      expect(tryBuild(inputOf(CONFIG, { records: [FIRST, record] })).ok, status).toBe(true);
    }
  });
});

describe("§ Errors and wrong use: what findLoanPayments and matchTransfers throw", () => {
  /** Two records of one account with the same id: wrong use of both functions. */
  const twice = [rec("2026-03-10", -1, { id: "twice" }), rec("2026-03-11", -2, { id: "twice" })];

  it("propagates when months are counted", () => {
    expect(() => tryBuild(inputOf(CONFIG, { records: [FIRST, ...twice] }))).toThrow(/same/);
  });

  it("is never thrown when no month is counted, because neither is called", () => {
    const { months } = build(inputOf(CONFIG, { records: [FIRST, ...twice], importedTo: null }));
    expect(months).toEqual({ kind: "none", reason: "not-imported" });
  });
});
