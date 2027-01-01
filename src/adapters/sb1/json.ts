// Small total readers over parsed JSON (`unknown`). They never throw and never put any part of the input
// into an error.

/** JSON.parse that returns a value instead of throwing; the caught error is dropped unread. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** A number of a JSON text, kept as the text it was written with. */
export class JsonNumber {
  readonly source: string;

  constructor(source: string) {
    this.source = source;
  }
}

/**
 * As `parseJson`, with every number as a `JsonNumber`, so that an amount never goes through floating point.
 * `isObject` is false for a `JsonNumber`. A text nested some thousand levels deep gives `ok: false`.
 */
export function parseJsonNumbers(text: string): { ok: true; value: unknown } | { ok: false } {
  // The types of TypeScript do not have the third parameter yet; it holds the text of the value.
  const keepNumber = (
    _key: string,
    value: unknown,
    context?: { readonly source?: string },
  ): unknown =>
    typeof value === "number" && context?.source !== undefined
      ? new JsonNumber(context.source)
      : value;
  try {
    return { ok: true, value: JSON.parse(text, keepNumber) as unknown };
  } catch {
    return { ok: false };
  }
}

/** A plain JSON object (not null, not an array, and not a number kept as a `JsonNumber`). */
export function isObject(x: unknown): x is Readonly<Record<string, unknown>> {
  return typeof x === "object" && x !== null && !Array.isArray(x) && !(x instanceof JsonNumber);
}

/** `obj[key]` when `obj` is an object and has it as an own property; else undefined. */
export function get(obj: unknown, key: string): unknown {
  return isObject(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** The trimmed text; null when `x` is not a text, or is empty after trimming. */
export function trimmedOrNull(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const trimmed = x.trim();
  return trimmed === "" ? null : trimmed;
}
