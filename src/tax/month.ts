// Month and year withholding (SPEC.md § Withholding › Rules › Month withholding, Year withholding).

import { type Money, type MoneyResult, sum, ZERO } from "../core/index.js";
import { toMonth } from "./card.js";
import { halfDownToKrone, periodWithholdingWith } from "./period.js";
import { internalRules, type Rules } from "./rules.js";
import type {
  Month,
  MonthWithholding,
  WithholdingCard,
  WithholdingError,
  WithholdingRules,
} from "./types.js";

const MONTHS_IN_YEAR = 12;

type MonthInput = { readonly month: Month; readonly wages: Money; readonly holidayPay: Money };

function monthWith(
  rules: Rules,
  card: WithholdingCard,
  input: MonthInput,
): MoneyResult<MonthWithholding, WithholdingError> {
  const month = toMonth(input.month);
  // The config loader rejects this; a hand-built card like it is a programming error (plan decision).
  if (card.holidayPayMonth === card.halfTaxMonth)
    throw new RangeError("holidayPayMonth must differ from halfTaxMonth");
  const { wages, holidayPay } = input;
  if (wages < 0) return { ok: false, error: { kind: "negative-amount", field: "wages" } };
  if (holidayPay < 0) return { ok: false, error: { kind: "negative-amount", field: "holidayPay" } };
  if (holidayPay > 0 && month !== card.holidayPayMonth)
    return { ok: false, error: { kind: "holiday-pay-outside-month", month } };

  if (month === card.holidayPayMonth) {
    // "holiday-pay-exempt": the holiday pay is not withheld; "month-pay-exempt": the wages are the
    // exempt ordinary month's pay and the table applies to the holiday pay.
    const appliedTo = card.holidayPayRule === "holiday-pay-exempt" ? wages : holidayPay;
    const r = periodWithholdingWith(rules, card, "month", appliedTo, "holiday-pay-month");
    return r.ok ? { ok: true, value: { ...r.value, month } } : r;
  }

  if (month === card.halfTaxMonth) {
    if (card.method === "percent") {
      const r = periodWithholdingWith(
        rules,
        card,
        "month",
        halfDownToKrone(wages),
        "half-tax-month",
      );
      return r.ok ? { ok: true, value: { ...r.value, month } } : r;
    }
    const r = periodWithholdingWith(rules, card, "month", wages, "half-tax-month");
    if (!r.ok) return r;
    return { ok: true, value: { ...r.value, amount: halfDownToKrone(r.value.amount), month } };
  }

  const r = periodWithholdingWith(rules, card, "month", wages, "ordinary");
  return r.ok ? { ok: true, value: { ...r.value, month } } : r;
}

/** Withholding for one calendar month of monthly pay, applying the holiday-pay-month and half-tax-month rules. */
export function monthWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: MonthInput,
): MoneyResult<MonthWithholding, WithholdingError> {
  return monthWith(internalRules(rules), card, input);
}

/** Twelve months of withholding for the same monthly wages, with holiday pay in the card's holiday-pay month, and the total. */
export function yearWithholding(
  rules: WithholdingRules,
  card: WithholdingCard,
  input: { readonly monthlyWages: Money; readonly holidayPay: Money },
): MoneyResult<
  { readonly months: readonly MonthWithholding[]; readonly total: Money },
  WithholdingError
> {
  const r = internalRules(rules);
  const months: MonthWithholding[] = [];
  for (let n = 1; n <= MONTHS_IN_YEAR; n++) {
    const month = toMonth(n);
    const result = monthWith(r, card, {
      month,
      wages: input.monthlyWages,
      holidayPay: month === card.holidayPayMonth ? input.holidayPay : ZERO,
    });
    if (!result.ok) return result;
    months.push(result.value);
  }
  return {
    ok: true,
    value: { months: Object.freeze(months), total: sum(months.map((x) => x.amount)) },
  };
}
