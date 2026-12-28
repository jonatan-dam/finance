// One row of a file: rules 1 to 7 (SPEC.md § Rules for a row, T140). Nothing here knows what is stored.
import { type IsoDate, type Money, parseMoney } from "../core/index.js";
import { compareDays, isDay } from "./dates.js";
import { fieldsOf } from "./file-form.js";
import { isAmount, isStoredText, normaliseText } from "./rules.js";
import type { InvestmentRowRule, MovementType } from "./types.js";

/** Kroner with at most two decimals. Three digits after the point or comma can be read in two ways, so they do not fit. */
const AMOUNT_PATTERN = /^[0-9]{1,12}([.,][0-9]{1,2})?$/;

export type OpeningRow = {
  readonly name: string;
  readonly kind: "opening";
  readonly day: IsoDate;
  /** null: what was paid in is not known. */
  readonly amount: Money | null;
};
export type ValueRow = {
  readonly name: string;
  readonly kind: "value";
  readonly day: IsoDate;
  readonly amount: Money;
};
export type MovementRow = {
  readonly name: string;
  readonly kind: MovementType;
  readonly day: IsoDate;
  readonly amount: Money;
};

/** A row that meets rules 1 to 7. `name` is the name after the text rule. */
export type FileRow = OpeningRow | ValueRow | MovementRow;

function isRowKind(x: string): x is FileRow["kind"] {
  switch (x) {
    case "opening":
    case "value":
    case "purchase":
    case "sale":
    case "payout":
      return true;
    default:
      return false;
  }
}

/** The exact amount from `least` øre to the limit, or null when the text is none. */
function amountOf(text: string, least: number): Money | null {
  if (!AMOUNT_PATTERN.test(text)) return null;
  const parsed = parseMoney(text.replace(",", "."));
  return parsed.ok && isAmount(parsed.value, least) ? parsed.value : null;
}

/** The row, or the first of the rules 1 to 7 that it breaks. */
export function parseRow(text: string, today: IsoDate): FileRow | InvestmentRowRule {
  if (text.includes('"')) return "quote";
  const [fund, kind, day, amountText, ...more] = fieldsOf(text);
  if (
    fund === undefined ||
    kind === undefined ||
    day === undefined ||
    amountText === undefined ||
    more.length > 0
  )
    return "columns";
  const name = normaliseText(fund);
  if (!isStoredText(name)) return "fund";
  if (!isRowKind(kind)) return "kind";
  if (!isDay(day)) return "day";
  if (compareDays(day, today) > 0) return "day-in-future";
  if (kind === "opening" && amountText === "") return { name, kind, day, amount: null };
  const amount = amountOf(amountText, kind === "opening" || kind === "value" ? 0 : 1);
  return amount === null ? "amount" : { name, kind, day, amount };
}
