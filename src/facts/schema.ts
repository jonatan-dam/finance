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

const factSchema = z
  .strictObject({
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
  })
  .superRefine((f, ctx) => {
    const add = (path: string, message: string) => {
      ctx.addIssue({ code: "custom", path: [path], message });
    };
    const unknownLabel = f.label === "?";
    const unknownStatus = f.status === "unknown";
    const unknownValue = f.value === UNKNOWN;
    if (unknownLabel !== unknownStatus) {
      add("status", 'label "?" and status unknown must go together');
    }
    if (unknownLabel !== unknownValue || unknownStatus !== unknownValue) {
      add("value", 'value "unknown" must go with label "?" and status unknown');
    }
    if (!unknownValue && !UNIT_PARSERS[f.unit](f.value).ok) {
      add("value", "value does not parse under its unit");
    }
    if (!unknownLabel && f.source === null) add("source", 'source may be null only with label "?"');
    if (!unknownLabel && f.checked_on === null) {
      add("checked_on", 'checked_on may be null only with label "?"');
    }
    if (f.applies_to !== null && f.applies_from === null) {
      add("applies_to", "applies_to requires applies_from");
    }
    if (f.applies_from !== null && f.applies_to !== null && f.applies_from > f.applies_to) {
      add("applies_to", "applies_to is before applies_from");
    }
  });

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
      if (r.success) {
        parsed.push({ index, fact: r.data });
      } else {
        const prefixed = r.error.issues.map((i) => ({ ...i, path: ["facts", index, ...i.path] }));
        issues.push(...fromZodIssues(prefixed, file));
      }
    });
  }

  const at = (index: number, key: string) => renderPath(["facts", index, key]);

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
