// Loading facts and all data files (SPEC.md § Fact schema › Loading). Read-only; reads only the given
// file or files under the given data directory.

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { compareStrings, validateFacts } from "./schema.js";
import { makeIndex } from "./lookup.js";
import { deepFreeze, fail, isNotFound, readJson } from "./issues.js";
import { loadTaxYear } from "./tax-year.js";
import type { FactIndex, FactsData, FactsIssue, FactsResult, TaxYear } from "./types.js";

/** Validate an already-parsed facts document (pure). */
export function parseFacts(input: unknown, file: string): FactsResult<FactIndex> {
  const { facts, issues } = validateFacts(input, file);
  if (issues.length > 0) return fail(issues);
  return { ok: true, value: makeIndex(deepFreeze(facts)) };
}

/** Read and validate a facts file (read-only). */
export function loadFacts(path: string): FactsResult<FactIndex> {
  const json = readJson(path);
  return json.ok ? parseFacts(json.value, path) : json;
}

/** A Map whose contents cannot change after construction (Object.freeze does not freeze a Map). */
class ReadonlyYearMap extends Map<number, TaxYear> {
  #sealed = false;
  constructor(entries: readonly (readonly [number, TaxYear])[]) {
    super();
    for (const [k, v] of entries) super.set(k, v);
    this.#sealed = true;
    Object.freeze(this);
  }
  override set(key: number, value: TaxYear): this {
    if (this.#sealed) throw new TypeError("taxYears is read-only");
    return super.set(key, value);
  }
  override delete(): boolean {
    throw new TypeError("taxYears is read-only");
  }
  override clear(): void {
    throw new TypeError("taxYears is read-only");
  }
}

/** Read `<dataDir>/facts.json` and every `<dataDir>/tax/<year>.json`; issues from all files are combined. */
export function loadData(dataDir: string): FactsResult<FactsData> {
  const issues: FactsIssue[] = [];
  const facts = loadFacts(join(dataDir, "facts.json"));
  if (!facts.ok) issues.push(...facts.error.issues);

  const taxDir = join(dataDir, "tax");
  let names: string[] = [];
  try {
    names = readdirSync(taxDir)
      .filter((n) => n.endsWith(".json"))
      .sort(compareStrings);
  } catch (e) {
    // A missing tax/ directory fails closed (plan D7).
    issues.push(
      isNotFound(e)
        ? { kind: "not-found", file: taxDir, path: "", message: "directory not found" }
        : { kind: "unreadable", file: taxDir, path: "", message: "directory cannot be read" },
    );
  }
  const years: [number, TaxYear][] = [];
  const fileByYear = new Map<number, string>();
  for (const name of names) {
    const file = join(taxDir, name);
    const r = loadTaxYear(file);
    if (!r.ok) {
      issues.push(...r.error.issues);
      continue;
    }
    if (fileByYear.has(r.value.year)) {
      issues.push({
        kind: "invalid-schema",
        file,
        path: "year",
        message: "another tax-year file has the same year",
      });
      continue;
    }
    fileByYear.set(r.value.year, file);
    years.push([r.value.year, r.value]);
  }

  if (!facts.ok || issues.length > 0) return fail(issues);
  return {
    ok: true,
    value: Object.freeze({ facts: facts.value, taxYears: new ReadonlyYearMap(years) }),
  };
}
