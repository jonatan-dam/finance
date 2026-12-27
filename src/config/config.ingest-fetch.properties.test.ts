// T066 config, criterion FS10: property-test invariants for the ingest fetch options
// (src/config/SPEC.md § Invariants › Property-test invariants (T066)). Every value is synthetic.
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

const FIELDS = ["overlap_days", "first_fetch_days", "raw_retention_days"] as const;
type Field = (typeof FIELDS)[number];

/** Technical range bounds of the SPEC's rule table (not rates, limits or tax values). */
const MIN: Record<Field, number> = { overlap_days: 0, first_fetch_days: 1, raw_retention_days: 1 };
const MAX_DAYS = 3650;

const isIntegerFrom = (min: number, max: number) => (x: unknown) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
const isValidLimit = isIntegerFrom(1, Number.MAX_SAFE_INTEGER);
const isValidDays = (field: Field, x: unknown) => isIntegerFrom(MIN[field], MAX_DAYS)(x);

// ---- Generators ----

type FetchInput = Record<Field, Json>;

/** The generated parts of a config; an undefined part is absent from the input. */
type Parts = {
  readonly limit: Json | undefined;
  readonly fetch: FetchInput | undefined;
  readonly times: string[];
  readonly stale: number;
};

const NOT_INTEGERS: Json[] = [0.5, 1.5, 3650.5, 2 ** 53, "10", "", null, true, [], {}];

/** Integers inside and at the bounds of a day count. */
const validDaysArb = (field: Field): fc.Arbitrary<number> =>
  fc.oneof(
    fc.integer({ min: MIN[field], max: MAX_DAYS }),
    fc.constantFrom(MIN[field], MIN[field] + 1, MAX_DAYS - 1, MAX_DAYS),
  );

/** Integers outside the bounds of a day count, and values that are not integers. */
const invalidDaysArb = (field: Field): fc.Arbitrary<Json> =>
  fc.oneof(
    fc.constantFrom(MIN[field] - 1, MAX_DAYS + 1),
    fc.integer({ min: -5000, max: MIN[field] - 1 }),
    fc.integer({ min: MAX_DAYS + 1, max: Number.MAX_SAFE_INTEGER }),
    fc.constantFrom(...NOT_INTEGERS),
  );

const validLimitArb: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: 1, max: 10 }),
  fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  fc.constantFrom(1, 2, Number.MAX_SAFE_INTEGER),
);
const invalidLimitArb: fc.Arbitrary<Json> = fc.oneof(
  fc.integer({ min: -10, max: 0 }),
  fc.constantFrom(...NOT_INTEGERS),
);

/** One to six different times in ascending order. */
const timesArb: fc.Arbitrary<string[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: 23 }), { minLength: 1, maxLength: 6 })
  .map((hours) => hours.sort((a, b) => a - b).map((hour) => `${String(hour).padStart(2, "0")}:00`));

const staleArb = fc.integer({ min: 1, max: 5000 });

const optional = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> =>
  fc.option(arb, { nil: undefined, freq: 3 });

const validFetchArb: fc.Arbitrary<FetchInput> = fc.record({
  overlap_days: validDaysArb("overlap_days"),
  first_fetch_days: validDaysArb("first_fetch_days"),
  raw_retention_days: validDaysArb("raw_retention_days"),
});

/** Each new part absent or valid. */
const validPartsArb: fc.Arbitrary<Parts> = fc.record({
  limit: optional(validLimitArb),
  fetch: optional(validFetchArb),
  times: timesArb,
  stale: staleArb,
});

const mostly = (valid: fc.Arbitrary<Json>, invalid: fc.Arbitrary<Json>): fc.Arbitrary<Json> =>
  fc.oneof({ weight: 4, arbitrary: valid }, { weight: 1, arbitrary: invalid });

const mixedFetchArb: fc.Arbitrary<FetchInput> = fc.record({
  overlap_days: mostly(validDaysArb("overlap_days"), invalidDaysArb("overlap_days")),
  first_fetch_days: mostly(validDaysArb("first_fetch_days"), invalidDaysArb("first_fetch_days")),
  raw_retention_days: mostly(
    validDaysArb("raw_retention_days"),
    invalidDaysArb("raw_retention_days"),
  ),
});

/** Each new part absent, valid, or with values its own rule rejects. */
const mixedPartsArb: fc.Arbitrary<Parts> = fc.record({
  limit: optional(mostly(validLimitArb, invalidLimitArb)),
  fetch: optional(mixedFetchArb),
  times: timesArb,
  stale: staleArb,
});

// ---- Building and reading configs ----

/** The synthetic fixture with the generated parts. */
function configOf(parts: Parts): JsonObject {
  const c = validConfig();
  setAt(c, "sync.times", [...parts.times]);
  setAt(c, "ingest.pending_stale_after_days", parts.stale);
  if (parts.limit !== undefined) setAt(c, "sync.max_fetches_per_day", parts.limit);
  if (parts.fetch !== undefined) setAt(c, "ingest.fetch", { ...parts.fetch });
  return c;
}

const parse = (parts: Parts): ConfigResult<InstanceConfig> => parseConfig(configOf(parts), FILE);

/** Paths of the parts that break their own rule, sorted: the only issues the SPEC allows. */
function invalidPaths(parts: Parts): string[] {
  const paths: string[] = [];
  if (parts.limit !== undefined && !isValidLimit(parts.limit))
    paths.push("sync.max_fetches_per_day");
  const { fetch } = parts;
  if (fetch !== undefined)
    for (const field of FIELDS)
      if (!isValidDays(field, fetch[field])) paths.push(`ingest.fetch.${field}`);
  return paths.sort();
}

/** The different paths that have an issue, sorted; empty when the config is ok. */
const issuePaths = (result: ConfigResult<InstanceConfig>): string[] =>
  result.ok ? [] : [...new Set(issuesOf(result).map((i) => i.path))].sort();

/** A shallow copy of `o` without `key`. */
const without = (o: object, key: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

// ---- Invariants ----

describe("FS10 property: in every ok config, each new part is absent or inside its bounds", () => {
  it("max_fetches_per_day is a safe integer ≥ 1; fetch has exactly its three fields, each in range", () => {
    const seen = { limit: 0, noLimit: 0, fetch: 0, noFetch: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        const { sync, ingest } = result.value;
        if ("max_fetches_per_day" in sync) {
          seen.limit += 1;
          expect(isValidLimit(sync.max_fetches_per_day)).toBe(true);
        } else seen.noLimit += 1;
        if ("fetch" in ingest) {
          seen.fetch += 1;
          const fetch = ingest.fetch as Record<string, unknown>;
          expect(Object.keys(fetch).sort()).toEqual([...FIELDS].sort());
          for (const field of FIELDS)
            expect(isValidDays(field, fetch[field]), `${field}: ${String(fetch[field])}`).toBe(
              true,
            );
        } else seen.noFetch += 1;
      }),
    );
    // The property must not pass because one kind of config never occurred.
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

describe("FS10 property: a day count from −10 to 5000 is accepted exactly inside its bounds", () => {
  for (const field of FIELDS) {
    it(`${field}: ok inside ${String(MIN[field])}–${String(MAX_DAYS)}, else exactly one issue, at that field`, () => {
      const nArb = fc.oneof(
        fc.integer({ min: -10, max: 5000 }),
        fc.constantFrom(-1, 0, 1, MAX_DAYS - 1, MAX_DAYS, MAX_DAYS + 1),
      );
      fc.assert(
        fc.property(validPartsArb, validFetchArb, nArb, (parts, fetch, n) => {
          const result = parse({ ...parts, fetch: { ...fetch, [field]: n } });
          if (n >= MIN[field] && n <= MAX_DAYS) {
            valueOf(result);
          } else {
            expect(issuesOf(result).map(({ kind, path }) => ({ kind, path }))).toEqual([
              { kind: "invalid-schema", path: `ingest.fetch.${field}` },
            ]);
          }
        }),
      );
    });
  }
});

describe("FS10 property: the new fields are returned exactly as in the input", () => {
  it("present with the same value, or absent", () => {
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { sync, ingest } = valueOf(parse(parts));
        expect("max_fetches_per_day" in sync).toBe(parts.limit !== undefined);
        expect(sync.max_fetches_per_day).toBe(parts.limit);
        expect("fetch" in ingest).toBe(parts.fetch !== undefined);
        expect(ingest.fetch).toEqual(parts.fetch);
      }),
    );
  });
});

describe("FS10 property: removing a new part from a valid config changes nothing else", () => {
  it("without sync.max_fetches_per_day the config is valid, and only that key is gone", () => {
    fc.assert(
      fc.property(validPartsArb, validLimitArb, (parts, limit) => {
        const before = valueOf(parse({ ...parts, limit }));
        const after = valueOf(parse({ ...parts, limit: undefined }));
        expect(after).toStrictEqual({
          ...before,
          sync: without(before.sync, "max_fetches_per_day"),
        });
      }),
    );
  });

  it("without ingest.fetch the config is valid, and only that key is gone", () => {
    fc.assert(
      fc.property(validPartsArb, validFetchArb, (parts, fetch) => {
        const before = valueOf(parse({ ...parts, fetch }));
        const after = valueOf(parse({ ...parts, fetch: undefined }));
        expect(after).toStrictEqual({ ...before, ingest: without(before.ingest, "fetch") });
      }),
    );
  });
});

describe("FS10 property: validity does not depend on how the values relate to each other", () => {
  /** A replacement for one part or field by another value that is valid by its own rule. */
  type Change = (parts: Parts) => Parts;
  const daysChangeArb = (field: Field): fc.Arbitrary<Change> =>
    validDaysArb(field).map((n) => (parts) => {
      const { fetch } = parts;
      // Only a value that is valid already is changed; an invalid one keeps its issue.
      if (fetch === undefined || !isValidDays(field, fetch[field])) return parts;
      return { ...parts, fetch: { ...fetch, [field]: n } };
    });
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    validLimitArb.map(
      (limit): Change =>
        (parts) =>
          isValidLimit(parts.limit) ? { ...parts, limit } : parts,
    ),
    daysChangeArb("overlap_days"),
    daysChangeArb("first_fetch_days"),
    daysChangeArb("raw_retention_days"),
    timesArb.map(
      (times): Change =>
        (parts) => ({ ...parts, times }),
    ),
    staleArb.map(
      (stale): Change =>
        (parts) => ({ ...parts, stale }),
    ),
  );

  it("the issues are exactly the parts that break their own rule, before and after changing a valid value", () => {
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const expected = invalidPaths(parts);
        expect(issuePaths(parse(parts))).toEqual(expected);
        expect(issuePaths(parse(change(parts)))).toEqual(expected);
      }),
    );
  });
});
