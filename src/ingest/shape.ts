// Checks of stored documents that several files of src/ingest share (SPEC.md § Stored records, § Import of a
// stored response). Internal; not exported from index.ts. A check only answers yes or no: it never repairs.
import { isValidDate } from "./dates.js";

type Check = (value: unknown) => boolean;

/** One check for each key; the type makes a key of `T` that is missing in the table a type error. */
export type Checks<T> = { readonly [K in keyof T]-?: Check };

export const isString = (value: unknown): value is string => typeof value === "string";
export const isStringOrNull = (value: unknown): boolean => value === null || isString(value);
export const isDate = (value: unknown): value is string => isString(value) && isValidDate(value);

export function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when `value` is an object with exactly the keys of `checks`, each with a valid value. */
export function hasShape<T extends object>(value: unknown, checks: Checks<T>): value is T {
  if (!isObject(value)) return false;
  const entries = Object.entries<Check>(checks);
  if (Object.keys(value).length !== entries.length) return false;
  const values = value as Readonly<Record<string, unknown>>;
  return entries.every(([key, check]) => Object.hasOwn(value, key) && check(values[key]));
}
