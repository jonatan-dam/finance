// Shared rules of src/planner-web. The id, label and card percent rules repeat the planner's plan
// validation rules 1 and 3 (src/planner/SPEC.md), which the planner does not export (plan D3, D4).

import { type Rate, rateSign, rateToPercentString } from "../core/index.js";

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_LABEL_LENGTH = 100;
/** A canonical percent string from 0 up to, but not including, 100. */
const BELOW_HUNDRED = /^\d{1,2}(?:\.\d+)?$/;
const HUNDRED = "100";

/** A refused form field: its name and the rule, never the typed text. */
export type FieldError = { readonly field: string; readonly rule: string };

/** Lower-case letters, digits and hyphens, at most 64 characters. */
export function isId(value: string): boolean {
  return ID.test(value);
}

/** 1 to 100 UTF-16 code units, counted in the text as given. */
export function isLabel(value: string): boolean {
  return value.length > 0 && value.length <= MAX_LABEL_LENGTH;
}

/** 0 to 100 %, both ends included. Core's percent string is canonical and exact, so its shape decides. */
export function isCardPercent(percent: Rate): boolean {
  const text = rateToPercentString(percent);
  return rateSign(percent) >= 0 && (text === HUNDRED || BELOW_HUNDRED.test(text));
}

/** An integer of at least 1, such as a number of months or a revision. */
export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export function fail<E>(error: E): { readonly ok: false; readonly error: E } {
  return { ok: false, error };
}
