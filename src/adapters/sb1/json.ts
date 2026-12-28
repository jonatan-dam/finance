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

/** A plain JSON object (not null, not an array). */
export function isObject(x: unknown): x is Readonly<Record<string, unknown>> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** `obj[key]` when `obj` is an object and has it as an own property; else undefined. */
export function get(obj: unknown, key: string): unknown {
  return isObject(obj) && Object.hasOwn(obj, key) ? obj[key] : undefined;
}
