// Helpers for the src/config tests (T002). Test code only.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { ConfigIssue, ConfigResult, InstanceConfig } from "../../src/config/index.js";
import { clone, type JsonObject, readJson } from "./json.js";

export const VALID_CONFIG_FILE = "fixtures/config/valid.json";

/** A fresh, mutable copy of the synthetic valid config (fixtures/config/valid.json). */
export function validConfig(): JsonObject {
  return clone(readJson(VALID_CONFIG_FILE) as JsonObject);
}

/** The issues of a failed result; fails the test when the result is ok. */
export function issuesOf(result: ConfigResult<unknown>): readonly ConfigIssue[] {
  if (result.ok) throw new Error("expected the config to be rejected, but it was accepted");
  expect(result.error.issues.length).toBeGreaterThan(0);
  return result.error.issues;
}

/** The value of an ok result; fails the test with the issues when it is not ok. */
export function valueOf(result: ConfigResult<InstanceConfig>): InstanceConfig {
  if (!result.ok) {
    throw new Error(
      `expected the config to be accepted, got:\n${result.error.issues.map((i) => `${i.kind} ${i.path}: ${i.message}`).join("\n")}`,
    );
  }
  return result.value;
}

/** Asserts that the rejected result has an issue of `kind` at exactly `path`. */
export function expectIssueAt(
  result: ConfigResult<unknown>,
  kind: ConfigIssue["kind"],
  path: string,
): void {
  const issues = issuesOf(result);
  expect(
    issues.map((i) => ({ kind: i.kind, path: i.path })),
    `expected a ${kind} issue at "${path}"`,
  ).toContainEqual({ kind, path });
}

/**
 * Asserts that the rejected result has an issue of `kind` at `path` or below it (for rules whose SPEC
 * text names the object but not the exact field, e.g. a duplicate id or a loan missing its terms).
 */
export function expectIssueWithin(
  result: ConfigResult<unknown>,
  kind: ConfigIssue["kind"],
  path: string,
): void {
  const issues = issuesOf(result);
  const within = (p: string) => p === path || p.startsWith(`${path}.`) || p.startsWith(`${path}[`);
  expect(
    issues.some((i) => i.kind === kind && within(i.path)),
    `expected a ${kind} issue at or below "${path}", got: ${JSON.stringify(issues.map((i) => [i.kind, i.path]))}`,
  ).toBe(true);
}
