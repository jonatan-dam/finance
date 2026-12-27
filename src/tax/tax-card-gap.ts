// Tax-card gap (SPEC.md § Public API › Tax-card gap, T100).

import type { TaxConfig } from "../config/index.js";
import { isMoney, isNegative, type Money, multiply, subtract } from "../core/index.js";
import { allFacts, type FactsData, known, taxYear } from "../facts/index.js";
import { sortedUnique, statusSource, UNKNOWN_LABEL } from "./rules.js";
import type { TaxCardGap, TaxCardGapUnknown } from "./types.js";

/** Fact that interest is deducted from ordinary income only, so that only that rate counts. */
const SCOPE_FACT = "tax.interest_deduction.scope";

/** Throws RangeError unless the amount is null or a Money of at least 0. The message never holds the value. */
function checkInterest(
  field: "card_interest_ore" | "expected_interest_ore",
  value: Money | null,
): void {
  if (value !== null && (!isMoney(value) || isNegative(value)))
    throw new RangeError(`${field} must be null or a whole, non-negative amount in øre`);
}

/** The yearly tax on the difference between the expected interest and that of the tax card. Pure. `RangeError` for wrong input. */
export function taxCardGap(
  data: FactsData,
  tax: Pick<
    TaxConfig,
    "income_year" | "finnmark_zone" | "card_interest_ore" | "expected_interest_ore"
  >,
): TaxCardGap {
  const {
    income_year: year,
    card_interest_ore: cardInterest,
    expected_interest_ore: expectedInterest,
  } = tax;
  checkInterest("card_interest_ore", cardInterest);
  checkInterest("expected_interest_ore", expectedInterest);

  const unknown = (reason: TaxCardGapUnknown): TaxCardGap => ({ kind: "unknown", year, reason });

  // The order of these reasons is fixed by SPEC § When the gap is unknown.
  if (cardInterest === null) return unknown({ kind: "no-card-interest" });
  if (expectedInterest === null) return unknown({ kind: "no-expected-interest" });

  const ty = taxYear(data, year);
  if (!ty.ok) return unknown({ kind: "missing-year" });
  if (ty.value.status === "proposal") return unknown({ kind: "proposal-year" });

  const { ordinary_income: ordinaryIncome } = ty.value;
  const leaf = tax.finnmark_zone ? ordinaryIncome.rate_finnmark_nord_troms : ordinaryIncome.rate;
  const rateSource = `data/tax/${String(year)}.json#${leaf.path}`;
  const rate = known(leaf);
  if (!rate.ok) return unknown({ kind: "unknown-value", source: rateSource });

  // An absent fact counts as unknown, as in withholdingRules; getFact would throw.
  const scope = allFacts(data.facts).find((f) => f.id === SCOPE_FACT);
  if (scope === undefined || scope.label === UNKNOWN_LABEL)
    return unknown({ kind: "unknown-value", source: SCOPE_FACT });

  return {
    kind: "gap",
    year,
    cardInterest,
    expectedInterest,
    gap: multiply(subtract(expectedInterest, cardInterest), rate.value, "toward-zero"),
    sources: sortedUnique([statusSource(year), rateSource, SCOPE_FACT]),
  };
}
