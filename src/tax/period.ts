// Period withholding (SPEC.md § Withholding › Rules › Period withholding, steps 1–6).

import { type Money, multiply, ore, roundTo, toOre } from "../core/index.js";
import { internalRules, type Rules } from "./rules.js";
import { lowerBound } from "./tables.js";
import type {
  MonthRule,
  PayPeriod,
  Withholding,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
} from "./types.js";
import type { MoneyResult } from "../core/index.js";

/** Øre per krone: "round down to whole krone" is a multiple of this (fact tax.withholding.rounding). */
export const KRONE = 100;

/** Rounds down to whole krone (fact tax.withholding.rounding). */
export function floorKrone(m: Money): Money {
  return roundTo(m, KRONE, "floor");
}

/** Half of `m`, rounded down to whole krone: exact, since the floor to 2 krone is even in krone. */
export function halfDownToKrone(m: Money): Money {
  return ore(toOre(roundTo(m, 2 * KRONE, "floor")) / 2);
}

/** Period withholding on already-unwrapped rules, with the month rule to record in the basis. */
export function periodWithholdingWith(
  rules: Rules,
  card: WithholdingCard,
  period: PayPeriod,
  gross: Money,
  monthRule: MonthRule | null,
): MoneyResult<Withholding, WithholdingError> {
  if (gross < 0) return { ok: false, error: { kind: "negative-amount", field: "gross" } };

  if (card.method === "percent") {
    const amount = floorKrone(multiply(floorKrone(gross), card.percent, "floor"));
    return {
      ok: true,
      value: {
        amount,
        basis: {
          year: rules.year,
          method: "percent",
          tableNumber: null,
          period,
          monthRule,
          appliedTo: gross,
          lineBasis: null,
          capped: false,
          sources: rules.sources("percent", monthRule),
        },
      },
    };
  }

  const tableNumber = card.tableNumber;
  if (rules.tables === null) return { ok: false, error: { kind: "no-tables" } };
  const periods = rules.tables.table(tableNumber);
  if (periods === undefined) return { ok: false, error: { kind: "unknown-table", tableNumber } };
  const series = periods.get(period);
  if (series === undefined || series.bases.length === 0)
    return { ok: false, error: { kind: "no-period-in-table", tableNumber, period } };

  const i = lowerBound(series.bases, gross);
  if (i === series.bases.length) {
    const highestBasis = ore(series.bases[series.bases.length - 1] ?? 0);
    return { ok: false, error: { kind: "above-table", tableNumber, period, highestBasis } };
  }
  const lineAmount = series.amounts[i] ?? 0;
  const capped = lineAmount > gross;
  return {
    ok: true,
    value: {
      amount: capped ? floorKrone(gross) : ore(lineAmount),
      basis: {
        year: rules.year,
        method: "table",
        tableNumber,
        period,
        monthRule,
        appliedTo: gross,
        lineBasis: ore(series.bases[i] ?? 0),
        capped,
        sources: rules.sources("table", monthRule),
      },
    },
  };
}

/** Withholding on `gross` for one pay period, without any month rule (table lookup, or gross × percent). */
export function periodWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  period: PayPeriod,
  gross: Money,
): MoneyResult<Withholding, WithholdingError> {
  return periodWithholdingWith(internalRules(rules), card, period, gross, null);
}
