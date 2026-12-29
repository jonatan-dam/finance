// Generators for the property tests of the payment detection
// (src/loans/payment-detection.properties.test.ts, T147, criterion LP12): 1 to 3 loans with the terms,
// series, dates and holidays of D18, their rules, 0 to 4 balances and 0 to 20 records. Most records are
// written for one of the loans, so that payments, returns and unclear records are all common. Every value
// is synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { IsoDate, LoanConfig, LoanDetection } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { LoanBalance, LoanDays, LoanPaymentRecord } from "../../src/loans/index.js";
import { m } from "./loans.js";
import { type BalancesCase, balancesCaseArb, deepFreeze } from "./monthly-balances.js";
import { addDays } from "./schedule-input.js";

const ACCOUNTS = ["acc-001", "acc-002"] as const;
const PAYEE_ACCOUNTS = ["0000.00.00001", "00000000002", "no00 0000 0000 001"] as const;
const KIDS = ["000 111", "000222", "a7"] as const;
const NAMES = ["Example  Lender", "L\u00e5n", "lender"] as const;
/** The largest generated amount of a record, 10¹² øre. */
const MAX_AMOUNT = 1_000_000_000_000;

/** One loan with its balances and the facts of its rate. */
export type DetectedLoan = {
  readonly loan: LoanConfig;
  readonly balances: readonly LoanBalance[];
  readonly facts: FactIndex;
  /** A day near the balances, also when there are none. */
  readonly around: IsoDate;
};

/** The arguments of one run of the four functions. */
export type DetectionCase = {
  readonly loans: readonly DetectedLoan[];
  readonly records: readonly LoanPaymentRecord[];
  readonly days: LoanDays;
};

/** One to three rules, of which each value is often shared with another loan. */
const detectionArb: fc.Arbitrary<LoanDetection> = fc
  .record({
    from_account: fc.constantFrom(ACCOUNTS[0], ACCOUNTS[0], ACCOUNTS[0], ACCOUNTS[1]),
    payee_account: fc.constantFrom(...PAYEE_ACCOUNTS),
    kid: fc.constantFrom(...KIDS),
    payee_name_contains: fc.constantFrom(...NAMES),
    /** Which of the three rules the loan has: a number from 1 to 7, one bit for each. */
    rules: fc.integer({ min: 1, max: 7 }),
  })
  .map(({ from_account, payee_account, kid, payee_name_contains, rules }) => ({
    from_account,
    ...(rules % 2 === 1 ? { payee_account } : {}),
    ...(Math.floor(rules / 2) % 2 === 1 ? { kid } : {}),
    ...(rules >= 4 ? { payee_name_contains } : {}),
  }));

const loansArb: fc.Arbitrary<DetectedLoan[]> = fc
  .array(fc.tuple(balancesCaseArb, detectionArb, fc.integer({ min: 0, max: 4 })), {
    minLength: 1,
    maxLength: 3,
  })
  .map((list) =>
    list.map(
      ([{ loan, balances, facts }, detection, count]: [BalancesCase, LoanDetection, number], i) => {
        const id = `loan-${String(i + 1)}`;
        return {
          loan: { ...loan, id, detection },
          balances: balances.slice(0, count).map((b) => ({ ...b, loanId: id })),
          facts,
          around: balances[0]?.day ?? "2030-01-01",
        };
      },
    ),
  );

/** What a record says of a rule: its value, nothing, or something else. */
const saysArb = fc.oneof(
  { weight: 12, arbitrary: fc.constant("value" as const) },
  { weight: 1, arbitrary: fc.constant("nothing" as const) },
  { weight: 1, arbitrary: fc.constant("other" as const) },
);

/** Øre: small, of the size of an instalment of `balance`, or anything up to 10¹². */
function amountArb(balance: number): fc.Arbitrary<number> {
  return fc.oneof(
    { weight: 1, arbitrary: fc.constantFrom(1, MAX_AMOUNT) },
    { weight: 2, arbitrary: fc.integer({ min: 1, max: 200_000 }) },
    {
      weight: 6,
      arbitrary: fc.integer({ min: 6, max: 120 }).map((n) => Math.floor(balance / n) + 1),
    },
    { weight: 1, arbitrary: fc.integer({ min: 1, max: MAX_AMOUNT }) },
  );
}

function recordArb(loans: readonly DetectedLoan[]): fc.Arbitrary<Omit<LoanPaymentRecord, "id">> {
  return fc.constantFrom(...loans).chain(({ loan, balances, around }) =>
    fc.constantFrom({ day: around, balance: 1_000_000 }, ...balances).chain((near) =>
      fc
        .record({
          day: fc.oneof(
            { weight: 4, arbitrary: fc.integer({ min: 0, max: 150 }) },
            { weight: 1, arbitrary: fc.integer({ min: -60, max: 1200 }) },
          ),
          amount: amountArb(near.balance),
          sign: fc.constantFrom(-1, -1, -1, -1, -1, -1, -1, 1),
          zero: fc.integer({ min: 0, max: 30 }).map((n) => n === 0),
          status: fc.oneof(
            { weight: 14, arbitrary: fc.constant("booked" as const) },
            { weight: 1, arbitrary: fc.constantFrom("pending" as const, "vanished" as const) },
          ),
          account: saysArb,
          kid: saysArb,
          name: saysArb,
          otherAccount: fc.integer({ min: 0, max: 20 }).map((n) => n === 0),
        })
        .map((r): Omit<LoanPaymentRecord, "id"> => {
          const { payee_account, kid, payee_name_contains, from_account } = loan.detection;
          const party = r.sign < 0 ? "creditor" : "debtor";
          const text = (says: typeof r.kid, value: string, other: string) =>
            says === "value" ? value : says === "other" ? other : null;
          const kidText = text(r.kid, (kid ?? "000333").replaceAll(" ", ""), "9000111");
          return {
            accountId: r.otherAccount ? "acc-003" : from_account,
            status: r.status,
            bookingDate: r.status === "pending" ? null : addDays(near.day, r.day),
            amount: m(r.zero ? 0 : r.sign * r.amount),
            description: kidText === null ? "" : `KID ${kidText}`,
            fields: {
              [`${party}_account`]: text(r.account, payee_account ?? "00000000003", "00000000004"),
              [`${party}_name`]: text(r.name, `To ${payee_name_contains ?? "a person"} AS`, "Shop"),
            },
          };
        }),
    ),
  );
}

/** A range of 1 to 1500 days, near the balances of the first loan. */
function daysArb(around: IsoDate): fc.Arbitrary<LoanDays> {
  return fc
    .tuple(
      fc.oneof(fc.integer({ min: -400, max: 400 }), fc.integer({ min: -30, max: 60 })),
      fc.oneof(fc.integer({ min: 0, max: 90 }), fc.integer({ min: 0, max: 1499 })),
    )
    .map(([start, length]) => ({
      from: addDays(around, start),
      to: addDays(around, start + length),
    }));
}

/** The cases of LP12. Every argument is frozen, so a function that changes one throws. */
export const detectionCaseArb: fc.Arbitrary<DetectionCase> = loansArb.chain((loans) =>
  fc
    .record({
      // Without `size`, fast-check rarely makes a list of more than 10.
      records: fc.array(recordArb(loans), { maxLength: 20, size: "max" }),
      days: daysArb(loans[0]?.around ?? "2030-01-01"),
    })
    .map(({ records, days }) => {
      const numbered = records.map((r, i) => ({ ...r, id: `r${String(i)}` }));
      deepFreeze([numbered, days, loans.map(({ loan, balances }) => [loan, balances])]);
      return { loans, records: numbered, days };
    }),
);
