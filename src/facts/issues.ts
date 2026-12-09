// Issue paths, messages and file reading (plan D2, D3). The same rules as src/config, duplicated
// because the modules may not import each other. Messages are fixed strings: zod's default text and
// V8's JSON error text are never used.

import { readFileSync } from "node:fs";
import type * as z from "zod";
import type { FactsIssue, FactsLoadError, FactsResult } from "./types.js";

/** Longest key name shown in a path; longer or unusual keys are replaced (security round 1). */
const MAX_KEY_LENGTH = 64;
const SAFE_KEY = /^[A-Za-z0-9_.-]+$/;
/** Placeholder for a key that may hold pasted data or control characters. */
export const UNSAFE_KEY = "<unprintable key>";

/** A key as it may appear in a path: shown as-is only if short and plain, else a placeholder. */
export function safeKey(key: string): string {
  return key.length <= MAX_KEY_LENGTH && SAFE_KEY.test(key) ? key : UNSAFE_KEY;
}

/** Render a path as `a.b[1].c`; "" for the root. Keys go through safeKey. */
export function renderPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${String(seg)}]`;
    else {
      const name = typeof seg === "string" ? safeKey(seg) : UNSAFE_KEY;
      out += out === "" ? name : `.${name}`;
    }
  }
  return out;
}

/** Fixed message per zod issue code, used when the schema itself names no rule. */
const MESSAGE_BY_CODE: Readonly<Record<string, string>> = {
  invalid_type: "wrong type or missing",
  invalid_value: "not one of the allowed values",
  invalid_format: "wrong format",
  invalid_union: "does not match any allowed form",
  invalid_key: "invalid key",
  invalid_element: "invalid element",
  too_small: "too small or too short",
  too_big: "too large or too long",
  not_multiple_of: "not an allowed multiple",
  custom: "invalid value",
};

/** zod parse-level error map: a fixed message for any issue whose schema names no rule. */
export function fixedMessage(issue: { readonly code?: string | undefined }): string {
  return MESSAGE_BY_CODE[issue.code ?? ""] ?? "invalid value";
}

/** Map zod issues to facts issues; each unknown key becomes its own issue with the key in `path`. */
export function fromZodIssues(issues: readonly z.core.$ZodIssue[], file: string): FactsIssue[] {
  const out: FactsIssue[] = [];
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        out.push({
          kind: "invalid-schema",
          file,
          path: renderPath([...issue.path, key]),
          message: "unknown key",
        });
      }
    } else {
      out.push({
        kind: "invalid-schema",
        file,
        path: renderPath(issue.path),
        message: issue.message,
      });
    }
  }
  return out;
}

export function fail<T>(issues: readonly FactsIssue[]): FactsResult<T> {
  return { ok: false, error: { issues } };
}

function errorCode(e: unknown): string | undefined {
  if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string")
    return e.code;
  return undefined;
}

/** Read and parse a JSON file (read-only). File errors become one issue each. */
export function readJson(path: string): FactsResult<unknown> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if (errorCode(e) === "ENOENT") {
      return fail([{ kind: "not-found", file: path, path: "", message: "file not found" }]);
    }
    return fail([{ kind: "unreadable", file: path, path: "", message: "file cannot be read" }]);
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return fail([{ kind: "invalid-json", file: path, path: "", message: "not valid JSON" }]);
  }
}

/** True if the error is a missing file or directory. */
export function isNotFound(e: unknown): boolean {
  return errorCode(e) === "ENOENT";
}

/** One line per issue: `<file>: <path>: <message>` (path omitted when ""). */
export function formatFactsIssues(error: FactsLoadError): string {
  return error.issues
    .map((i) => [i.file, i.path, i.message].filter((part) => part !== "").join(": "))
    .join("\n");
}

/** Freeze an object graph in place. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
