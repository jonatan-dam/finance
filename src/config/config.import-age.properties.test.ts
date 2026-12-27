// T106 config, criterion MA10: property-test invariants for the number of days without an import
// (src/config/SPEC.md § Invariants › Property-test invariants (T106)). The generators cover
// `alerts.import_max_age_days` absent, valid and invalid, and integers inside, at and outside both bounds.
// Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, setAt } from "../../tests/helpers/json.js";
// The import also fixes the fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const AGE = "alerts.import_max_age_days";

// ---- Reference rule (SPEC § Validation rules (T106)) ----

/** Technical range bounds and the app's default (not rates, limits or tax values). */
const MIN_AGE = 1;
const MAX_AGE = 3650;
const DEFAULT_AGE = 3;

const isAge = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= MIN_AGE && x <= MAX_AGE;

// ---- Generators ----

type Fetch = {
  readonly overlap_days: number;
  readonly first_fetch_days: number;
  readonly raw_retention_days: number;
};

/** The generated parts of a config. All but `age` are always valid by their own rules. */
type Parts = {
  /** `alerts.import_max_age_days`; undefined is an absent field. */
  readonly age: Json | undefined;
  /** `alerts.consent_warn_days`: different integers ≥ 1. */
  readonly warn: readonly number[];
  /** `ingest.fetch`; undefined is an absent section. */
  readonly fetch: Fetch | undefined;
};

/** Integers from 1 to 3650; both ends and small numbers are common. */
const ageArb = fc.oneof(
  fc.constantFrom(MIN_AGE, MIN_AGE + 1, DEFAULT_AGE, MAX_AGE - 1, MAX_AGE),
  fc.integer({ min: MIN_AGE, max: 30 }),
  fc.integer({ min: MIN_AGE, max: MAX_AGE }),
);
const validAgeArb: fc.Arbitrary<number | undefined> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 4, arbitrary: ageArb },
);
/** Any JSON value that is not an integer from 1 to 3650; values close to a valid one are common. */
const invalidAgeArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.constantFrom<Json[]>(MIN_AGE - 1, MAX_AGE + 1, -0, -1, 0.5, 1.5, 3650.5, MAX + 1),
    fc.integer({ min: -MAX, max: MIN_AGE - 1 }),
    fc.integer({ min: MAX_AGE + 1, max: MAX }),
    fc.constantFrom<Json[]>(null, true, false, "", "null", [], {}, [null]),
    ageArb.map((age) => age + 0.5),
    ageArb.map(String),
    ageArb.map((age) => [age]),
    ageArb.map((age) => ({ age })),
  )
  .filter((value) => !isAge(value));

/** One to five different numbers of days before a consent ends. */
const warnArb = fc.uniqueArray(
  fc.oneof(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 5000 })),
  { minLength: 1, maxLength: 5 },
);
const fetchArb: fc.Arbitrary<Fetch> = fc.record({
  overlap_days: fc.integer({ min: 0, max: 3650 }),
  first_fetch_days: fc.integer({ min: 1, max: 3650 }),
  raw_retention_days: fc.integer({ min: 1, max: 3650 }),
});
const optionalFetchArb = fc.option(fetchArb, { nil: undefined, freq: 3 });

/** The other day counts are drawn on their own, or made equal to a valid age, which is rare by chance. */
const partsArb = <A extends Json | undefined>(ages: fc.Arbitrary<A>) =>
  fc
    .record({
      age: ages,
      warn: warnArb,
      fetch: optionalFetchArb,
      equal: fc.constantFrom("neither", "neither", "warn", "fetch"),
    })
    .map(({ age, warn, fetch, equal }): Parts & { readonly age: A } => {
      if (!isAge(age) || equal === "neither") return { age, warn, fetch };
      if (equal === "warn") return { age, warn: [age], fetch };
      return {
        age,
        warn,
        fetch: { overlap_days: age, first_fetch_days: age, raw_retention_days: age },
      };
    });

/** The field absent or valid. */
const validPartsArb = partsArb(validAgeArb);
/** The field absent, valid or invalid. */
const mixedPartsArb = partsArb<Json | undefined>(
  fc.oneof({ weight: 2, arbitrary: validAgeArb }, { weight: 1, arbitrary: invalidAgeArb }),
);

// ---- Building and reading configs ----

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "alerts.consent_warn_days", [...parts.warn]);
  if (parts.fetch !== undefined) setAt(c, "ingest.fetch", { ...parts.fetch });
  if (parts.age !== undefined) setAt(c, AGE, structuredClone(parts.age));
  return parseConfig(c, FILE);
}

type Found = { readonly kind: string; readonly path: string };
const REJECTED_AT_AGE: readonly Found[] = [{ kind: "invalid-schema", path: AGE }];

/** The only issues that the SPEC allows for these parts. */
const expectedIssues = ({ age }: Parts): readonly Found[] =>
  age === undefined || isAge(age) ? [] : REJECTED_AT_AGE;

/** Kind and path of every issue; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): Found[] =>
  result.ok ? [] : issuesOf(result).map(({ kind, path }) => ({ kind, path }));

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("MA10 property: in every ok config, alerts has import_max_age_days, an integer from 1 to 3650", () => {
  it("the key is present and its value is in range", () => {
    const seen = { absent: 0, present: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        seen[parts.age === undefined ? "absent" : "present"] += 1;
        const { alerts } = result.value;
        expect("import_max_age_days" in alerts).toBe(true);
        const value: unknown = alerts.import_max_age_days;
        expect(isAge(value), String(value)).toBe(true);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MA10 property: the returned value is the one in the input, and 3 when the input has none", () => {
  it("present with the same value, or 3", () => {
    const seen = { absent: 0, min: 0, between: 0, max: 0 };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { age } = parts;
        if (age === undefined) seen.absent += 1;
        else if (age === MIN_AGE) seen.min += 1;
        else if (age === MAX_AGE) seen.max += 1;
        else seen.between += 1;
        const { alerts } = valueOf(parse(parts));
        expect(alerts.import_max_age_days).toBe(age ?? DEFAULT_AGE);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MA10 property: an integer from −100 to 3750 is accepted exactly from 1 to 3650", () => {
  it("ok inside the bounds, else exactly one issue, at the field", () => {
    const seen = { below: 0, justBelow: 0, min: 0, between: 0, max: 0, justAbove: 0, above: 0 };
    const kindOf = (n: number): keyof typeof seen => {
      if (n < MIN_AGE) return n === MIN_AGE - 1 ? "justBelow" : "below";
      if (n > MAX_AGE) return n === MAX_AGE + 1 ? "justAbove" : "above";
      if (n === MIN_AGE) return "min";
      return n === MAX_AGE ? "max" : "between";
    };
    const nArb = fc.oneof(
      fc.integer({ min: -100, max: 3750 }),
      fc.integer({ min: -100, max: MIN_AGE - 1 }),
      fc.integer({ min: MAX_AGE + 1, max: 3750 }),
      fc.constantFrom(MIN_AGE - 1, MIN_AGE, MAX_AGE, MAX_AGE + 1),
    );
    fc.assert(
      fc.property(partsArb(nArb), (parts) => {
        const n = parts.age;
        seen[kindOf(n)] += 1;
        const inRange = n >= MIN_AGE && n <= MAX_AGE;
        expect(foundIssues(parse(parts))).toEqual(inRange ? [] : REJECTED_AT_AGE);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MA10 property: any JSON value but an integer from 1 to 3650 is rejected at the field", () => {
  it("exactly one issue, at the field", () => {
    const seen = {
      null: 0,
      boolean: 0,
      string: 0,
      list: 0,
      object: 0,
      fraction: 0,
      tooSmall: 0,
      tooLarge: 0,
    };
    const kindOf = (value: Json): keyof typeof seen => {
      if (value === null) return "null";
      if (Array.isArray(value)) return "list";
      if (typeof value === "boolean") return "boolean";
      if (typeof value === "string") return "string";
      if (typeof value === "object") return "object";
      if (!Number.isInteger(value)) return "fraction";
      return value < MIN_AGE ? "tooSmall" : "tooLarge";
    };
    fc.assert(
      fc.property(partsArb(invalidAgeArb), (parts) => {
        seen[kindOf(parts.age)] += 1;
        expect(foundIssues(parse(parts))).toEqual(REJECTED_AT_AGE);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MA10 property: removing the field from a valid config changes only its value, to 3", () => {
  it("the config stays valid, and the rest of the returned config is the same", () => {
    const seen = { default: 0, other: 0 };
    fc.assert(
      fc.property(partsArb(ageArb), (parts) => {
        seen[parts.age === DEFAULT_AGE ? "default" : "other"] += 1;
        const before = valueOf(parse(parts));
        const after = valueOf(parse({ ...parts, age: undefined }));
        expect(after).toStrictEqual({
          ...before,
          alerts: { ...before.alerts, import_max_age_days: DEFAULT_AGE },
        });
      }),
    );
    expectAllSeen(seen);
  });
});

describe("MA10 property: validity does not depend on how the field relates to the other day counts", () => {
  /** Another valid value for the field, for `consent_warn_days` or for `ingest.fetch`. */
  type Change = Partial<Parts>;
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    ageArb.map((age): Change => ({ age })),
    warnArb.map((warn): Change => ({ warn })),
    fetchArb.map((fetch): Change => ({ fetch })),
  );

  it("the only issue is that of the field's own rule, before and after changing one valid value", () => {
    const seen = {
      belowAWarnDay: 0,
      equalToAWarnDay: 0,
      aboveAWarnDay: 0,
      belowAFetchDay: 0,
      equalToAFetchDay: 0,
      aboveAFetchDay: 0,
      ageChanged: 0,
      invalidKept: 0,
    };
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const expected = expectedIssues(parts);
        // Only a valid or absent age is changed; an invalid one keeps its issue.
        const ageIsInvalid = expected.length > 0;
        const changed: Parts = ageIsInvalid && "age" in change ? parts : { ...parts, ...change };
        if (ageIsInvalid) seen.invalidKept += 1;
        else if ("age" in change) seen.ageChanged += 1;
        for (const { age, warn, fetch } of [parts, changed]) {
          if (!isAge(age)) continue;
          const fetchDays = fetch === undefined ? [] : Object.values(fetch);
          if (warn.some((n) => age < n)) seen.belowAWarnDay += 1;
          if (warn.includes(age)) seen.equalToAWarnDay += 1;
          if (warn.some((n) => age > n)) seen.aboveAWarnDay += 1;
          if (fetchDays.some((n) => age < n)) seen.belowAFetchDay += 1;
          if (fetchDays.includes(age)) seen.equalToAFetchDay += 1;
          if (fetchDays.some((n) => age > n)) seen.aboveAFetchDay += 1;
        }
        expect(foundIssues(parse(parts))).toEqual(expected);
        expect(foundIssues(parse(changed))).toEqual(expected);
      }),
    );
    expectAllSeen(seen);
  });
});
