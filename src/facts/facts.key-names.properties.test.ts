// T028 facts: property-test invariants for key names in issue paths (src/facts/SPEC.md § Invariants ›
// Property-test invariants (T028)). Only the unknown key names are generated, each with the value 1; the
// documents are the synthetic fixtures. The SPEC describes what the code already does, so these pass.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { factsDoc, issuesOf, taxDoc } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { FactsResult } from "./index.js";
import { formatFactsIssues, parseFacts, parseTaxYear } from "./index.js";

const PLACEHOLDER = "<unprintable key>";
const PLAIN_KEY = /^[A-Za-z0-9_.-]{1,64}$/;

/** `doc` with each `[objectPath, key]` added with the value 1 ("" is the top level). */
function withKeys(doc: JsonObject, extras: readonly (readonly [string, string])[]): JsonObject {
  for (const [objectPath, key] of extras) (getAt(doc, objectPath) as JsonObject)[key] = 1;
  return doc;
}

type Parse = (extras: readonly (readonly [string, string])[]) => FactsResult<unknown>;
const parseFactsWith: Parse = (extras) =>
  parseFacts(withKeys(factsDoc(), extras), "/synthetic/facts.json");
const parseTaxYearWith: Parse = (extras) =>
  parseTaxYear(withKeys(taxDoc(2030), extras), "/synthetic/tax/2030.json");

/** Plain keys, keys around the 64-character limit, keys with line breaks, and arbitrary text. */
const anyKey: fc.Arbitrary<string> = fc
  .oneof(
    fc.stringMatching(PLAIN_KEY),
    fc.string({
      unit: fc.constantFrom("a", "Z", "0", "_", ".", "-"),
      minLength: 60,
      maxLength: 70,
    }),
    fc.string({ maxLength: 70 }),
    fc.string({ unit: "binary", maxLength: 70 }),
    fc.constantFrom("bad key", "nøkkel", "a:b", "a/b", 'a"b', "", PLACEHOLDER),
    fc.constantFrom("x\nf.json: forged: line", "a\r\nb", "c\rd", "e\u2028f", "plain\n"),
  )
  .filter((k) => k !== "__proto__");

describe("property (T028): one unknown key gives exactly one issue, and its name is shown only when plain", () => {
  const cases: [string, string, Parse, () => JsonObject][] = [
    ["parseFacts", "facts[0]", parseFactsWith, factsDoc],
    ["parseTaxYear", "commuting", parseTaxYearWith, () => taxDoc(2030)],
  ];
  for (const [name, objectPath, parse, doc] of cases) {
    it(`${name}: at ${objectPath}.<k> when k matches ^[A-Za-z0-9_.-]{1,64}$, else at ${objectPath}.<unprintable key> with k in no path or message`, () => {
      const knownKeys = new Set(Object.keys(getAt(doc(), objectPath) as JsonObject));
      // Texts that do not depend on the key: the path with the placeholder, and the messages given
      // for a fixed unprintable key. A generated key may happen to be a substring of one of them.
      const fixedTexts = [
        `${objectPath}.${PLACEHOLDER}`,
        ...issuesOf(parse([[objectPath, "zz fixed reference key zz"]])).map((i) => i.message),
      ];
      fc.assert(
        fc.property(
          anyKey.filter((k) => !knownKeys.has(k)),
          (k) => {
            const issues = issuesOf(parse([[objectPath, k]]));
            const shown = PLAIN_KEY.test(k) ? k : PLACEHOLDER;
            expect(
              issues.map((i) => [i.kind, i.path]),
              `key ${JSON.stringify(k)}`,
            ).toEqual([["invalid-schema", `${objectPath}.${shown}`]]);
            if (PLAIN_KEY.test(k) || k.length < 4 || fixedTexts.some((t) => t.includes(k))) return;
            for (const issue of issues) {
              expect(issue.path, `path echoes the key ${JSON.stringify(k)}`).not.toContain(k);
              expect(issue.message, `message echoes the key ${JSON.stringify(k)}`).not.toContain(k);
            }
          },
        ),
      );
    });
  }
});

describe("property (T028): formatFactsIssues has exactly one line per issue, whatever the key names", () => {
  const cases: [string, Parse, string[]][] = [
    ["a facts document", parseFactsWith, ["", "facts[0]", "facts[0].source", "facts[1]"]],
    [
      "a tax-year document",
      parseTaxYearWith,
      ["", "commuting", "personal_allowance", "bracket_tax[0]", "sources[0]"],
    ],
  ];
  for (const [what, parse, objectPaths] of cases) {
    it(`${what} with one to three unknown keys at any level`, () => {
      // The prefix keeps a generated key from replacing a real field, so every document is invalid.
      const extra = fc.tuple(
        fc.constantFrom(...objectPaths),
        fc.tuple(fc.constantFrom("zz", "zz\n", "\nzz"), anyKey).map(([prefix, k]) => prefix + k),
      );
      fc.assert(
        fc.property(fc.array(extra, { minLength: 1, maxLength: 3 }), (extras) => {
          const result = parse(extras);
          const issues = issuesOf(result);
          if (result.ok) throw new Error("unreachable");
          const lines = formatFactsIssues(result.error).replace(/\n$/, "").split("\n");
          expect(lines).toHaveLength(issues.length);
        }),
      );
    });
  }
});
