// The rules that a new and a stored document share (SPEC.md § Text rule, § Entry rules 1 to 6 and § Limits, T138).
// They exist once, so that a document that is made is never refused when it is read.
import { isMoney, ore } from "../core/index.js";
import { isDay } from "./dates.js";
import type { InvestmentDocument, InvestmentInputError } from "./types.js";

/** Largest amount of one entry (SPEC.md § Limits). A technical limit, no fact. */
export const MAX_AMOUNT_ORE = ore(100_000_000_000);

/** An object whose values are not checked yet. */
type Unchecked = Readonly<Record<string, unknown>>;

type InvalidField = Extract<InvestmentInputError, { readonly kind: "invalid-input" }>["field"];

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_TEXT_LENGTH = 100;

/** First and last code unit of each range that a text may not hold (SPEC.md § Text rule). */
const FORBIDDEN_RANGES = [
  ["\u0000", "\u001F"],
  ["\u007F", "\u009F"],
  ["\u200B", "\u200B"],
  ["\u200E", "\u200F"],
  ["\u2028", "\u202E"],
  ["\u2066", "\u2069"],
  ["\uFEFF", "\uFEFF"],
] as const;

/** Not null and not an array. */
export function isObject(x: unknown): x is Unchecked {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** A text in Unicode form NFC without white space at both ends; anything else as it is. */
export function normaliseText<T>(x: T): T | string {
  return typeof x === "string" ? x.normalize("NFC").trim() : x;
}

function isForbidden(character: string): boolean {
  return FORBIDDEN_RANGES.some(([first, last]) => character >= first && character <= last);
}

/** The text rule for a text as it is stored. Its Unicode form is not checked. */
export function isStoredText(x: unknown): boolean {
  return (
    typeof x === "string" &&
    x === x.trim() &&
    x.length >= 1 &&
    x.length <= MAX_TEXT_LENGTH &&
    x.isWellFormed() &&
    !Array.from(x).some(isForbidden)
  );
}

export function isId(x: unknown): boolean {
  return typeof x === "string" && ID_PATTERN.test(x);
}

/** A Money from `least` to the limit. */
export function isAmount(x: unknown, least: number): boolean {
  return isMoney(x) && x >= least && x <= MAX_AMOUNT_ORE;
}

function invalidFund(fund: Unchecked): InvalidField | null {
  if (!isStoredText(fund.name)) return "name";
  return fund.group === null || isStoredText(fund.group) ? null : "group";
}

function invalidOpening(opening: Unchecked): InvalidField | null {
  if (opening.paidIn !== null && !isAmount(opening.paidIn, 0)) return "amount";
  return isDay(opening.day) ? null : "day";
}

function invalidMovement(movement: Unchecked): InvalidField | null {
  const { type, amount, day } = movement;
  if (type !== "purchase" && type !== "sale" && type !== "payout") return "type";
  if (!isAmount(amount, 1)) return "amount";
  return isDay(day) ? null : "day";
}

function invalidValue(document: Unchecked): InvalidField | null {
  if (document.value !== null && !isAmount(document.value, 0)) return "amount";
  return isDay(document.day) ? null : "day";
}

/**
 * Entry rules 1 to 6 in the order of the table: the field of the first failure, or null. The type says which keys
 * are there; their values are checked here, so the helpers take them as unknown.
 */
export function invalidField(document: InvestmentDocument): InvalidField | null {
  switch (document.kind) {
    case "fund":
      if (!isId(document.fundId)) return "id";
      return document.fund === null ? null : invalidFund(document.fund);
    case "opening":
      if (!isId(document.fundId)) return "id";
      return document.opening === null ? null : invalidOpening(document.opening);
    case "movement":
      if (!isId(document.movementId)) return "id";
      if (document.movement === null) return null;
      return isId(document.movement.fundId) ? invalidMovement(document.movement) : "id";
    case "value":
      return isId(document.fundId) ? invalidValue(document) : "id";
  }
}
