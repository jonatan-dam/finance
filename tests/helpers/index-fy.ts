// Synthetic fixtures of src/loans/SPEC.md § Synthetic examples (Rate changes within a schedule, T035):
// index FY (index FX plus fixtures/loans/facts-fy-added.json), loans G and A, and short builders for the
// expected ResolvedRates and rate steps. Every value is invented.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactIndex, Label } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { parseFacts } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loans
import type { CarriedRate, RateStep, ResolvedRate } from "../../src/loans/index.js";
import { valueOf } from "./facts.js";
import { type JsonObject, readJson } from "./json.js";
import { pct } from "./loans.js";
import { fxDoc, LOAN_F } from "./schedule-from-config.js";

/** The facts that index FY adds to index FX. */
export const FY_ADDED_FILE = "fixtures/loans/facts-fy-added.json";

/** Index FY: index FX plus the facts of FY_ADDED_FILE, loaded through parseFacts. */
export function fyIndex(): FactIndex {
  const added = (readJson(FY_ADDED_FILE) as JsonObject).facts as JsonObject[];
  const doc = fxDoc();
  return valueOf(
    parseFacts({ ...doc, facts: [...(doc.facts as JsonObject[]), ...added] }, FY_ADDED_FILE),
  );
}

/** Loan G: Loan F with start_date 2030-07-01. */
export const LOAN_G = { ...LOAN_F, id: "loan-g", start_date: "2030-07-01" } as const;

/** Loan A: annuity, principal 1 200 000, 12 months from 2030-01-01, payment day 20, no fixed payment, no fee. */
export const LOAN_A = { ...LOAN_F, id: "loan-a", amortisation: "annuity" } as const;

/** The ResolvedRate of a fact, from its stored percent string and label. */
export function factRateOf(factId: string, value: string, label: Label): ResolvedRate {
  return { source: "fact", annualRate: pct(value), factId, label };
}

/** The ResolvedRates the examples name: p1, p2 (index FX) and sp1, sp3, same.p1, same.p2, neg.p1 (FY). */
export const RATES = {
  p1: factRateOf("example.loan_rate.p1", "4.0", "V"),
  p2: factRateOf("example.loan_rate.p2", "5.0", "L"),
  sp1: factRateOf("example.step_rate.p1", "4.0", "V"),
  sp3: factRateOf("example.step_rate.p3", "6.0", "V"),
  sameP1: factRateOf("example.same_rate.p1", "4.0", "V"),
  sameP2: factRateOf("example.same_rate.p2", "4.0", "V"),
  negP1: factRateOf("example.neg_later.p1", "4.0", "V"),
} as const;

/** A rate step `{ fromRow, rate, carried }`; carried defaults to null (written `-` in the SPEC). */
export function step(
  fromRow: number,
  rate: ResolvedRate,
  carried: CarriedRate | null = null,
): RateStep {
  return { fromRow, rate, carried };
}
