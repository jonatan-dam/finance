// Small total readers over parsed JSON (`unknown`), shared by the parsers and the adapter. They never
// throw and never put any part of the input into an error.

export type JsonObject = Readonly<Record<string, unknown>>;

/** JSON.parse that returns a value instead of throwing; the caught error is dropped unread. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/** A plain JSON object (not null, not an array). */
export function isObject(x: unknown): x is JsonObject {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** `obj[key]` when `obj` is an object and has it as an own property; else undefined. */
export function get(obj: unknown, key: string): unknown {
  return isObject(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined;
}

/** The string, or undefined for any other type. */
export function str(x: unknown): string | undefined {
  return typeof x === "string" ? x : undefined;
}

/** The trimmed string, or null when it is not a string or is blank. */
export function trimmedOrNull(x: unknown): string | null {
  if (typeof x !== "string") return null;
  const t = x.trim();
  return t === "" ? null : t;
}
