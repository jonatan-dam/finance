// The checks of a stored document's form that both routes use (SPEC.md § Stored document, "Check on read"; § Stored
// document of an SB1 bank). They only answer yes or no, because a document holds secrets.

export type Check = (value: unknown) => boolean;

/** True when `value` is an object with exactly the keys of `checks`, each with a valid value. */
export function hasShape<T extends object>(
  value: unknown,
  checks: { readonly [K in keyof T]-?: Check },
): value is T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const entries = Object.entries<Check>(checks);
  if (Object.keys(value).length !== entries.length) return false;
  const values = value as Readonly<Record<string, unknown>>;
  return entries.every(([key, check]) => Object.hasOwn(value, key) && check(values[key]));
}

export const isListOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every((entry) => check(entry));

export const isFilledText: Check = (value) => typeof value === "string" && value !== "";
export const isTextOrNull: Check = (value) => value === null || typeof value === "string";
export const isConsentId: Check = (value) =>
  typeof value === "string" && /^[0-9a-f]{32}$/.test(value);

/** An instant is a text that equals `toISOString()` of the date it names. */
export const isInstant: Check = (value) => {
  if (typeof value !== "string") return false;
  const date = new Date(value);
  // toISOString() throws for an invalid date.
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
};

export const isUnique = (texts: readonly string[]): boolean => new Set(texts).size === texts.length;
