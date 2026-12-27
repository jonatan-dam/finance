// The alert for the tax-card gap (SPEC.md § Tax-card gap; T104).
import type { Money } from "../core/index.js";
import { greaterThan, isMoney, isNegative, lessThan, negate } from "../core/index.js";
import type { TaxCardGap } from "../tax/index.js";
import type { Alert, AlertConditions } from "./types.js";
import { tooLittleWithheld, tooMuchWithheld } from "./wording.js";

/** The alert that is due, or none: a gap that equals either limit is no alert, and neither is an unknown gap. */
function dueAlerts(result: TaxCardGap, threshold: Money): Alert[] {
  if (result.kind === "unknown") return [];
  if (greaterThan(result.gap, threshold)) return [tooMuchWithheld(result)];
  if (lessThan(result.gap, negate(threshold))) return [tooLittleWithheld(result)];
  return [];
}

/** The alert for a gap in yearly tax that is larger than `threshold`, in either direction. Pure. `RangeError` for a wrong threshold. */
export function taxCardAlerts(gap: TaxCardGap, threshold: Money): AlertConditions {
  // Checked first, so that a wrong threshold is also refused when the gap is unknown.
  if (!isMoney(threshold) || isNegative(threshold))
    throw new RangeError("threshold must be a Money amount from 0");
  return { due: dueAlerts(gap, threshold), over: [] };
}
