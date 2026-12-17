// The synthetic examples H1–H15 of src/loans/SPEC.md § Synthetic examples (Extra payments and payment
// holidays, T037), as data for src/loans/amortisation.planned.test.ts. Rows use the SPEC's
// `payment / principal / extra / balanceAfter` notation through `prow` (interest = payment − principal).
// Default conventions and fee 0 unless stated. Rates are in basis points: 1200 is 12 %. Every value is
// invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { Amortisation, PlannedScheduleRow } from "../../src/loans/index.js";
import { type BpPlan, EMPTY_BP_PLAN, prow } from "./planned.js";

/** Terms of a loan with a term, in test units. */
export type BpTerms = {
  readonly principal: number;
  readonly bp: number;
  readonly termMonths: number;
  readonly amortisation: Amortisation;
  readonly fee: number;
};

/** The fixed-payment arguments, in test units. */
export type BpPayment = {
  readonly balance: number;
  readonly bp: number;
  readonly payment: number;
  readonly fee: number;
};

/** A plan: EMPTY_BP_PLAN with the stated fields (the SPEC writes plans as the fields that differ). */
export function plan(fields: Partial<BpPlan>): BpPlan {
  return { ...EMPTY_BP_PLAN, ...fields };
}

// ---- Terms used by several examples ----

/** Annuity 1 200, rate 0, 3 months (H2–H4, H13–H15). */
export const ANNUITY_1200: BpTerms = {
  principal: 1_200,
  bp: 0,
  termMonths: 3,
  amortisation: "annuity",
  fee: 0,
};
/** Annuity 100 000, 12 %, 2 months: X4's terms (H7, H8, H12, W2). */
export const ANNUITY_X4: BpTerms = {
  principal: 100_000,
  bp: 1200,
  termMonths: 2,
  amortisation: "annuity",
  fee: 0,
};
/** Serial 1 200 000, 12 %, 12 months, fee 0 (H5, H6). */
export const SERIAL_X1_NO_FEE: BpTerms = {
  principal: 1_200_000,
  bp: 1200,
  termMonths: 12,
  amortisation: "serial",
  fee: 0,
};
/** X6's arguments: scheduleFromPayment(100 000, 12 %, 30 000, 0) (H10, H11). */
export const PAYMENT_X6: BpPayment = { balance: 100_000, bp: 1200, payment: 30_000, fee: 0 };

// ---- Expected rows ----

/** H2: extras [{1, 400}], keep-term: new payment 200 from row 2. */
export const H2_ROWS: PlannedScheduleRow[] = [
  prow(1, 400, 400, 400, 400),
  prow(2, 200, 200, 0, 200),
  prow(3, 200, 200, 0, 0),
];

/** H3: as H2 with keep-payment: ends at row 2. */
export const H3_ROWS: PlannedScheduleRow[] = [prow(1, 400, 400, 400, 400), prow(2, 400, 400, 0, 0)];

/** H4: extras [{2, 5 000}]: the extra is capped at 400 and ends the schedule at row 2. */
export const H4_ROWS: PlannedScheduleRow[] = [prow(1, 400, 400, 0, 800), prow(2, 400, 400, 400, 0)];

/** H4, second part: extras [{4, 100}] on a loan that ends at row 3: 400, 400, 400, no extra. */
export const H4_UNREACHED_ROWS: PlannedScheduleRow[] = [
  prow(1, 400, 400, 0, 800),
  prow(2, 400, 400, 0, 400),
  prow(3, 400, 400, 0, 0),
];

/** H5 and H6 rows 1–6: X1 without fee (principal 100 000, interest 12 000 … 7 000); extra 300 000 on row 6. */
const H5_FIRST_SIX: PlannedScheduleRow[] = [
  prow(1, 112_000, 100_000, 0, 1_100_000),
  prow(2, 111_000, 100_000, 0, 1_000_000),
  prow(3, 110_000, 100_000, 0, 900_000),
  prow(4, 109_000, 100_000, 0, 800_000),
  prow(5, 108_000, 100_000, 0, 700_000),
  prow(6, 107_000, 100_000, 300_000, 300_000),
];

/** H5: extras [{6, 300 000}], keep-term: parts 50 000 over rows 7–12. Total interest 67 500. */
export const H5_ROWS: PlannedScheduleRow[] = [
  ...H5_FIRST_SIX,
  prow(7, 53_000, 50_000, 0, 250_000),
  prow(8, 52_500, 50_000, 0, 200_000),
  prow(9, 52_000, 50_000, 0, 150_000),
  prow(10, 51_500, 50_000, 0, 100_000),
  prow(11, 51_000, 50_000, 0, 50_000),
  prow(12, 50_500, 50_000, 0, 0),
];

/** H6: as H5 with keep-payment: parts of 100 000 kept, ends at row 9. Total interest 63 000. */
export const H6_ROWS: PlannedScheduleRow[] = [
  ...H5_FIRST_SIX,
  prow(7, 103_000, 100_000, 0, 200_000),
  prow(8, 102_000, 100_000, 0, 100_000),
  prow(9, 101_000, 100_000, 0, 0),
];

/** H7: holidays [{1, 1, principal}], extend: then X4's rows with index 2–3. */
export const H7_ROWS: PlannedScheduleRow[] = [
  prow(1, 1_000, 0, 0, 100_000, { holiday: "principal" }),
  prow(2, 50_751, 49_751, 0, 50_249),
  prow(3, 50_751, 50_249, 0, 0),
];

/** H8: as H7 with keep-end: row 2 pays everything (as X4b). */
export const H8_ROWS: PlannedScheduleRow[] = [
  prow(1, 1_000, 0, 0, 100_000, { holiday: "principal" }),
  prow(2, 101_000, 100_000, 0, 0),
];

/** H9: serial 1 200 000, 12 %, 12 months, fee 5 000, holidays [{1, 2, full}], extend. */
export const H9_TERMS: BpTerms = { ...SERIAL_X1_NO_FEE, fee: 5_000 };

/** H9 rows 3–14 interest: 1 % of 102 010 × 12, × 11, …, × 1, rounded half away from zero. */
const H9_INTEREST = [
  12_241, 11_221, 10_201, 9_181, 8_161, 7_141, 6_121, 5_101, 4_080, 3_060, 2_040, 1_020,
];

/** H9: two full holiday rows (capitalised 12 000 and 12 120), then 12 rows of principal 102 010. */
export const H9_ROWS: PlannedScheduleRow[] = [
  prow(1, 0, 0, 0, 1_212_000, { fee: 5_000, capitalised: 12_000, holiday: "full" }),
  prow(2, 0, 0, 0, 1_224_120, { fee: 5_000, capitalised: 12_120, holiday: "full" }),
  ...H9_INTEREST.map((interest, k) =>
    prow(k + 3, interest + 102_010, 102_010, 0, 1_224_120 - (k + 1) * 102_010, { fee: 5_000 }),
  ),
];

/** H10: X6 with holidays [{2, 2, full}]: 5 rows. */
export const H10_ROWS: PlannedScheduleRow[] = [
  prow(1, 30_000, 29_000, 0, 71_000),
  prow(2, 0, 0, 0, 71_710, { capitalised: 710, holiday: "full" }),
  prow(3, 30_000, 29_283, 0, 42_427),
  prow(4, 30_000, 29_576, 0, 12_851),
  prow(5, 12_980, 12_851, 0, 0),
];

/** H11: X6 with extras [{1, 20 000}], under either afterExtra: 3 rows. */
export const H11_ROWS: PlannedScheduleRow[] = [
  prow(1, 30_000, 29_000, 20_000, 51_000),
  prow(2, 30_000, 29_490, 0, 21_510),
  prow(3, 21_725, 21_510, 0, 0),
];

/** H12: X4's terms, changes [{2, 0}], holidays [{1, 1, principal}]: payment 50 000 at 0 % from row 2. */
export const H12_ROWS: PlannedScheduleRow[] = [
  prow(1, 1_000, 0, 0, 100_000, { holiday: "principal" }),
  prow(2, 50_000, 50_000, 0, 50_000),
  prow(3, 50_000, 50_000, 0, 0),
];

/** H13: holidays [{2, 3, principal}], keep-end: row 4 pays the whole balance. */
export const H13_KEEP_END_ROWS: PlannedScheduleRow[] = [
  prow(1, 400, 400, 0, 800),
  prow(2, 0, 0, 0, 800, { holiday: "principal" }),
  prow(3, 0, 0, 0, 800, { holiday: "principal" }),
  prow(4, 800, 800, 0, 0),
];

/** H13 under extend: 400, holiday, holiday, 400, 400. */
export const H13_EXTEND_ROWS: PlannedScheduleRow[] = [
  prow(1, 400, 400, 0, 800),
  prow(2, 0, 0, 0, 800, { holiday: "principal" }),
  prow(3, 0, 0, 0, 800, { holiday: "principal" }),
  prow(4, 400, 400, 0, 400),
  prow(5, 400, 400, 0, 0),
];

/** H14 with maxRows 4: holidays [{1, 1, principal}], then 400 three times. */
export const H14_ROWS: PlannedScheduleRow[] = [
  prow(1, 0, 0, 0, 1_200, { holiday: "principal" }),
  prow(2, 400, 400, 0, 800),
  prow(3, 400, 400, 0, 400),
  prow(4, 400, 400, 0, 0),
];

/** H15: holidays [{1, 1, full}], extras [{1, 600}]: payment 200 from row 2 (600 over 3 rows). */
export const H15_ROWS: PlannedScheduleRow[] = [
  prow(1, 0, 0, 600, 600, { holiday: "full" }),
  prow(2, 200, 200, 0, 400),
  prow(3, 200, 200, 0, 200),
  prow(4, 200, 200, 0, 0),
];

/** SPEC § Invariants counter-example: annuity 6 øre, 0 %, 4 months; with an extra of 1 on row 1 (keep-term). */
export const SIX_ORE: BpTerms = {
  principal: 6,
  bp: 0,
  termMonths: 4,
  amortisation: "annuity",
  fee: 0,
};
export const SIX_ORE_ROWS: PlannedScheduleRow[] = [
  prow(1, 2, 2, 0, 4),
  prow(2, 2, 2, 0, 2),
  prow(3, 2, 2, 0, 0),
];
export const SIX_ORE_EXTRA_ROWS: PlannedScheduleRow[] = [
  prow(1, 2, 2, 1, 3),
  prow(2, 1, 1, 0, 2),
  prow(3, 1, 1, 0, 1),
  prow(4, 1, 1, 0, 0),
];
