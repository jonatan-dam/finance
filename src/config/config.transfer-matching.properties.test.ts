// T091 config, criterion RC9: property-test invariants for the transfer matching options
// (src/config/SPEC.md § Invariants › Property-test invariants (T091)). The generators cover `reconcile`
// absent, valid and invalid, and integers inside, at and outside both bounds. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SECTION = "reconcile";
const DAYS = "reconcile.transfer_match_days";
const MIN_DAYS = 0;
const MAX_DAYS = 31;

// ---- Reference rules (SPEC § Validation rules (T091)) ----

const isValidDays = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= MIN_DAYS && x <= MAX_DAYS;

/** Paths of the issues that the rules give for one value of `reconcile`; undefined is an absent section. */
function sectionIssues(section: Json | undefined): string[] {
  if (section === undefined) return [];
  if (section === null || typeof section !== "object" || Array.isArray(section)) return [SECTION];
  const unknown = Object.keys(section).filter((key) => key !== "transfer_match_days");
  return [
    ...(isValidDays(section.transfer_match_days) ? [] : [DAYS]),
    ...unknown.map((key) => `${SECTION}.${key}`),
  ];
}

// ---- Generators ----

/** The generated parts of a config; an undefined section is absent from the input. */
type Parts = {
  readonly section: Json | undefined;
  /** `ingest.pending_match_window_days`; always valid. */
  readonly window: number;
  /** `ingest.pending_stale_after_days`; always valid. */
  readonly stale: number;
};

const validDaysArb = fc.oneof(
  fc.integer({ min: MIN_DAYS, max: MAX_DAYS }),
  fc.constantFrom(MIN_DAYS, MAX_DAYS),
);
/** Any JSON value that is not an integer from 0 to 31; values next to a bound are common. */
const invalidDaysArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.integer({ min: -100, max: 100 }),
    fc.constantFrom<Json[]>(-1, 32, 0.5, 30.5, 31.5, -0.5, 2 ** 53, "3", "0", "", null, true, []),
    validDaysArb.map((days) => [days]),
    validDaysArb.map(String),
  )
  .filter((value) => !isValidDays(value));

const sectionOf = (days: Json): JsonObject => ({ transfer_match_days: days });
const validSectionArb = validDaysArb.map(sectionOf);
/** Not an object, an invalid number of days, a missing key, an unknown key, or a misspelled key. */
const invalidSectionArb: fc.Arbitrary<Json> = fc.oneof(
  fc.constantFrom<Json[]>(null, [], "x", 3, true),
  invalidDaysArb.map(sectionOf),
  fc.constant<Json>({}),
  validDaysArb.map((days) => ({ ...sectionOf(days), note: "synthetic" })),
  invalidDaysArb.map((days) => ({ ...sectionOf(days), note: "synthetic" })),
  validDaysArb.map((days) => ({ transfer_match_day: days })),
);

/** Valid day counts of `ingest` from `min`; small ones are common, so both orders occur often. */
const ingestDaysArb = (min: number) =>
  fc.oneof(
    fc.integer({ min, max: 40 }),
    fc.integer({ min, max: Number.MAX_SAFE_INTEGER }),
    fc.constantFrom(min, Number.MAX_SAFE_INTEGER),
  );
const windowArb = ingestDaysArb(0);
const staleArb = ingestDaysArb(1);

const partsArb = (section: fc.Arbitrary<Json | undefined>): fc.Arbitrary<Parts> =>
  fc.record({ section, window: windowArb, stale: staleArb });

const absentArb = fc.constant(undefined);
/** The section absent or valid. */
const validPartsArb = partsArb(fc.oneof(absentArb, validSectionArb));
/** The section absent, valid or invalid. */
const mixedPartsArb = partsArb(fc.oneof(absentArb, validSectionArb, invalidSectionArb));

// ---- Building and reading configs ----

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "ingest.pending_match_window_days", parts.window);
  setAt(c, "ingest.pending_stale_after_days", parts.stale);
  if (parts.section !== undefined) setAt(c, SECTION, structuredClone(parts.section));
  return parseConfig(c, FILE);
}

type Found = { readonly kind: string; readonly path: string };
const byPath = (a: Found, b: Found) => a.path.localeCompare(b.path);

/** The only issues that the SPEC allows for these parts, sorted by path. */
const expectedIssues = (parts: Parts): Found[] =>
  sectionIssues(parts.section)
    .map((path) => ({ kind: "invalid-schema", path }))
    .sort(byPath);

/** Kind and path of every issue, sorted by path; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): Found[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => ({ kind, path }))
        .sort(byPath);

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("RC9 property: in every ok config, reconcile is absent or valid", () => {
  it("reconcile has exactly the field transfer_match_days, an integer from 0 to 31", () => {
    const seen = { absent: 0, present: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        if (!("reconcile" in result.value)) {
          seen.absent += 1;
          return;
        }
        seen.present += 1;
        const section = result.value.reconcile as Record<string, unknown>;
        expect(Object.keys(section)).toEqual(["transfer_match_days"]);
        const days = section.transfer_match_days;
        expect(isValidDays(days), String(days)).toBe(true);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("RC9 property: the section is returned exactly as in the input", () => {
  it("present with the same value, or absent", () => {
    const seen = { absent: 0, present: 0 };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        seen[parts.section === undefined ? "absent" : "present"] += 1;
        const config = valueOf(parse(parts));
        expect("reconcile" in config).toBe(parts.section !== undefined);
        expect(config.reconcile).toStrictEqual(parts.section);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("RC9 property: an integer from −100 to 100 is valid exactly from 0 to 31", () => {
  it("any other integer gives exactly one issue, at transfer_match_days", () => {
    const seen = { below: 0, minus1: 0, zero: 0, inside: 0, is31: 0, is32: 0, above: 0 };
    const kindOf = (n: number): keyof typeof seen => {
      if (n < 0) return n === -1 ? "minus1" : "below";
      if (n > 31) return n === 32 ? "is32" : "above";
      if (n === 0) return "zero";
      return n === 31 ? "is31" : "inside";
    };
    const integerArb = fc.oneof(
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: MIN_DAYS, max: MAX_DAYS }),
      fc.constantFrom(-100, -1, 0, 31, 32, 100),
    );
    fc.assert(
      fc.property(validPartsArb, integerArb, (parts, n) => {
        seen[kindOf(n)] += 1;
        const result = parse({ ...parts, section: sectionOf(n) });
        expect(foundIssues(result)).toEqual(
          n >= 0 && n <= 31 ? [] : [{ kind: "invalid-schema", path: DAYS }],
        );
      }),
    );
    expectAllSeen(seen);
  });
});

describe("RC9 property: any other JSON value as transfer_match_days gives exactly one issue", () => {
  it("a value other than an integer from 0 to 31 gives one issue, at that field", () => {
    const seen = { number: 0, string: 0, boolean: 0, null: 0, list: 0, object: 0 };
    const kindOf = (value: Json): keyof typeof seen => {
      if (value === null) return "null";
      if (Array.isArray(value)) return "list";
      return typeof value as "number" | "string" | "boolean" | "object";
    };
    fc.assert(
      fc.property(validPartsArb, invalidDaysArb, (parts, value) => {
        seen[kindOf(value)] += 1;
        const result = parse({ ...parts, section: sectionOf(value) });
        expect(foundIssues(result)).toEqual([{ kind: "invalid-schema", path: DAYS }]);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("RC9 property: removing reconcile from a valid config changes nothing else", () => {
  it("without the section the config is valid, and only that key is gone", () => {
    fc.assert(
      fc.property(validPartsArb, validSectionArb, (parts, section) => {
        const before = valueOf(parse({ ...parts, section }));
        const after = valueOf(parse({ ...parts, section: undefined }));
        expect("reconcile" in before).toBe(true);
        expect(after).toStrictEqual(
          Object.fromEntries(Object.entries(before).filter(([key]) => key !== SECTION)),
        );
      }),
    );
  });
});

describe("RC9 property: validity does not depend on how the day counts relate to each other", () => {
  /** Replaces one part by another value that is valid by its own rule. */
  type Change = { readonly name: string; readonly apply: (parts: Parts) => Parts };
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    // Only a section that is valid already is changed; an absent or invalid one stays as it is.
    validSectionArb.map((section) => ({
      name: "transfer_match_days",
      apply: (parts: Parts) =>
        parts.section === undefined || sectionIssues(parts.section).length > 0
          ? parts
          : { ...parts, section },
    })),
    windowArb.map((window) => ({
      name: "pending_match_window_days",
      apply: (parts: Parts) => ({ ...parts, window }),
    })),
    staleArb.map((stale) => ({
      name: "pending_stale_after_days",
      apply: (parts: Parts) => ({ ...parts, stale }),
    })),
  );

  it("the issues are exactly those of the section's own rules, before and after changing a valid value", () => {
    const seen: Record<string, number> = {
      ok: 0,
      rejected: 0,
      transfer_match_days: 0,
      pending_match_window_days: 0,
      pending_stale_after_days: 0,
      "days above window": 0,
      "days below window": 0,
      "days above stale": 0,
      "days below stale": 0,
    };
    const count = (name: string) => {
      seen[name] = (seen[name] ?? 0) + 1;
    };
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const changed = change.apply(parts);
        const expected = expectedIssues(parts);
        count(expected.length === 0 ? "ok" : "rejected");
        if (JSON.stringify(changed) !== JSON.stringify(parts)) count(change.name);
        if (parts.section !== undefined && expected.length === 0) {
          const days = (parts.section as { transfer_match_days: number }).transfer_match_days;
          if (days !== parts.window)
            count(`days ${days > parts.window ? "above" : "below"} window`);
          if (days !== parts.stale) count(`days ${days > parts.stale ? "above" : "below"} stale`);
        }
        expect(foundIssues(parse(parts))).toEqual(expected);
        expect(foundIssues(parse(changed))).toEqual(expected);
      }),
    );
    expectAllSeen(seen);
  });
});
