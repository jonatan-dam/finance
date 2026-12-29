// T159 facts: pinnedTables, the one reader of the facts `tax.text_tables.<year>.*` (src/facts/SPEC.md § Pinned tables,
// § Synthetic examples and § Invariants (T158); criterion WT2 of src/tables-command/SPEC.md). Every value is invented. That
// the planner page uses it is in src/planner-web/planner-web.startup-pinned.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import * as fc from "fast-check";
import ts from "typescript";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docOf, fact, valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  PIN_NAMES,
  pinFacts,
  pinId,
  type PinName,
  type Pins,
  SIZE_NAMES,
  withoutPin,
} from "../../tests/helpers/pinned-tables.js";
import {
  type FactIndex,
  type FactsResult,
  loadFacts,
  parseFacts,
  type PinnedTables,
  pinnedTables,
  type PinnedTablesError,
} from "./index.js";

const indexOf = (facts: JsonObject[]): FactIndex =>
  valueOf(parseFacts(docOf(facts), "/synthetic/facts.json"));

/** `P` of the SPEC. */
const P: Required<Pins> = {
  url: "https://tables.example/2030/tables.zip — an invented file",
  zip_sha256: "a".repeat(64),
  zip_bytes: "1200",
  entry_name: "tables.txt",
  entry_sha256: "b".repeat(64),
  entry_bytes: "4800",
};
const VALUE: PinnedTables = {
  year: 2030,
  url: "https://tables.example/2030/tables.zip",
  zipSha256: "a".repeat(64),
  zipBytes: 1200,
  entryName: "tables.txt",
  entrySha256: "b".repeat(64),
  entryBytes: 4800,
};
const read = (pins: Pins, year = 2030) => pinnedTables(indexOf(pinFacts(2030, pins)), year);
const refusal = (name: PinName, year = 2030) => ({
  ok: false,
  error: { kind: "no-pinned-values", id: `tax.text_tables.${String(year)}.${name}` },
});

describe("WT2 pinnedTables: the table of the SPEC", () => {
  it("P and 2030: the value, with the address up to the first white space", () => {
    expect(read(P)).toStrictEqual({ ok: true, value: VALUE });
  });

  it("an address without a text after it: the same value", () => {
    expect(read({ ...P, url: VALUE.url })).toStrictEqual({ ok: true, value: VALUE });
  });

  it("P and 2031: the url fact of 2031", () => {
    expect(read(P, 2031)).toStrictEqual(refusal("url", 2031));
  });

  it.each(PIN_NAMES)("P without %s: names that fact", (name) => {
    expect(read(withoutPin(P, name))).toStrictEqual(refusal(name));
  });

  it.each(PIN_NAMES)("P with %s unknown: names that fact", (name) => {
    expect(read({ ...P, [name]: null })).toStrictEqual(refusal(name));
  });

  const sizes = ["1 200", "1.2", "-1", "0x10", "1200 bytes", "4,800"];
  it.each(SIZE_NAMES.flatMap((name) => sizes.map((text) => [name, text] as const)))(
    "%s %j is malformed",
    (name, text) => {
      expect(read({ ...P, [name]: text })).toStrictEqual(refusal(name));
    },
  );

  it("a malformed entry_bytes and no zip_sha256: the first in the order, zip_sha256", () => {
    expect(read(withoutPin({ ...P, entry_bytes: "4,800" }, "zip_sha256"))).toStrictEqual(
      refusal("zip_sha256"),
    );
  });

  it("an http: address or a short checksum in upper case is a value: src/store refuses it", () => {
    expect(read({ ...P, url: "http://tables.example/a.zip" })).toStrictEqual({
      ok: true,
      value: { ...VALUE, url: "http://tables.example/a.zip" },
    });
    expect(read({ ...P, zip_sha256: "ABC" })).toStrictEqual({
      ok: true,
      value: { ...VALUE, zipSha256: "ABC" },
    });
  });

  it("the label, the unit and the dates of a fact are not looked at", () => {
    const facts = PIN_NAMES.map((name) =>
      fact(pinId(2030, name), {
        value: P[name],
        // The other four are texts, which only the units for a text take.
        unit: name === "zip_bytes" || name === "entry_bytes" ? "days" : "account_number",
        label: "U",
        next_check: "2001-01-01",
      }),
    );
    // One fact in a dated series of its own that has ended long ago.
    Object.assign(facts[2] ?? {}, { applies_from: "2001-01-01", applies_to: "2001-12-31" });
    expect(pinnedTables(indexOf(facts), 2030)).toStrictEqual({ ok: true, value: VALUE });
  });
});

describe("WT2 pinnedTables in the repository", () => {
  it("gives a value for data/facts.json and 2026", () => {
    const result = pinnedTables(valueOf(loadFacts(repoPath("data/facts.json"))), 2026);
    expect(result).toMatchObject({ ok: true, value: { year: 2026 } });
  });

  it("outside src/facts, no source file holds the text tax.text_tables, but in tests and comments", () => {
    /** The text without its comments: every token of the file. */
    const codeOf = (text: string): string => {
      const tokens: string[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isJSDoc(node)) return;
        const children = node.getChildren(source);
        if (children.length === 0) tokens.push(node.getText(source));
        else children.forEach(visit);
      };
      const source = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true);
      visit(source);
      return tokens.join(" ");
    };
    const files = readdirSync(repoPath("src"), { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.[cm]?[jt]s$/.test(file) && !/\.test\.[cm]?[jt]s$/.test(file),
    );
    expect(files).toContain("planner-web/run.ts");
    expect(files).toContain("tables-command/index.ts");
    const holders = files.filter((file) => {
      if (file.startsWith("facts/")) return false;
      const text = readFileSync(repoPath(`src/${file}`), "utf8");
      return text.includes("tax.text_tables") && codeOf(text).includes("tax.text_tables");
    });
    expect(holders).toEqual([]);
  });
});

describe("WT2 the types", () => {
  it("pinnedTables, PinnedTables and PinnedTablesError are those of the SPEC (type checker)", () => {
    expectTypeOf(pinnedTables).toEqualTypeOf<
      (index: FactIndex, year: number) => FactsResult<PinnedTables, PinnedTablesError>
    >();
    expectTypeOf<PinnedTables>().toEqualTypeOf<{
      readonly year: number;
      readonly url: string;
      readonly zipSha256: string;
      readonly zipBytes: number;
      readonly entryName: string;
      readonly entrySha256: string;
      readonly entryBytes: number;
    }>();
    expectTypeOf<PinnedTablesError>().toEqualTypeOf<{
      readonly kind: "no-pinned-values";
      readonly id: string;
    }>();
  });
});

describe("the invariants of pinnedTables (T158)", () => {
  const SEED = 159_001;
  /** Any text but the one that a facts file may hold only for an unknown fact. */
  const textArb = fc.string({ unit: "binary", maxLength: 20 }).filter((s) => s !== "unknown");
  /** A good value of a fact, with what it is read as. */
  type Good = readonly [text: string, readAs: string | number];
  const urlArb = fc
    .tuple(
      fc.oneof(
        fc.webUrl(),
        textArb.map((s) => s.replaceAll(/\s/g, "")),
      ),
      fc.constantFrom("", " ", "\t", "\n", "\u00a0"),
      textArb,
    )
    .map(([url, space, rest]): Good => [space === "" ? url : `${url}${space}${rest}`, url])
    .filter(([text]) => text !== "unknown");
  const plainArb = textArb.map((text): Good => [text, text]);
  const sizeArb = fc
    .oneof(fc.stringMatching(/^[0-9]{1,20}$/), fc.constantFrom("0", "007", "9007199254740991"))
    .map((text): Good => [text, Number(text)]);
  const badSizeArb = fc.oneof(
    fc.constantFrom("", " ", "1 200", "+5", "-0", "1e3", "1.0", "0x10", "1200\n", " 5", "١٢"),
    textArb.filter((s) => !/^[0-9]+$/.test(s)),
  );

  type State = { readonly good: Good } | { readonly bad: string | null | undefined };
  const stateArb = (name: PinName): fc.Arbitrary<State> => {
    const size = name === "zip_bytes" || name === "entry_bytes";
    const good = size ? sizeArb : name === "url" ? urlArb : plainArb;
    return fc.oneof(
      { weight: 10, arbitrary: good.map((g) => ({ good: g })) },
      { weight: 1, arbitrary: fc.constantFrom(null, undefined).map((bad) => ({ bad })) },
      ...(size ? [{ weight: 1, arbitrary: badSizeArb.map((bad) => ({ bad })) }] : []),
    );
  };
  const statesArb = fc.record(
    Object.fromEntries(PIN_NAMES.map((name) => [name, stateArb(name)])) as Record<
      PinName,
      fc.Arbitrary<State>
    >,
  );
  const yearArb = fc.integer({ min: 2000, max: 2100 });

  it("a value exactly when all six facts are there, known and both sizes digits; else the first bad fact; never a fact of another year", () => {
    const seen = { value: 0, error: new Set<string>() };
    fc.assert(
      fc.property(
        statesArb,
        yearArb,
        fc.uniqueArray(yearArb, { maxLength: 3 }),
        fc.boolean(),
        (states, year, others, reversed) => {
          const pins: Pins = Object.fromEntries(
            PIN_NAMES.map((name) => {
              const state = states[name];
              return [name, "good" in state ? state.good[0] : state.bad];
            }),
          );
          const facts = [
            ...others.filter((other) => other !== year).flatMap((other) => pinFacts(other, P)),
            ...pinFacts(year, pins),
          ];
          const result = pinnedTables(indexOf(reversed ? facts.reverse() : facts), year);

          const readAs = (name: PinName) => {
            const state = states[name];
            return "good" in state ? state.good[1] : undefined;
          };
          const firstBad = PIN_NAMES.find((name) => readAs(name) === undefined);
          if (firstBad === undefined) {
            seen.value += 1;
            expect(result).toStrictEqual({
              ok: true,
              value: {
                year,
                url: readAs("url"),
                zipSha256: readAs("zip_sha256"),
                zipBytes: readAs("zip_bytes"),
                entryName: readAs("entry_name"),
                entrySha256: readAs("entry_sha256"),
                entryBytes: readAs("entry_bytes"),
              },
            });
          } else {
            seen.error.add(firstBad);
            expect(result).toStrictEqual(refusal(firstBad, year));
          }
        },
      ),
      { seed: SEED, numRuns: 400 },
    );
    expect(seen.value).toBeGreaterThan(50);
    expect([...seen.error].sort()).toEqual([...PIN_NAMES].sort());
  });

  it("never throws for a year without facts, whatever the number is", () => {
    const index = indexOf(pinFacts(2030, P));
    fc.assert(
      fc.property(
        fc.integer().filter((year) => year !== 2030),
        (year) => {
          expect(pinnedTables(index, year)).toStrictEqual(refusal("url", year));
        },
      ),
      { seed: SEED, numRuns: 100 },
    );
  });
});
