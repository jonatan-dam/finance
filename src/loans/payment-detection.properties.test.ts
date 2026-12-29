// T147 loans: property tests of every invariant of the payment detection (src/loans/SPEC.md § Invariants ›
// Payment detection; the second half of acceptance criterion LP12). The cases are in
// tests/helpers/payment-detection-cases.ts, with frozen arguments. Each property counts the cases that it is
// about. Every value is synthetic. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IsoDate, LoanConfig } from "../config/index.js";
import type { LoanPayment, LoanPaymentDivision, LoanPaymentTotals } from "./index.js";
import {
  divideLoanPayments,
  findLoanPayments,
  loanScheduleFromConfig,
  missingLoanPayments,
  totalLoanPayments,
} from "./index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type DatedCase, datedCaseArb } from "../../tests/helpers/dated-plan-cases.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { insideHoliday } from "../../tests/helpers/dated-plan.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectValidMoney } from "../../tests/helpers/money.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  daysApart,
  firstPlannedDay,
  plannedDaysNear,
} from "../../tests/helpers/payment-detection.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type DetectedLoan,
  type DetectionCase,
  detectionCaseArb,
} from "../../tests/helpers/payment-detection-cases.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { rowPaymentDay } from "../../tests/helpers/rate-changes.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { addDays } from "../../tests/helpers/schedule-input.js";

const PROPERTY_TIMEOUT_MS = 60_000;

type Estimated = Extract<LoanPaymentDivision, { kind: "estimated" }>;

const loansOf = (c: DetectionCase): LoanConfig[] => c.loans.map(({ loan }) => loan);
const find = (c: DetectionCase) => findLoanPayments(loansOf(c), c.records);
const divide = ({ loan, balances, facts }: DetectedLoan, payments: readonly LoanPayment[]) =>
  divideLoanPayments(loan, balances, payments, facts);

/** Runs `check` on every loan of the generated cases, with all payments that were found. */
function forEveryLoan(
  check: (d: DetectedLoan, payments: readonly LoanPayment[], c: DetectionCase) => void,
): void {
  fc.assert(
    fc.property(detectionCaseArb, (c) => {
      const { payments } = find(c);
      for (const d of c.loans) check(d, payments, c);
    }),
  );
}

/** The estimates of a loan by the day of the balance that they start from. */
function estimatesByBalance(divisions: readonly LoanPaymentDivision[]): Map<IsoDate, Estimated[]> {
  const groups = new Map<IsoDate, Estimated[]>();
  for (const d of divisions)
    if (d.kind === "estimated") groups.set(d.from.day, [...(groups.get(d.from.day) ?? []), d]);
  return groups;
}

describe("LP12: the generated cases cover the kinds", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("among 1000 cases, at least 10 of each kind of result, 1 to 3 loans, 0 to 20 records and 0 to 4 balances", () => {
    const counts = new Map<string, number>();
    const seen = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1);
    const kinds = [
      ...["payment", "return", "unclear, complete", "unclear, in part", "estimated"],
      ...["no-balance", "no-rate", "after-return", "above-balance", "missing"],
      ...["1 loans", "2 loans", "3 loans", "0 balances", "4 balances"],
    ];
    const sizes = new Set<number>();
    for (const c of fc.sample(detectionCaseArb, 1000)) {
      const { payments, unclear } = find(c);
      sizes.add(c.records.length);
      seen(`${String(c.loans.length)} loans`);
      for (const p of payments) seen(p.kind);
      for (const u of unclear)
        seen(u.candidates[0]?.notFound.length === 0 ? "unclear, complete" : "unclear, in part");
      for (const d of c.loans) {
        seen(`${String(d.balances.length)} balances`);
        for (const x of divide(d, payments))
          if (x.kind !== "return") seen(x.kind === "estimated" ? x.kind : x.reason);
        if (missingLoanPayments(d.loan, d.balances, payments, c.days).length > 0) seen("missing");
      }
    }
    for (const kind of kinds) expect(counts.get(kind) ?? 0, kind).toBeGreaterThanOrEqual(10);
    expect(Math.min(...sizes)).toBe(0);
    expect(Math.max(...sizes)).toBe(20);
  });
});

describe("LP12: findLoanPayments", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("each record is at most once in payments and unclear together, and only when it is booked and not 0", () => {
    let found = 0;
    fc.assert(
      fc.property(detectionCaseArb, (c) => {
        const { payments, unclear } = find(c);
        const ids = [...payments, ...unclear].map((x) => x.recordId);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) {
          const source = c.records.find((r) => r.id === id);
          expect([source?.status, source?.amount === 0]).toEqual(["booked", false]);
        }
        found += ids.length;
      }),
    );
    expect(found).toBeGreaterThan(200);
  });

  it("the order of the loans and of the records changes nothing", () => {
    let moved = 0;
    const shuffled = detectionCaseArb.chain((c) =>
      fc.record({
        c: fc.constant(c),
        loans: fc.shuffledSubarray(loansOf(c), { minLength: c.loans.length }),
        records: fc.shuffledSubarray([...c.records], { minLength: c.records.length }),
      }),
    );
    fc.assert(
      fc.property(shuffled, ({ c, loans, records }) => {
        const result = find(c);
        expect(findLoanPayments(loans, records)).toStrictEqual(result);
        if (result.payments.length + result.unclear.length > 1) moved += 1;
      }),
    );
    expect(moved).toBeGreaterThan(50);
  });

  it("a payment belongs to a loan that names the record's account, with the record's day and its amount without the sign", () => {
    const counts = { payment: 0, return: 0, unclear: 0 };
    fc.assert(
      fc.property(detectionCaseArb, (c) => {
        const { payments, unclear } = find(c);
        for (const x of [...payments, ...unclear]) {
          const source = c.records.find((r) => r.id === x.recordId);
          if (source === undefined)
            throw new Error("the result names a record that was not passed");
          expect([x.accountId, x.day]).toEqual([source.accountId, source.bookingDate]);
          expect(x.kind).toBe(source.amount < 0 ? "payment" : "return");
          expect(x.amount).toBe(Math.abs(source.amount));
          expectValidMoney(x.amount);
          const loanIds = "loanId" in x ? [x.loanId] : x.candidates.map((k) => k.loanId);
          expect(loanIds.length).toBeGreaterThan(0);
          for (const id of loanIds)
            expect(loansOf(c).find((l) => l.id === id)?.detection.from_account).toBe(x.accountId);
          counts["loanId" in x ? x.kind : "unclear"] += 1;
        }
      }),
    );
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThan(20);
  });

  it("adding a matcher to a loan never adds a payment to that loan", () => {
    const counts = { kept: 0, lost: 0 };
    const added = fc.record({
      payee_account: fc.constantFrom("00000000001", "00000000002"),
      kid: fc.constantFrom("000111", "a7"),
      payee_name_contains: fc.constantFrom("lender", "a"),
    });
    fc.assert(
      fc.property(detectionCaseArb, fc.nat({ max: 2 }), added, (c, at, matchers) => {
        const loans = loansOf(c);
        const index = at % loans.length;
        const idsOf = (list: readonly LoanConfig[]) =>
          findLoanPayments(list, c.records)
            .payments.filter((p) => p.loanId === loans[index]?.id)
            .map((p) => p.recordId);
        const before = idsOf(loans);
        for (const [name, value] of Object.entries(matchers)) {
          const stricter = loans.map((loan, i) =>
            // The loan's own rules come last: a matcher that it has keeps its value.
            i === index ? { ...loan, detection: { [name]: value, ...loan.detection } } : loan,
          );
          const after = idsOf(stricter);
          for (const id of after) expect(before).toContain(id);
          counts.kept += after.length;
          counts.lost += before.length - after.length;
        }
      }),
    );
    expect(counts.kept).toBeGreaterThan(50);
    expect(counts.lost).toBeGreaterThan(50);
  });

  it("dueDay is a planned payment day, none is nearer to day, and of two the earlier one is taken", () => {
    let checked = 0;
    forEveryLoan(({ loan }, payments) => {
      for (const p of payments.filter((x) => x.loanId === loan.id)) {
        const planned = plannedDaysNear(loan, p.day);
        expect(planned).toContain(p.dueDay);
        for (const other of planned) {
          expect(daysApart(other, p.day)).toBeGreaterThanOrEqual(daysApart(p.dueDay, p.day));
          if (other < p.dueDay)
            expect(daysApart(other, p.day)).toBeGreaterThan(daysApart(p.dueDay, p.day));
        }
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(100);
  });

  it("a later day never has an earlier dueDay, and payments are in the order of their days", () => {
    let pairs = 0;
    forEveryLoan(({ loan }, payments) => {
      const own = payments.filter((p) => p.loanId === loan.id);
      own.forEach((p, i) => {
        const previous = own[i - 1];
        if (previous === undefined) return;
        expect(previous.day <= p.day).toBe(true);
        expect(previous.dueDay <= p.dueDay).toBe(true);
        pairs += 1;
      });
    });
    expect(pairs).toBeGreaterThan(50);
  });
});

describe("LP12: divideLoanPayments", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("one element per payment or return of the loan, in the same order; the parts are ≥ 0 and add up to the amount", () => {
    const counts = { estimated: 0, "not-divided": 0, return: 0 };
    forEveryLoan((d, payments) => {
      const divisions = divide(d, payments);
      expect(divisions.map((x) => x.payment)).toStrictEqual(
        payments.filter((p) => p.loanId === d.loan.id),
      );
      for (const x of divisions) {
        counts[x.kind] += 1;
        expect(x.kind === "return").toBe(x.payment.kind === "return");
        if (x.kind !== "estimated") continue;
        for (const part of [x.fee, x.interest, x.principal, x.balanceAfter]) {
          expectValidMoney(part);
          expect(part).toBeGreaterThanOrEqual(0);
        }
        expect(x.fee + x.interest + x.principal).toBe(x.payment.amount);
        expect(x.from).toStrictEqual(d.balances.findLast((b) => b.day < x.payment.day));
      }
    });
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThan(20);
  });

  it("the results of a group do not depend on any balance but its from", () => {
    let groups = 0;
    forEveryLoan((d, payments) => {
      const divisions = divide(d, payments);
      d.balances.forEach((from, i) => {
        const next = d.balances[i + 1]?.day;
        const inGroup = ({ payment: { day } }: LoanPaymentDivision) =>
          day > from.day && (next === undefined || day <= next);
        const alone = divide({ ...d, balances: [from] }, payments);
        const group = divisions.filter(inGroup);
        expect(alone.filter(inGroup)).toStrictEqual(group);
        if (group.length > 0 && d.balances.length > 1) groups += 1;
      });
    });
    expect(groups).toBeGreaterThan(30);
  });

  it("without a full holiday, balanceAfter starts at or below from and never rises within a group", () => {
    let steps = 0;
    forEveryLoan((d, payments) => {
      const loan: LoanConfig = {
        ...d.loan,
        payment_holidays: d.loan.payment_holidays.filter((h) => h.kind !== "full"),
      };
      for (const group of estimatesByBalance(divide({ ...d, loan }, payments)).values()) {
        let balance = group[0]?.from.balance ?? 0;
        for (const x of group) {
          expect(x.balanceAfter).toBeLessThanOrEqual(balance);
          expect(x.balanceAfter).toBe(balance - x.principal);
          balance = x.balanceAfter;
          steps += 1;
        }
      }
    });
    expect(steps).toBeGreaterThan(50);
  });
});

describe("LP12: it agrees with the forecast", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  /** The rows of the forecast with one payment on each row's payment day, or null without a forecast. */
  function paidAsPlanned({ loan, balance, asOf, facts }: DatedCase) {
    const schedule = loanScheduleFromConfig(loan, balance, asOf, facts);
    if (!schedule.ok || schedule.value.rateSteps.some((s) => s.carried !== null)) return null;
    const { input, rows } = schedule.value;
    return rows.flatMap((row, i) => {
      const day = rowPaymentDay(loan, input, asOf, i + 1);
      const amount = row.payment + row.extra + row.fee;
      if (amount === 0) return [];
      const payment: LoanPayment = {
        loanId: loan.id,
        accountId: loan.detection.from_account,
        recordId: `row-${String(row.index)}`,
        kind: "payment",
        day,
        dueDay: day,
        amount: amount as LoanPayment["amount"],
      };
      return [{ row, payment }];
    });
  }

  it("payments as planned are all estimated, with the interest, fee and balance of their rows, also in holidays", () => {
    const counts = { rows: 0, fee: 0, extra: 0, principal: 0, full: 0, fullWithExtra: 0, fact: 0 };
    fc.assert(
      fc.property(datedCaseArb, (c) => {
        const planned = paidAsPlanned(c);
        if (planned === null) return;
        const from = { loanId: c.loan.id, day: c.asOf, balance: c.balance };
        const payments = planned.map(({ payment }) => payment);
        const expected = planned.map(({ row, payment }) => ({
          kind: "estimated",
          payment,
          from,
          fee: row.fee,
          interest: row.interest,
          principal: row.principal + row.extra,
          balanceAfter: row.balanceAfter,
        }));
        expect(divideLoanPayments(c.loan, [from], payments, c.facts)).toStrictEqual(expected);
        for (const { row } of planned) {
          counts.rows += 1;
          if (row.fee > 0) counts.fee += 1;
          if (row.extra > 0) counts.extra += 1;
          if (row.holiday !== null) counts[row.holiday] += 1;
          if (row.holiday === "full" && row.extra > 0) counts.fullWithExtra += 1;
        }
        if (c.loan.rate.source === "fact" && planned.length > 1) counts.fact += 1;
      }),
      { numRuns: 1000 },
    );
    for (const [what, n] of Object.entries(counts)) expect(n, what).toBeGreaterThanOrEqual(10);
  });
});

describe("LP12: missingLoanPayments", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("planned payment days inside days that rise strictly, none in a full holiday and none the dueDay of a payment", () => {
    let missing = 0;
    let withPayments = 0;
    forEveryLoan(({ loan, balances }, payments, { days }) => {
      const result = missingLoanPayments(loan, balances, payments, days);
      const own = payments.filter((p) => p.loanId === loan.id && p.kind === "payment");
      const first = firstPlannedDay(loan) ?? "";
      const full = loan.payment_holidays.filter((h) => h.kind === "full");
      result.forEach((day, i) => {
        expect(day > (result[i - 1] ?? "")).toBe(true);
        expect(days.from <= day && day <= days.to).toBe(true);
        expect(day >= first).toBe(true);
        expect(plannedDaysNear(loan, day)).toContain(day);
        expect(own.map((p) => p.dueDay)).not.toContain(day);
        expect(insideHoliday({ ...loan, payment_holidays: full }, day)).toBe(false);
      });
      missing += result.length;
      if (result.length > 0 && own.length > 0) withPayments += 1;
    });
    expect(missing).toBeGreaterThan(200);
    expect(withPayments).toBeGreaterThan(20);
  });
});

describe("LP12: totalLoanPayments", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  const NAMES = [
    ...(["paid", "fee", "interest", "principal", "undivided", "returned", "unclear"] as const),
  ];

  it("paid = fee + interest + principal + undivided, and two ranges that follow each other add up to the whole", () => {
    const seen = new Map<keyof LoanPaymentTotals, number>();
    let bothSides = 0;
    fc.assert(
      fc.property(detectionCaseArb, fc.nat({ max: 1500 }), (c, cut) => {
        const { payments, unclear } = find(c);
        const { from, to } = c.days;
        const length = daysApart(from, to);
        for (const d of c.loans) {
          const divisions = divide(d, payments);
          const run = (first: IsoDate, last: IsoDate) =>
            totalLoanPayments(d.loan, divisions, unclear, { from: first, to: last });
          const whole = run(from, to);
          for (const name of NAMES) {
            expectValidMoney(whole[name]);
            if (whole[name] > 0) seen.set(name, (seen.get(name) ?? 0) + 1);
          }
          expect(whole.paid).toBe(whole.fee + whole.interest + whole.principal + whole.undivided);
          if (length === 0) continue;
          const end = addDays(from, cut % length);
          const [left, right] = [run(from, end), run(addDays(end, 1), to)];
          for (const name of NAMES) expect(left[name] + right[name], name).toBe(whole[name]);
          if (left.paid > 0 && right.paid > 0) bothSides += 1;
        }
      }),
    );
    for (const name of NAMES) expect(seen.get(name) ?? 0, name).toBeGreaterThan(5);
    expect(bothSides).toBeGreaterThan(5);
  });
});

describe("LP12: pure and deterministic", { timeout: PROPERTY_TIMEOUT_MS }, () => {
  it("a second call with the same frozen arguments gives the same result, for all four functions", () => {
    let results = 0;
    fc.assert(
      fc.property(detectionCaseArb, (c) => {
        const run = () => {
          const matches = find(c);
          const perLoan = c.loans.map((d) => {
            const divisions = divide(d, matches.payments);
            const missing = missingLoanPayments(d.loan, d.balances, matches.payments, c.days);
            const totals = totalLoanPayments(d.loan, divisions, matches.unclear, c.days);
            return { divisions, missing, totals };
          });
          return { matches, perLoan };
        };
        const before = structuredClone(c.records);
        const first = run();
        expect(run()).toStrictEqual(first);
        expect(c.records).toStrictEqual(before);
        results += first.matches.payments.length;
      }),
    );
    expect(results).toBeGreaterThan(100);
  });
});
