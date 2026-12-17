// Shared helpers for the tests of extra payments and payment holidays (src/loans/amortisation.planned*.test.ts,
// T037). The reference functions follow src/loans/SPEC.md § Extra payments and payment holidays › Plan
// rules row by row (exact bigint interest through referenceInterest, the T012 annuity payment through the
// approved amortisationSchedule). They are test oracles, not the implementation. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { RoundingMode } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { allocate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type {
  AfterExtra,
  AfterHoliday,
  Amortisation,
  HolidayKind,
  LoanTermsError,
  PlannedScheduleRow,
  SchedulePlan,
  ScheduleRow,
} from "../../src/loans/index.js";
import { m, referenceInterest } from "./loans.js";
import { type BpChange, bpOfRow, referenceAnnuityPayment, toChanges } from "./rate-changes.js";

// ---- Rows and plans ----

/** A planned row from the SPEC's `payment / principal / extra / balanceAfter` notation; interest is payment − principal. */
export function prow(
  index: number,
  payment: number,
  principal: number,
  extra: number,
  balanceAfter: number,
  opts: { fee?: number; capitalised?: number; holiday?: HolidayKind | null } = {},
): PlannedScheduleRow {
  return {
    index,
    payment: m(payment),
    interest: m(payment - principal),
    principal: m(principal),
    fee: m(opts.fee ?? 0),
    balanceAfter: m(balanceAfter),
    extra: m(extra),
    capitalised: m(opts.capitalised ?? 0),
    holiday: opts.holiday ?? null,
  };
}

/** A T012/T035 row with the three new fields at 0, 0 and null (B1). */
export function planned(r: ScheduleRow): PlannedScheduleRow {
  return { ...r, extra: m(0), capitalised: m(0), holiday: null };
}

/** A plan in test terms: rates in basis points, amounts as plain numbers. */
export type BpPlan = {
  readonly changes: readonly BpChange[];
  readonly extras: readonly { readonly row: number; readonly amount: number }[];
  readonly holidays: readonly {
    readonly fromRow: number;
    readonly toRow: number;
    readonly kind: HolidayKind;
  }[];
  readonly afterExtra: AfterExtra;
  readonly afterHoliday: AfterHoliday;
};

/** The empty plan as the SPEC states it (B15), so example plans do not depend on DEFAULT_SCHEDULE_PLAN. */
export const EMPTY_BP_PLAN: BpPlan = {
  changes: [],
  extras: [],
  holidays: [],
  afterExtra: "keep-term",
  afterHoliday: "extend",
};

/** The SchedulePlan of a BpPlan. */
export function toPlan(p: BpPlan): SchedulePlan {
  return {
    changes: toChanges(p.changes),
    extras: p.extras.map((e) => ({ row: e.row, amount: m(e.amount) })),
    holidays: p.holidays.map((h) => ({ fromRow: h.fromRow, toRow: h.toRow, kind: h.kind })),
    afterExtra: p.afterExtra,
    afterHoliday: p.afterHoliday,
  };
}

/** The four option pairs of B1 and B17. */
export const OPTION_PAIRS: readonly (readonly [AfterExtra, AfterHoliday])[] = [
  ["keep-term", "extend"],
  ["keep-term", "keep-end"],
  ["keep-payment", "extend"],
  ["keep-payment", "keep-end"],
];

/** The kind of the holiday that covers row i, or null for a regular row. */
export function holidayAt(plan: BpPlan, i: number): HolidayKind | null {
  for (const h of plan.holidays) if (h.fromRow <= i && i <= h.toRow) return h.kind;
  return null;
}

/** The amount of the extra planned for row i, or 0. */
export function extraAt(plan: BpPlan, i: number): number {
  for (const e of plan.extras) if (e.row === i) return e.amount;
  return 0;
}

// ---- Reference schedules (SPEC § Plan rules) ----

type RefResult =
  | { readonly ok: true; readonly value: PlannedScheduleRow[] }
  | { readonly ok: false; readonly error: LoanTermsError };

/** A reference result and the rows where rule 1 recomputed the repayment plan. */
export type PlannedReference = { readonly result: RefResult; readonly recomputedAt: number[] };

const TERM_TOO_LONG = { ok: false, error: { kind: "invalid-terms", field: "termMonths" } } as const;
const TOO_LOW = { ok: false, error: { kind: "payment-too-low" } } as const;

/** One row's interest, principal and capitalised amount before the extra (the Plan rules row table). */
function rowParts(
  kind: HolidayKind | null,
  accrued: number,
  regularPrincipal: () => number,
): { interest: number; principal: number; capitalised: number } {
  if (kind === "full") return { interest: 0, principal: 0, capitalised: accrued };
  if (kind === "principal") return { interest: accrued, principal: 0, capitalised: 0 };
  return { interest: accrued, principal: regularPrincipal(), capitalised: 0 };
}

/**
 * `plannedAmortisationSchedule` for valid input (termMonths ≤ maxRows): rules 1–6 of "Loan with a
 * term", row by row. Loops at most maxRows times.
 */
export function referencePlannedTerm(
  t: {
    readonly principal: number;
    readonly bp: number;
    readonly termMonths: number;
    readonly amortisation: Amortisation;
    readonly fee: number;
    readonly mode: RoundingMode;
    readonly maxRows: number;
  },
  plan: BpPlan,
): PlannedReference {
  const rows: PlannedScheduleRow[] = [];
  const recomputedAt: number[] = [];
  const annuity = t.amortisation === "annuity";
  let b = t.principal;
  let left = t.termMonths;
  let flag = false;
  let hasPlan = false;
  let payment = 0;
  let planBp = 0;
  let parts: number[] = [];
  let nextPart = 0;
  for (let i = 1; b > 0; i += 1) {
    const rate = bpOfRow(t.bp, plan.changes, i);
    const accrued = referenceInterest(b, rate, t.mode);
    const kind = holidayAt(plan, i);
    if (kind === null && (!hasPlan || flag || (annuity && rate !== planBp))) {
      // Rule 1: recompute.
      left = Math.max(left, 1);
      if (annuity) {
        payment = referenceAnnuityPayment(b, rate, left, t.mode);
        planBp = rate;
      } else {
        parts = allocate(m(b), left).map(Number);
        nextPart = 0;
      }
      hasPlan = true;
      flag = false;
      recomputedAt.push(i);
    }
    const { interest, principal, capitalised } = rowParts(kind, accrued, () => {
      // Rule 2.
      const part = annuity ? payment - accrued : (parts[nextPart++] ?? 0);
      const p = Math.min(part, b);
      if (p <= 0) throw new Error(`reference: regular row ${String(i)} repays nothing`);
      return p;
    });
    // Rule 3.
    if (kind === "full" || (kind !== null && plan.afterHoliday === "keep-end")) flag = true;
    const rest = b - principal + capitalised;
    const extra = Math.min(extraAt(plan, i), rest);
    const balanceAfter = rest - extra;
    // Rule 4.
    if (kind === null || plan.afterHoliday === "keep-end") left = Math.max(left - 1, 0);
    // Rule 5.
    if (extra > 0 && balanceAfter > 0) {
      if (plan.afterExtra === "keep-term") flag = true;
      else if (hasPlan)
        left = Math.min(
          left,
          annuity
            ? rowsAtPayment(balanceAfter, payment, planBp, t.mode, left)
            : partsNeeded(balanceAfter, parts.slice(nextPart), left),
        );
    }
    rows.push({
      index: i,
      payment: m(interest + principal),
      interest: m(interest),
      principal: m(principal),
      fee: m(t.fee),
      balanceAfter: m(balanceAfter),
      extra: m(extra),
      capitalised: m(capitalised),
      holiday: kind,
    });
    b = balanceAfter;
    // Rule 6.
    if (i === t.maxRows && b > 0) return { result: TERM_TOO_LONG, recomputedAt };
  }
  return { result: { ok: true, value: rows }, recomputedAt };
}

/** Rows the fixed-payment rule with `payment` at `bp` needs to clear `balance`, counted up to `cap`. */
function rowsAtPayment(
  balance: number,
  payment: number,
  bp: number,
  mode: RoundingMode,
  cap: number,
): number {
  let b = balance;
  for (let k = 1; k <= cap; k += 1) {
    const interest = referenceInterest(b, bp, mode);
    if (payment <= interest) throw new Error("reference: the kept payment no longer clears");
    b -= Math.min(payment - interest, b);
    if (b === 0) return k;
  }
  return cap;
}

/** The smallest k such that the first k of `unused` sum to at least `balance`, counted up to `cap`. */
function partsNeeded(balance: number, unused: readonly number[], cap: number): number {
  let sum = 0;
  for (let k = 1; k <= cap; k += 1) {
    sum += unused[k - 1] ?? 0;
    if (sum >= balance) return k;
  }
  return cap;
}

/**
 * `plannedScheduleFromPayment` for valid input: the payment never changes; payment-too-low when a
 * regular row's interest reaches the payment or the balance is not 0 after maxRows rows. Loops at most
 * maxRows times, so keep maxRows small.
 */
export function referencePlannedPayment(
  p: {
    readonly balance: number;
    readonly bp: number;
    readonly payment: number;
    readonly fee: number;
    readonly mode: RoundingMode;
    readonly maxRows: number;
  },
  plan: BpPlan,
): RefResult {
  const rows: PlannedScheduleRow[] = [];
  let b = p.balance;
  for (let i = 1; b > 0; i += 1) {
    if (i > p.maxRows) return TOO_LOW;
    const accrued = referenceInterest(b, bpOfRow(p.bp, plan.changes, i), p.mode);
    const kind = holidayAt(plan, i);
    if (kind === null && p.payment <= accrued) return TOO_LOW;
    const { interest, principal, capitalised } = rowParts(kind, accrued, () =>
      Math.min(p.payment - accrued, b),
    );
    const rest = b - principal + capitalised;
    const extra = Math.min(extraAt(plan, i), rest);
    const balanceAfter = rest - extra;
    rows.push({
      index: i,
      payment: m(interest + principal),
      interest: m(interest),
      principal: m(principal),
      fee: m(p.fee),
      balanceAfter: m(balanceAfter),
      extra: m(extra),
      capitalised: m(capitalised),
      holiday: kind,
    });
    b = balanceAfter;
  }
  return { ok: true, value: rows };
}
