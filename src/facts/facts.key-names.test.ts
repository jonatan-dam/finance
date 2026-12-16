// T028 facts: key names in issue paths (src/facts/SPEC.md § Acceptance criteria › Key names in issue
// paths (T028), criteria K1–K5; § Synthetic examples). Every case starts from a valid synthetic document
// (fixtures/facts/data) with only the named keys added, each with the value 1 unless stated.
// These criteria describe what the code already does, so the tests pass without an implementation change.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, factsDoc, issuesOf, taxDoc } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type Json, type JsonObject } from "../../tests/helpers/json.js";
import type { FactsResult } from "./index.js";
import { formatFactsIssues, parseFacts, parseTaxYear } from "./index.js";

const PLACEHOLDER = "<unprintable key>";
const FORGING_KEY = "x\nf.json: forged: line";

/** `doc` with `keys` added to the object at `objectPath` ("" is the top level). */
function withKeys(doc: JsonObject, objectPath: string, keys: JsonObject): JsonObject {
  Object.assign(getAt(doc, objectPath) as JsonObject, keys);
  return doc;
}

const parseFactsWith = (objectPath: string, keys: JsonObject) =>
  parseFacts(withKeys(factsDoc(), objectPath, keys), "/synthetic/facts.json");

const parseTaxYearWith = (objectPath: string, keys: JsonObject) =>
  parseTaxYear(withKeys(taxDoc(2030), objectPath, keys), "/synthetic/tax/2030.json");

const kindsAndPaths = (result: FactsResult<unknown>) =>
  issuesOf(result).map((i) => [i.kind, i.path]);

/** Asserts that no issue path or message contains `key`. */
function expectKeyNotShown(result: FactsResult<unknown>, key: string): void {
  for (const issue of issuesOf(result)) {
    expect(issue.path, "path echoes the key").not.toContain(key);
    expect(issue.message, `message at "${issue.path}" echoes the key`).not.toContain(key);
  }
}

describe("K1: an unknown key whose name is plain is shown as it is", () => {
  it('"zz_extra-key.1" inside facts[0] → invalid-schema at facts[0].zz_extra-key.1', () => {
    const result = parseFactsWith("facts[0]", { "zz_extra-key.1": 1 });
    expectIssueAt(result, "invalid-schema", "facts[0].zz_extra-key.1");
  });

  it("a key of exactly 64 a characters inside facts[0] → invalid-schema at facts[0].<those 64 characters>", () => {
    const key = "a".repeat(64);
    expectIssueAt(parseFactsWith("facts[0]", { [key]: 1 }), "invalid-schema", `facts[0].${key}`);
  });

  it('"zz_extra-key.1" inside commuting of a tax-year document → invalid-schema at commuting.zz_extra-key.1', () => {
    const result = parseTaxYearWith("commuting", { "zz_extra-key.1": 1 });
    expectIssueAt(result, "invalid-schema", "commuting.zz_extra-key.1");
  });
});

describe("K2: an unknown key that is not plain gives one issue at <unprintable key>, and its text appears nowhere", () => {
  const keys: [string, string][] = [
    ["65 a characters", "a".repeat(65)],
    ["a space", "bad key"],
    ["a newline and a forged line", FORGING_KEY],
    ["the empty key", ""],
    ["a non-ASCII letter", "nøkkel"],
    ["a colon", "a:b"],
    ["a slash", "a/b"],
    ["a double quote", 'a"b'],
    ["the placeholder text itself", PLACEHOLDER],
  ];
  for (const [what, key] of keys) {
    it(`${what} (${JSON.stringify(key)}) → exactly one issue, invalid-schema at facts[0].<unprintable key>`, () => {
      const result = parseFactsWith("facts[0]", { [key]: 1 });
      expect(kindsAndPaths(result)).toEqual([["invalid-schema", `facts[0].${PLACEHOLDER}`]]);
      // SPEC: not checked for the empty key or for the placeholder's own text.
      if (key !== "" && key !== PLACEHOLDER) expectKeyNotShown(result, key);
    });
  }

  it('"bad key" and "a:b" together → two issues at facts[0].<unprintable key> (not merged)', () => {
    const result = parseFactsWith("facts[0]", { "bad key": 1, "a:b": 1 });
    expect(kindsAndPaths(result)).toEqual([
      ["invalid-schema", `facts[0].${PLACEHOLDER}`],
      ["invalid-schema", `facts[0].${PLACEHOLDER}`],
    ]);
    expectKeyNotShown(result, "bad key");
    expectKeyNotShown(result, "a:b");
  });
});

describe('K3: the placeholder is used at every level for the unknown key "bad key"', () => {
  const factsLevels: [string, string][] = [
    ["", PLACEHOLDER],
    ["facts[0].source", `facts[0].source.${PLACEHOLDER}`],
  ];
  for (const [objectPath, expected] of factsLevels) {
    it(`parseFacts, ${objectPath === "" ? "top level" : `inside ${objectPath}`} → invalid-schema at ${expected}`, () => {
      expectIssueAt(parseFactsWith(objectPath, { "bad key": 1 }), "invalid-schema", expected);
    });
  }

  const taxYearLevels: [string, string][] = [
    ["", PLACEHOLDER],
    ["commuting", `commuting.${PLACEHOLDER}`],
    ["personal_allowance", `personal_allowance.${PLACEHOLDER}`], // inside a leaf
    ["bracket_tax[0]", `bracket_tax[0].${PLACEHOLDER}`],
  ];
  for (const [objectPath, expected] of taxYearLevels) {
    it(`parseTaxYear, ${objectPath === "" ? "top level" : `inside ${objectPath}`} → invalid-schema at ${expected}`, () => {
      expectIssueAt(parseTaxYearWith(objectPath, { "bad key": 1 }), "invalid-schema", expected);
    });
  }
});

describe('K4: the rule holds for the tax-year check that value "unknown" goes with label "?"', () => {
  it('the top-level key "bad key" holding {"value": "unknown", "label": "V"} → two issues, at <unprintable key> and <unprintable key>.label', () => {
    const leaf: Json = { value: "unknown", label: "V" };
    const result = parseTaxYearWith("", { "bad key": leaf });
    const paths = issuesOf(result).map((i) => i.path);
    expect(paths.sort()).toEqual([PLACEHOLDER, `${PLACEHOLDER}.label`]);
    expectKeyNotShown(result, "bad key");
  });
});

describe("K5: a key cannot forge a line in formatFactsIssues", () => {
  const documents: [string, () => FactsResult<unknown>][] = [
    ["a facts document", () => parseFactsWith("", { [FORGING_KEY]: 1 })],
    ["a tax-year document", () => parseTaxYearWith("", { [FORGING_KEY]: 1 })],
  ];
  for (const [what, parse] of documents) {
    it(`${what} whose only problem is the top-level key ${JSON.stringify(FORGING_KEY)} → exactly one line, without "forged"`, () => {
      const result = parse();
      if (result.ok) throw new Error("expected the document to be rejected, but it was accepted");
      const text = formatFactsIssues(result.error);
      expect(text.replace(/\n$/, "").split("\n")).toHaveLength(1);
      expect(text).not.toContain("forged");
    });
  }
});
