// Fact schema (SPEC.md § Fact schema › Fact validation rules). Each fact is validated on its own, so
// one broken fact never hides the problems of another; a cross-fact pass then checks duplicate ids
// and dated series over the facts that parsed (plan step 3, D1).

import * as z from "zod";
import { fixedMessage, fromZodIssues, renderPath } from "./issues.js";
import { isIsoDate, UNIT_PARSERS } from "./units.js";
import type { Fact, FactsIssue, FactUnit } from "./types.js";

/** Fact-id pattern (SPEC). */
export const FACT_ID_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9][a-z0-9_-]*)*$/;

/** The value of a fact nobody has recorded (SPEC, unknown triple). */
export const UNKNOWN = "unknown";

export const isoDate = z
  .string({ error: "must be a date string" })
  .refine(isIsoDate, { error: "must be a valid date YYYY-MM-DD" });

export const labelSchema = z.enum(["V", "L", "U", "?"], { error: "label must be V, L, U or ?" });

export const sourceSchema = z.strictObject({
  title: z.string({ error: "title must be a string" }),
  url: z.string({ error: "url must be a string" }),
  publisher: z.string({ error: "publisher must be a string" }),
  published: isoDate.nullable(),
});

const unitSchema = z.enum(Object.keys(UNIT_PARSERS) as [FactUnit, ...FactUnit[]], {
  error: "unit is not a known unit",
});

const factSchema = z.strictObject({
  id: z
    .string({ error: "id must be a string" })
    .regex(FACT_ID_PATTERN, { error: "id must match the fact-id pattern" }),
  value: z.string({ error: "value must be a string" }),
  unit: unitSchema,
  applies_from: isoDate.nullable(),
  applies_to: isoDate.nullable(),
  status: z.enum(["current", "unknown"], { error: "status must be current or unknown" }),
  label: labelSchema,
  source: sourceSchema.nullable(),
  checked_on: isoDate.nullable(),
  next_check: isoDate.nullable(),
  trigger: z.string({ error: "trigger must be a string or null" }).nullable(),
  notes: z.string({ error: "notes must be a string" }),
});

type Obj = Readonly<Record<string, unknown>>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const isUnit = (u: unknown): u is FactUnit =>
  typeof u === "string" && Object.hasOwn(UNIT_PARSERS, u);
const LABELS: readonly unknown[] = ["V", "L", "U", "?"];
const STATUSES: readonly unknown[] = ["current", "unknown"];

/**
 * Cross-field rules of one fact, over the raw input. They run apart from zod, so a fact with a bad
 * field or an unknown key still reports these problems too (F3; review round 1). A rule runs only
 * when the fields it reads have the right type; type errors are zod's to report.
 */
function checkFactRules(item: unknown): { path: string; message: string }[] {
  const out: { path: string; message: string }[] = [];
  if (!isObj(item)) return out;
  const add = (path: string, message: string) => {
    out.push({ path, message });
  };
  const { value, unit, label, status, applies_from, applies_to } = item;
  const labelOk = LABELS.includes(label);
  const statusOk = STATUSES.includes(status);
  const unknownLabel = label === "?";
  const unknownStatus = status === "unknown";
  const unknownValue = value === UNKNOWN;
  if (labelOk && statusOk && unknownLabel !== unknownStatus) {
    add("status", 'label "?" and status unknown must go together');
  }
  if (
    typeof value === "string" &&
    ((labelOk && unknownLabel !== unknownValue) || (statusOk && unknownStatus !== unknownValue))
  ) {
    add("value", 'value "unknown" must go with label "?" and status unknown');
  }
  if (typeof value === "string" && !unknownValue && isUnit(unit) && !UNIT_PARSERS[unit](value).ok) {
    add("value", "value does not parse under its unit");
  }
  if (labelOk && !unknownLabel && "source" in item && item.source === null) {
    add("source", 'source may be null only with label "?"');
  }
  if (labelOk && !unknownLabel && "checked_on" in item && item.checked_on === null) {
    add("checked_on", 'checked_on may be null only with label "?"');
  }
  if (typeof applies_to === "string" && "applies_from" in item && applies_from === null) {
    add("applies_to", "applies_to requires applies_from");
  }
  if (
    typeof applies_from === "string" &&
    typeof applies_to === "string" &&
    isIsoDate(applies_from) &&
    isIsoDate(applies_to) &&
    applies_from > applies_to
  ) {
    add("applies_to", "applies_to is before applies_from");
  }
  return out;
}

const documentSchema = z.strictObject({
  _comment: z.string({ error: "_comment must be a string" }).exactOptional(),
  _synthetic: z.literal(true, { error: "_synthetic must be true" }).exactOptional(),
  facts: z.array(z.unknown(), { error: "facts must be a list" }),
});

/** The parent id of a fact id (the id without its last segment), or "" for a one-segment id. */
export function parentId(id: string): string {
  const dot = id.lastIndexOf(".");
  return dot < 0 ? "" : id.slice(0, dot);
}

/** Validate a facts document; returns the facts that parsed and every issue found. */
export function validateFacts(
  input: unknown,
  file: string,
): { facts: Fact[]; issues: FactsIssue[] } {
  const issues: FactsIssue[] = [];
  const at = (index: number, key: string) => renderPath(["facts", index, key]);
  const doc = documentSchema.safeParse(input, { error: fixedMessage });
  if (!doc.success) issues.push(...fromZodIssues(doc.error.issues, file));

  // Each fact on its own, even when the document has other problems.
  const raw: unknown =
    typeof input === "object" && input !== null && !Array.isArray(input) && "facts" in input
      ? input.facts
      : undefined;
  const parsed: { index: number; fact: Fact }[] = [];
  if (Array.isArray(raw)) {
    raw.forEach((item: unknown, index) => {
      const r = factSchema.safeParse(item, { error: fixedMessage });
      if (!r.success) {
        const prefixed = r.error.issues.map((i) => ({ ...i, path: ["facts", index, ...i.path] }));
        issues.push(...fromZodIssues(prefixed, file));
      }
      const ruleIssues = checkFactRules(item);
      for (const { path, message } of ruleIssues) {
        issues.push({ kind: "invalid-schema", file, path: at(index, path), message });
      }
      if (r.success && ruleIssues.length === 0) parsed.push({ index, fact: r.data });
    });
  }

  // Duplicate ids, over every item with a string id (also those with other problems).
  if (Array.isArray(raw)) {
    const seen = new Set<string>();
    raw.forEach((item: unknown, index) => {
      if (typeof item !== "object" || item === null || !("id" in item)) return;
      const id = item.id;
      if (typeof id !== "string") return;
      if (seen.has(id)) {
        issues.push({
          kind: "invalid-schema",
          file,
          path: at(index, "id"),
          message: "duplicate id",
        });
      }
      seen.add(id);
    });
  }

  // Dated series: same unit, no overlapping periods.
  const series = new Map<string, { index: number; fact: Fact }[]>();
  for (const entry of parsed) {
    if (entry.fact.applies_from === null) continue;
    const key = parentId(entry.fact.id);
    const group = series.get(key) ?? [];
    group.push(entry);
    series.set(key, group);
  }
  for (const group of series.values()) {
    const first = group[0];
    if (first === undefined) continue;
    for (const { index, fact } of group) {
      if (fact.unit !== first.fact.unit) {
        issues.push({
          kind: "invalid-schema",
          file,
          path: at(index, "unit"),
          message: "mixed units in one dated series",
        });
      }
    }
    const sorted = [...group].sort((a, b) =>
      compareStrings(a.fact.applies_from ?? "", b.fact.applies_from ?? ""),
    );
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const cur = sorted[i];
      if (prev === undefined || cur === undefined) continue;
      const prevTo = prev.fact.applies_to;
      const curFrom = cur.fact.applies_from ?? "";
      if (prevTo === null || prevTo >= curFrom) {
        issues.push({
          kind: "invalid-schema",
          file,
          path: at(cur.index, "applies_from"),
          message: "period overlaps another period in the same dated series",
        });
      }
    }
  }

  return { facts: parsed.map((p) => p.fact), issues };
}

/** Plain code-unit order. */
export function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
