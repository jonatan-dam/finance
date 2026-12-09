// Helpers for the src/facts tests (T002). Test code only.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import type { FactsIssue, FactsResult } from "../../src/facts/index.js";
import { clone, type Json, type JsonObject, readJson, repoPath } from "./json.js";

/** The synthetic data directory: facts.json plus tax/2030.json (adopted) and tax/2031.json (proposal). */
export const FIXTURE_DATA_DIR = "fixtures/facts/data";
export const fixtureDataDir = (): string => repoPath(FIXTURE_DATA_DIR);

/** A fresh, mutable copy of the synthetic facts document. */
export function factsDoc(): JsonObject {
  return clone(readJson(`${FIXTURE_DATA_DIR}/facts.json`) as JsonObject);
}

/** A fresh, mutable copy of one synthetic tax-year document (2030 adopted, 2031 proposal). */
export function taxDoc(year: 2030 | 2031): JsonObject {
  return clone(readJson(`${FIXTURE_DATA_DIR}/tax/${String(year)}.json`) as JsonObject);
}

/** A valid synthetic fact record; `over` replaces fields. */
export function fact(id: string, over: JsonObject = {}): JsonObject {
  return {
    id,
    value: "30",
    unit: "days",
    applies_from: null,
    applies_to: null,
    status: "current",
    label: "V",
    source: {
      title: "Synthetic source",
      url: "https://example.com/source",
      publisher: "Example Publisher",
      published: null,
    },
    checked_on: "2030-01-01",
    next_check: null,
    trigger: null,
    notes: "",
    ...over,
  };
}

/** A valid synthetic unknown fact (the unknown triple). */
export function unknownFact(id: string, unit = "text"): JsonObject {
  return fact(id, {
    value: "unknown",
    unit,
    status: "unknown",
    label: "?",
    source: null,
    checked_on: null,
  });
}

/** A synthetic facts document holding `facts`. */
export function docOf(facts: Json[]): JsonObject {
  return { _synthetic: true, facts };
}

/** The issues of a failed load; fails the test when the result is ok. */
export function issuesOf(result: FactsResult<unknown>): readonly FactsIssue[] {
  if (result.ok) throw new Error("expected the data to be rejected, but it was accepted");
  expect(result.error.issues.length).toBeGreaterThan(0);
  return result.error.issues;
}

/** The value of an ok load; fails the test with the issues when it is not ok. */
export function valueOf<T>(result: FactsResult<T>): T {
  if (!result.ok) {
    throw new Error(
      `expected the data to be accepted, got:\n${result.error.issues.map((i) => `${i.kind} ${i.file} ${i.path}: ${i.message}`).join("\n")}`,
    );
  }
  return result.value;
}

/** Asserts an issue of `kind` at exactly `path`. */
export function expectIssueAt(
  result: FactsResult<unknown>,
  kind: FactsIssue["kind"],
  path: string,
): void {
  const issues = issuesOf(result);
  expect(
    issues.map((i) => ({ kind: i.kind, path: i.path })),
    `expected a ${kind} issue at "${path}"`,
  ).toContainEqual({ kind, path });
}

/** Asserts an issue of `kind` at `path` or below it (for rules the SPEC ties to an item, not a field). */
export function expectIssueWithin(
  result: FactsResult<unknown>,
  kind: FactsIssue["kind"],
  path: string,
): void {
  const issues = issuesOf(result);
  // path "" means "anywhere in the document" (a rule the SPEC ties to the whole file).
  const within = (p: string) =>
    path === "" || p === path || p.startsWith(`${path}.`) || p.startsWith(`${path}[`);
  expect(
    issues.some((i) => i.kind === kind && within(i.path)),
    `expected a ${kind} issue at or below "${path}", got: ${JSON.stringify(issues.map((i) => [i.kind, i.path]))}`,
  ).toBe(true);
}
