// Issue paths and messages (plan D2, D3). Messages are fixed strings: zod's default text and V8's
// JSON error text are never used, because both can quote input values.

import type * as z from "zod";
import type { ConfigIssue } from "./types.js";

/** Render a path as `a.b[1].c`; "" for the root. */
export function renderPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${String(seg)}]`;
    else out += out === "" ? String(seg) : `.${String(seg)}`;
  }
  return out;
}

/** Join a parent path and a child key in the same form as renderPath. */
export function childPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${String(key)}]`;
  return parent === "" ? key : `${parent}.${key}`;
}

/** Fixed message per zod issue code, used when the schema itself names no rule. */
const MESSAGE_BY_CODE: Readonly<Record<string, string>> = {
  invalid_type: "wrong type or missing",
  invalid_value: "not one of the allowed values",
  invalid_format: "wrong format",
  invalid_union: "does not match any allowed form",
  invalid_key: "key does not match the id pattern",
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

/** Map zod issues to config issues; each unknown key becomes its own issue with the key in `path`. */
export function fromZodIssues(issues: readonly z.core.$ZodIssue[], file: string): ConfigIssue[] {
  const out: ConfigIssue[] = [];
  for (const issue of issues) {
    const path = renderPath(issue.path);
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        out.push({
          kind: "invalid-schema",
          file,
          path: childPath(path, key),
          message: "unknown key",
        });
      }
    } else {
      out.push({ kind: "invalid-schema", file, path, message: issue.message });
    }
  }
  return out;
}

/** Remove repeated (kind, path, message) triples, keeping the first. */
export function dedupeIssues(issues: readonly ConfigIssue[]): ConfigIssue[] {
  const seen = new Set<string>();
  const out: ConfigIssue[] = [];
  for (const issue of issues) {
    const key = JSON.stringify([issue.kind, issue.path, issue.message]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(issue);
  }
  return out;
}
