// Shared rules and named constants of src/planner (plan D2).

import type { MoneyResult } from "../core/index.js";

/** Payments in a year: the length of the "first year" of a debt. */
export const MONTHS_PER_YEAR = 12;
/** Øre per krone: a definition of the unit, not a rate. */
export const ORE_PER_KRONE = 100;

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_LABEL_LENGTH = 100;

/** The id rule: lower-case letters, digits and hyphens, at most 64 characters (SPEC § Plan validation, rule 1). */
export function isId(value: string): boolean {
  return ID.test(value);
}

/** The label rule: 1 to 100 characters; a scenario's name follows it too (plan D7). */
export function isLabel(value: string): boolean {
  return value.length > 0 && value.length <= MAX_LABEL_LENGTH;
}

/** An integer of at least 1, such as a number of months. */
export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

export function ok<T>(value: T): { readonly ok: true; readonly value: T } {
  return { ok: true, value };
}

export function fail<E>(error: E): { readonly ok: false; readonly error: E } {
  return { ok: false, error };
}

/** `convert` applied to each item in order: every value, or the first error. */
export function mapAll<A, T, E>(
  items: readonly A[],
  convert: (item: A) => MoneyResult<T, E>,
): MoneyResult<readonly T[], E> {
  const values: T[] = [];
  for (const item of items) {
    const result = convert(item);
    if (!result.ok) return result;
    values.push(result.value);
  }
  return ok(values);
}
