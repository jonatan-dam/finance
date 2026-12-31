// T172 config, criterion OB12: property-test invariants for the option `planner_web.stored_baseline`
// (src/config/SPEC.md § Invariants › Property-test invariants (T172)). The generators cover the option
// absent, `{}`, valid and invalid, integers inside, at and outside both limits, and `planner_baseline`
// absent and present. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { foundIssues, SECTION, sectionP } from "../../tests/helpers/baseline-rules.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type Json, setAt } from "../../tests/helpers/json.js";
// The import also fixes the fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { MAX } from "../../tests/helpers/money.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const OPTION = "planner_web.stored_baseline";
const AGE = `${OPTION}.old_after_days`;
const issueAt = (path: string) => `invalid-schema at ${path}`;

// ---- Reference rule (SPEC § Validation rules (T172)) ----

/** Limits and default of the app (not rates, limits or tax values of a public source). */
const MIN_AGE = 1;
const MAX_AGE = 3650;
const DEFAULT_AGE = 45;

const inRange = (n: number) => n >= MIN_AGE && n <= MAX_AGE;
const isAge = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && inRange(x);

// ---- Generators ----

/** A valid option as written. */
type Option = { old_after_days?: number };

/** The parts of the config around the option; each is valid by its own rule. */
type Rest = {
  /** `planner_baseline`: absent, with `from` only, or `P` with another `from`. */
  readonly section: "absent" | "from only" | "P";
  readonly from: string;
  /** Whether `reconcile` is there when the section is absent; with the section it always is. */
  readonly reconcile: boolean;
  readonly months: number;
  /** `alerts.import_max_age_days`; undefined is an absent field. */
  readonly importAge: number | undefined;
  /** `planner_web` as in the fixture, with `access_link_file`, or with its required field only. */
  readonly web: "fixture" | "link" | "minimal";
};

/** Integers from 1 to 3650; both ends and small numbers are common. */
const ageArb = fc.oneof(
  fc.constantFrom(MIN_AGE, MIN_AGE + 1, DEFAULT_AGE, MAX_AGE - 1, MAX_AGE),
  fc.integer({ min: MIN_AGE, max: 60 }),
  fc.integer({ min: MIN_AGE, max: MAX_AGE }),
);
const optionArb: fc.Arbitrary<Option> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(null).map((): Option => ({})) },
  { weight: 3, arbitrary: ageArb.map((old_after_days): Option => ({ old_after_days })) },
);

/** Any JSON value that is not an integer; values close to a valid age are common. */
const noIntegerArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.constantFrom<Json[]>(null, true, false, "", "null", [], {}, [null], 0.5, 3650.5),
    ageArb.map((age) => age - 0.5),
    ageArb.map(String),
    ageArb.map((age) => [age]),
    ageArb.map((age) => ({ old_after_days: age })),
  )
  .filter((value) => !Number.isInteger(value));

/** Any JSON value that is no object, so also a list. */
const noObjectArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.constantFrom<Json[]>(null, true, false, "", "x", 0, 3, [], [{}]),
    ageArb,
    ageArb.map((age) => [{ old_after_days: age }]),
  )
  .filter((value) => typeof value !== "object" || value === null || Array.isArray(value));

/** An option with something wrong: no object, a wrong age or an unknown key. */
const invalidOptionArb: fc.Arbitrary<Json> = fc.oneof(
  noObjectArb,
  fc
    .oneof(noIntegerArb, fc.constantFrom(MIN_AGE - 1, MAX_AGE + 1))
    .map((age): Json => ({ old_after_days: age })),
  optionArb.map((option): Json => ({ ...option, note: "synthetic" })),
);
/** The option absent, valid or invalid. */
const mixedOptionArb: fc.Arbitrary<Json | undefined> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 3, arbitrary: optionArb.map((option): Json => ({ ...option })) },
  { weight: 2, arbitrary: invalidOptionArb },
);

const DAY_MS = 86_400_000;
const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const dateArb = fc.oneof(
  fc.constantFrom("0001-01-01", "2024-02-29", "2026-01-01", "9999-12-31"),
  fc
    .integer({ min: dayOf("0001-01-01"), max: dayOf("9999-12-31") })
    .map((day) => new Date(day * DAY_MS).toISOString().slice(0, 10)),
);
const monthsArb = fc.oneof(
  fc.constantFrom(1, 6, MAX),
  fc.integer({ min: 1, max: 120 }),
  fc.integer({ min: 1, max: MAX }),
);
const importAgeArb = fc.oneof(
  fc.constantFrom(1, 3650),
  fc.integer({ min: 1, max: 60 }),
  fc.integer({ min: 1, max: 3650 }),
);

const restArb = (...sections: [Rest["section"], ...Rest["section"][]]): fc.Arbitrary<Rest> =>
  fc.record({
    section: fc.constantFrom(...sections),
    from: dateArb,
    reconcile: fc.boolean(),
    months: monthsArb,
    importAge: fc.option(importAgeArb, { nil: undefined, freq: 2 }),
    web: fc.constantFrom("fixture" as const, "link" as const, "minimal" as const),
  });
const withSectionArb = restArb("from only", "P");
const anyRestArb = restArb("absent", "from only", "P");

// ---- Building and reading configs ----

/** Parses the synthetic fixture with the generated parts and the option; undefined is an absent option. */
function parse(rest: Rest, option: Json | undefined): ConfigResult<InstanceConfig> {
  const c = validConfig();
  if (rest.web === "link") setAt(c, "planner_web.access_link_file", "/run/example-app/access-link");
  if (rest.web === "minimal")
    setAt(c, "planner_web", { baseline_path_ref: getAt(c, "planner_web.baseline_path_ref") });
  if (rest.section !== "absent" || rest.reconcile)
    setAt(c, "reconcile", { transfer_match_days: 3 });
  if (rest.section === "from only") setAt(c, SECTION, { from: rest.from });
  if (rest.section === "P") setAt(c, SECTION, { ...sectionP(), from: rest.from });
  setAt(c, "planner.past_spending_months", rest.months);
  if (rest.importAge !== undefined) setAt(c, "alerts.import_max_age_days", rest.importAge);
  if (option !== undefined) setAt(c, OPTION, structuredClone(option));
  return parseConfig(c, "/synthetic/instance.json");
}

/** What config returns for a valid option. */
const returnedFor = (option: Option) => ({ old_after_days: option.old_after_days ?? DEFAULT_AGE });

/** The returned `planner_web`; every generated config has one. */
function plannerWebOf(config: InstanceConfig) {
  if (config.planner_web === undefined) throw new Error("expected a planner_web");
  return config.planner_web;
}

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("OB12 property: in every ok config the option is absent, or complete with the sections it needs", () => {
  it("it has exactly old_after_days, an integer from 1 to 3650, and planner_baseline, planner and reconcile are present", () => {
    const seen = { absent: 0, present: 0, rejected: 0, rejectedWithoutSection: 0 };
    fc.assert(
      fc.property(anyRestArb, mixedOptionArb, (rest, option) => {
        const result = parse(rest, option);
        if (!result.ok) {
          seen[rest.section === "absent" ? "rejectedWithoutSection" : "rejected"] += 1;
          return;
        }
        const config = result.value;
        const plannerWeb = plannerWebOf(config);
        if (!("stored_baseline" in plannerWeb)) {
          seen.absent += 1;
          return;
        }
        seen.present += 1;
        const returned = plannerWeb.stored_baseline;
        expect(Object.keys(returned)).toEqual(["old_after_days"]);
        expect(isAge(returned.old_after_days), String(returned.old_after_days)).toBe(true);
        expect(config.planner_baseline).toBeDefined();
        expect(config.planner).toBeDefined();
        expect(config.reconcile).toBeDefined();
      }),
    );
    expectAllSeen(seen);
  });
});

describe("OB12 property: the option is returned as written, with 45 for a missing age", () => {
  it("it is there exactly when the input has it, with the age of the input or 45", () => {
    const seen = { absent: 0, noAge: 0, min: 0, between: 0, max: 0 };
    fc.assert(
      fc.property(withSectionArb, fc.option(optionArb, { nil: undefined }), (rest, option) => {
        const age = option?.old_after_days;
        if (option === undefined) seen.absent += 1;
        else if (age === undefined) seen.noAge += 1;
        else if (age === MIN_AGE) seen.min += 1;
        else if (age === MAX_AGE) seen.max += 1;
        else seen.between += 1;
        const plannerWeb = plannerWebOf(valueOf(parse(rest, option)));
        expect("stored_baseline" in plannerWeb).toBe(option !== undefined);
        expect(plannerWeb.stored_baseline).toStrictEqual(
          option === undefined ? undefined : returnedFor(option),
        );
      }),
    );
    expectAllSeen(seen);
  });
});

describe("OB12 property: which ages are valid", () => {
  it("a safe integer is valid exactly from 1 to 3650, else there is exactly one issue, at the age", () => {
    const seen = { below: 0, zero: 0, min: 0, between: 0, max: 0, justAbove: 0, above: 0 };
    const kindOf = (n: number): keyof typeof seen => {
      if (n < MIN_AGE) return n === 0 ? "zero" : "below";
      if (n > MAX_AGE) return n === MAX_AGE + 1 ? "justAbove" : "above";
      if (n === MIN_AGE) return "min";
      return n === MAX_AGE ? "max" : "between";
    };
    const nArb = fc.oneof(
      fc.constantFrom(-MAX, MIN_AGE - 1, MIN_AGE, MAX_AGE, MAX_AGE + 1, MAX),
      ageArb,
      fc.integer({ min: -100, max: 3750 }),
      fc.integer({ min: -MAX, max: MAX }),
    );
    fc.assert(
      fc.property(withSectionArb, nArb, (rest, n) => {
        seen[kindOf(n)] += 1;
        const found = foundIssues(parse(rest, { old_after_days: n }));
        expect(found).toEqual(inRange(n) ? [] : [issueAt(AGE)]);
      }),
    );
    expectAllSeen(seen);
  });

  it("any JSON value that is not an integer gives exactly one issue, at the age", () => {
    const seen = { fraction: 0, string: 0, boolean: 0, null: 0, list: 0, object: 0 };
    const kindOf = (value: Json): keyof typeof seen => {
      if (value === null) return "null";
      if (Array.isArray(value)) return "list";
      if (typeof value === "number") return "fraction";
      return typeof value as "string" | "boolean" | "object";
    };
    fc.assert(
      fc.property(withSectionArb, noIntegerArb, (rest, value) => {
        seen[kindOf(value)] += 1;
        expect(foundIssues(parse(rest, { old_after_days: value }))).toEqual([issueAt(AGE)]);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("OB12 property: the option must be an object", () => {
  it("any JSON value that is no object gives exactly one issue, at the option", () => {
    const seen = { null: 0, list: 0, string: 0, number: 0, boolean: 0 };
    const kindOf = (value: Json): keyof typeof seen => {
      if (value === null) return "null";
      if (Array.isArray(value)) return "list";
      return typeof value as "string" | "number" | "boolean";
    };
    fc.assert(
      fc.property(withSectionArb, noObjectArb, (rest, value) => {
        seen[kindOf(value)] += 1;
        expect(foundIssues(parse(rest, value))).toEqual([issueAt(OPTION)]);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("OB12 property: the option and the section planner_baseline", () => {
  it("adding {} to a valid config without the option keeps it valid exactly when planner_baseline is present", () => {
    const seen = { withSection: 0, onlyReconcile: 0, neither: 0 };
    fc.assert(
      fc.property(anyRestArb, (rest) => {
        const absent = rest.section === "absent";
        if (!absent) seen.withSection += 1;
        else seen[rest.reconcile ? "onlyReconcile" : "neither"] += 1;
        expect(foundIssues(parse(rest, undefined))).toEqual([]);
        expect(foundIssues(parse(rest, {}))).toEqual(absent ? [issueAt(SECTION)] : []);
      }),
    );
    expectAllSeen(seen);
  });

  it("removing the option from a valid config keeps it valid and changes nothing else", () => {
    fc.assert(
      fc.property(withSectionArb, optionArb, (rest, option) => {
        const before = valueOf(parse(rest, option));
        const after = valueOf(parse(rest, undefined));
        expect("stored_baseline" in plannerWebOf(after)).toBe(false);
        expect(before).toStrictEqual({
          ...after,
          planner_web: { ...plannerWebOf(after), stored_baseline: returnedFor(option) },
        });
      }),
    );
  });

  it("removing planner_baseline from a valid config with the option gives exactly one issue, at planner_baseline", () => {
    const seen = { reconcileStays: 0, reconcileGoesToo: 0 };
    fc.assert(
      fc.property(withSectionArb, optionArb, (rest, option) => {
        expect(foundIssues(parse(rest, option))).toEqual([]);
        seen[rest.reconcile ? "reconcileStays" : "reconcileGoesToo"] += 1;
        const without = parse({ ...rest, section: "absent" }, option);
        expect(foundIssues(without)).toEqual([issueAt(SECTION)]);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("OB12 property: the age is not compared with other settings", () => {
  /** One setting with another value that is valid by its own rule. */
  type Change = Partial<Pick<Rest, "from" | "months" | "importAge">>;
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    dateArb.map((from): Change => ({ from })),
    monthsArb.map((months): Change => ({ months })),
    importAgeArb.map((importAge): Change => ({ importAge })),
  );

  it("another planner_baseline.from, past_spending_months or import_max_age_days adds or removes no issue", () => {
    const seen = { from: 0, months: 0, importAge: 0, valid: 0, invalid: 0 };
    fc.assert(
      fc.property(withSectionArb, mixedOptionArb, changeArb, (rest, option, change) => {
        for (const field of ["from", "months", "importAge"] as const)
          if (field in change) seen[field] += 1;
        const before = foundIssues(parse(rest, option));
        seen[before.length === 0 ? "valid" : "invalid"] += 1;
        expect(foundIssues(parse({ ...rest, ...change }, option))).toEqual(before);
      }),
    );
    expectAllSeen(seen);
  });
});
