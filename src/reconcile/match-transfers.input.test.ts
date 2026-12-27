// T092 reconcile: wrong input to matchTransfers (src/reconcile/SPEC.md § Wrong input to matching; acceptance
// criterion TM8). All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { mar } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { groupOf, into, matches, NONE, out, pair, rec, tr } from "../../tests/helpers/transfers.js";
import type { TransferRecord } from "./index.js";
import { matchTransfers } from "./index.js";

const M = Number.MAX_SAFE_INTEGER;
const GOOD = [out("a1", mar(2)), into("b1", mar(4))];

/** The RangeError that matchTransfers throws; fails the test when it throws nothing or another error. */
function rangeErrorOf(
  records: readonly TransferRecord[],
  maxDays: number,
  about: string,
): RangeError {
  let caught: unknown;
  try {
    matchTransfers(records, maxDays);
  } catch (error) {
    caught = error;
  }
  expect(caught, about).toBeInstanceOf(RangeError);
  return caught as RangeError;
}

describe("TM8 maxDays must be a safe integer of at least 0", () => {
  const WRONG = [-1, 1.5, Number.NaN, M + 1, -0.5, -M, Infinity, -Infinity];

  it("each other number throws RangeError, also without records", () => {
    for (const maxDays of WRONG) {
      rangeErrorOf(GOOD, maxDays, `maxDays ${String(maxDays)}`);
      rangeErrorOf([], maxDays, `maxDays ${String(maxDays)} without records`);
    }
  });

  it("the message names the argument, and not its value", () => {
    for (const maxDays of WRONG) {
      const { message } = rangeErrorOf(GOOD, maxDays, String(maxDays));
      expect(message).toContain("maxDays");
      expect(message).not.toContain(String(maxDays));
    }
  });

  it("0 is accepted", () => {
    expect(matchTransfers(GOOD, 0)).toStrictEqual(NONE);
  });

  it("2^53 − 1 is accepted, with the same result as the number of days between the dates, at once", () => {
    const [a1, b1] = [out("a1", "2026-01-01"), into("b1", "2027-01-01")];
    expect(matchTransfers([a1, b1], 364)).toStrictEqual(NONE);
    expect(matchTransfers([a1, b1], 365)).toStrictEqual(matches([pair(a1, b1)]));
    expect(matchTransfers([a1, b1], M)).toStrictEqual(matches([pair(a1, b1)]));
    const three = [a1, b1, into("c1", "2027-01-01")];
    expect(matchTransfers(three, M)).toStrictEqual(groupOf(...three));
    // Records that are left without a partner at every distance.
    expect(matchTransfers([a1, out("b1", mar(2)), rec("c1", mar(3), 7)], M)).toStrictEqual(NONE);
  }, 2_000);
});

describe("TM8 every bookingDate must be a valid date", () => {
  const WRONG = [
    "2026-02-30",
    "",
    "2026-02-29",
    "2100-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-03-00",
    "2026-3-2",
    "20260302",
    "02.03.2026",
    "2026-03-02T00:00:00Z",
    " 2026-03-02",
    "2026-03-02\n",
  ];

  it("each other text throws RangeError, whatever the record and its place", () => {
    for (const date of WRONG) {
      const about = JSON.stringify(date);
      rangeErrorOf([out("a1", date), into("b1", mar(4))], 3, `${about} first`);
      rangeErrorOf([out("a1", mar(2)), into("b1", date)], 3, `${about} last`);
      rangeErrorOf([out("a1", date)], 3, `${about} alone`);
      rangeErrorOf([...GOOD, rec("c1", date, 0)], 3, `${about} with amount 0`);
      rangeErrorOf([...GOOD, out("c1", date, 7)], 0, `${about} without a partner`);
    }
  });

  it("29 February of a leap year is accepted", () => {
    const [a1, b1] = [out("a1", "2028-02-29"), into("b1", "2028-02-29")];
    expect(matchTransfers([a1, b1], 0)).toStrictEqual(matches([pair(a1, b1)]));
  });
});

describe("TM8 no two records have the same accountId and id", () => {
  it("two such records throw RangeError, also when they differ or are not next to each other", () => {
    const [a1, b1] = [out("a1", mar(2)), into("b1", mar(2))];
    rangeErrorOf([a1, a1], 3, "the same record twice");
    rangeErrorOf([a1, b1, { ...a1 }], 3, "a copy");
    rangeErrorOf([a1, b1, out("a1", mar(9))], 3, "another date");
    rangeErrorOf([a1, b1, out("a1", mar(2), 7)], 3, "another amount");
    rangeErrorOf([a1, b1, into("a1", mar(2))], 3, "another sign");
    rangeErrorOf([rec("c1", mar(2), 0), b1, rec("c1", mar(3), 0)], 3, "amounts of 0");
  });

  it("the same id in two accounts is accepted", () => {
    const [from, to] = [tr("acc-001", "same", mar(2), -500), tr("acc-002", "same", mar(2), 500)];
    expect(matchTransfers([from, to], 3)).toStrictEqual(matches([pair(from, to)]));
  });

  it("an account and id that only together make the same text are accepted", () => {
    for (const between of ["", "-", ":", " ", "/", "|"]) {
      const from = tr("acc-1", `1${between}x`, mar(2), -500);
      const to = tr(`acc-1${between}1`, "x", mar(2), 500);
      expect(matchTransfers([from, to], 3), between).toStrictEqual(matches([pair(from, to)]));
    }
  });
});

describe("TM8 no message holds a value of a record", () => {
  const marked = tr("MARKER-ACCOUNT", "MARKER-ID", "2026-02-11", -7_654_321);
  const VALUES = ["MARKER", "2026", "02-11", "02-30", "7654321", "7 654 321", "7,654,321"];

  it.each([
    { name: "a wrong maxDays", records: [marked], maxDays: -1 },
    { name: "a wrong date", records: [{ ...marked, bookingDate: "2026-02-30" }], maxDays: 3 },
    { name: "the same accountId and id twice", records: [marked, { ...marked }], maxDays: 3 },
  ])("$name", ({ name, records, maxDays }) => {
    const error = rangeErrorOf(records, maxDays, name);
    expect(error.message).not.toBe("");
    for (const value of VALUES) expect(error.message).not.toContain(value);
    expect(error.cause).toBeUndefined();
  });
});
