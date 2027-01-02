// T207 config, criterion TJ12: property-test invariants for the amounts for the tax projection and the own
// share of loan interest (src/config/SPEC.md § Invariants › Property-test invariants (T207)). The generators
// cover the object absent, null, valid and with one invalid field; each amount null, 0, other valid amounts up
// to the largest safe integer, and invalid values; and, for each of the two loans, the share absent, null, from
// 0 to 100 with up to 18 decimals, above 100, and other invalid values. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// The import also fixes the fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  decimalToRational,
  formatScaled,
  isValidMoneyValue,
  MAX,
  unwrap,
} from "../../tests/helpers/money.js";
import { compareRates, parsePercent, parseRate, rateEquals } from "../core/index.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const AMOUNTS = ["monthly_wages_ore", "holiday_month_wages_ore", "holiday_pay_base_ore"] as const;
const FIELDS = ["as_of", ...AMOUNTS] as const;
type Amount = (typeof AMOUNTS)[number];
type FieldName = (typeof FIELDS)[number];
const fieldPath = (field: FieldName) => `tax.projection.${field}`;
const sharePath = (index: number) => `loans[${String(index)}].own_interest_percent`;

// ---- Reference rules (SPEC § Validation rules (T207)) ----

/** A core Money that is not negative. */
const isAmount = (x: unknown): x is number => isValidMoneyValue(x) && (x as number) >= 0;

function daysIn(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** A valid calendar date `YYYY-MM-DD`. */
function isDate(x: unknown): x is string {
  const m = typeof x === "string" ? /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(x) : null;
  if (m === null) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return month >= 1 && month <= 12 && day >= 1 && day <= daysIn(year, month);
}

/** A decimal string in percent from 0 to 100, both included, with at most 18 decimals. */
function isShare(x: unknown): x is string {
  if (typeof x !== "string" || !/^[0-9]+(\.[0-9]{1,18})?$/.test(x)) return false;
  const { num, den } = decimalToRational(x);
  return num <= 100n * den;
}

const isValidField = (field: FieldName, value: unknown) =>
  field === "as_of" ? isDate(value) : value === null || isAmount(value);

// ---- Generated parts of a config ----

/** A value of the input; undefined is an absent key. */
type Input = Json | undefined;
/** `tax.projection` with any of its four keys; undefined is an absent key. */
type Projection = { readonly [F in FieldName]: Input };

type Parts = {
  /** `tax.projection`; undefined is an absent key. */
  readonly projection: Projection | null | undefined;
  /** `own_interest_percent` of loans[0]. */
  readonly first: Input;
  /** `own_interest_percent` of loans[1]. */
  readonly second: Input;
  /** `tax.income_year`; always valid. */
  readonly year: number;
  /** `tax.expected_interest_ore`; always valid. */
  readonly interest: number | null;
};

// ---- Generators ----

/** Amounts from 0 to the largest safe integer; both ends and small amounts are common. */
const amountArb = fc.oneof(
  fc.constantFrom(0, 1, MAX),
  fc.integer({ min: 0, max: 5000 }),
  fc.integer({ min: 0, max: MAX }),
);
const amountOrNullArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 4, arbitrary: amountArb },
);
/** Any JSON value but null that is not an amount; values close to a valid one are common. */
const invalidAmountArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.integer({ min: -MAX, max: -1 }),
    fc.constantFrom<Json[]>(-1, -0, 0.5, 2500.5, -0.5, MAX + 1, "", "0", "null", true, false),
    fc.constantFrom<Json[]>([], {}, [null]),
    amountArb.map(String),
    amountArb.map((amount) => [amount]),
    amountArb.map((amount) => ({ amount })),
  )
  .filter((value) => value !== null && !isAmount(value));

const dateText = (year: number, month: number, day: number) =>
  [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");
const yearArb = fc.oneof(
  fc.integer({ min: 1990, max: 2110 }),
  fc.constantFrom(1900, 2000, 2028, 2100),
  fc.integer({ min: 1, max: 9999 }),
);
/** Valid dates; the last day of a month is common. */
const dateArb = fc
  .tuple(yearArb, fc.integer({ min: 1, max: 12 }), fc.integer({ min: 1, max: 31 }))
  .map(([year, month, day]) => dateText(year, month, Math.min(day, daysIn(year, month))));
/** JSON values that are not a valid date: days that do not exist, other forms and other kinds. */
const invalidDateArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc
      .tuple(yearArb, fc.integer({ min: 0, max: 13 }), fc.integer({ min: 0, max: 32 }))
      .map(([year, month, day]): Json => dateText(year, month, day)),
    yearArb.map((year) => dateText(year, 2, daysIn(year, 2) + 1)),
    dateArb.map((date) => `${date}T00:00:00Z`),
    dateArb.map((date) => ` ${date}`),
    dateArb.map((date) => `${date}\n`),
    dateArb.map((date) => date.replaceAll("-", "")),
    dateArb.map((date) => [date]),
    fc.constantFrom<Json[]>(null, "", true, 20300115, {}),
    fc.jsonValue().map((value) => value as Json),
  )
  .filter((value) => !isDate(value));

/** A decimal string of `whole` and the decimals `digits`; no decimals for an empty `digits`. */
const decimal = (whole: number, digits: string) =>
  digits === "" ? String(whole) : `${String(whole)}.${digits}`;
/** 0 to 18 decimals. */
const decimalsArb = fc.oneof(
  fc.constant(""),
  fc.stringMatching(/^[0-9]{1,18}$/),
  fc.stringMatching(/^[0-9]{18}$/),
);
/** Percent strings from 0 to 100 with up to 18 decimals; both ends are common. */
const shareArb = fc.oneof(
  { weight: 3, arbitrary: fc.tuple(fc.integer({ min: 0, max: 99 }), decimalsArb) },
  { weight: 1, arbitrary: fc.constantFrom(0, 100).map((whole) => [whole, ""] as const) },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.constantFrom(0, 100), fc.integer({ min: 1, max: 18 }))
      .map(([whole, n]) => [whole, "0".repeat(n)] as const),
  },
  { weight: 1, arbitrary: fc.constant([99, "9".repeat(18)] as const) },
);
const shareTextArb = shareArb.map(([whole, digits]) => decimal(whole, digits));
/** Percent strings above 100, also by the smallest step of 18 decimals. */
const aboveHundredArb = fc
  .oneof(
    fc.constant(`100.${"0".repeat(17)}1`),
    fc.constantFrom("100.01", "101"),
    fc.tuple(fc.integer({ min: 100, max: 100_000 }), decimalsArb).map(([w, d]) => decimal(w, d)),
  )
  .filter((value) => !isShare(value));
/** Strings that are not a percent string from 0 to 100 for another reason than the size. */
const badTextArb = fc
  .oneof(
    shareTextArb.map((share) => `-${share}`),
    shareTextArb.map((share) => `+${share}`),
    shareTextArb.map((share) => `${share}%`),
    shareTextArb.map((share) => ` ${share}`),
    shareTextArb.map((share) => `${share}\n`),
    fc.integer({ min: 0, max: 99 }).map((whole) => `${String(whole)}.`),
    fc.stringMatching(/^0\.[0-9]{19,22}$/),
    fc.constantFrom("", "abc", "1e1", ".5", "50,5", "null"),
    fc.string(),
  )
  .filter((value) => !/^[0-9]+(\.[0-9]{1,18})?$/.test(value));
/** JSON values that are neither null nor a string. */
const notTextArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.integer({ min: 0, max: 100 }),
    fc.constantFrom<Json[]>(0, -0, 0.5, 100.5, true, false, [], {}, ["50"]),
    shareTextArb.map((share) => [share]),
    shareTextArb.map((share) => ({ share })),
  )
  .filter((value) => value !== null && typeof value !== "string");

const validShareArb: fc.Arbitrary<Input> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 3, arbitrary: shareTextArb },
);
const anyShareArb: fc.Arbitrary<Input> = fc.oneof(
  { weight: 9, arbitrary: validShareArb },
  { weight: 1, arbitrary: aboveHundredArb },
  { weight: 1, arbitrary: badTextArb },
  { weight: 1, arbitrary: notTextArb },
);

/** Plain objects, as JSON gives them, so that toStrictEqual can compare them with the returned ones. */
const validObjectArb: fc.Arbitrary<Projection> = fc.record(
  {
    as_of: dateArb,
    monthly_wages_ore: amountOrNullArb,
    holiday_month_wages_ore: amountOrNullArb,
    holiday_pay_base_ore: amountOrNullArb,
  },
  { noNullPrototype: true },
);
/** An object with one field that is missing or has an invalid value. */
const oneInvalidFieldArb: fc.Arbitrary<Projection> = fc
  .record({
    object: validObjectArb,
    field: fc.constantFrom(...FIELDS),
    missing: fc.integer({ min: 0, max: 4 }).map((n) => n === 0),
    date: invalidDateArb,
    amount: invalidAmountArb,
  })
  .map(({ object, field, missing, date, amount }) => ({
    ...object,
    [field]: missing ? undefined : field === "as_of" ? date : amount,
  }));
const validProjectionArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 3, arbitrary: validObjectArb },
);

const incomeYearArb = fc.integer({ min: 2000, max: 2100 });
const partsArb = <P extends Projection | null | undefined>(
  projection: fc.Arbitrary<P>,
  share: fc.Arbitrary<Input>,
) =>
  fc.record({
    projection,
    first: share,
    second: share,
    year: incomeYearArb,
    interest: amountOrNullArb,
  });
/** Every new field absent or valid. */
const validPartsArb = partsArb(validProjectionArb, validShareArb);
/** The object present and valid, and each share absent or valid. */
const withObjectArb = partsArb(validObjectArb, validShareArb);
/** The object absent, valid or with one invalid field, and each share absent, valid or invalid. */
const mixedPartsArb = partsArb(
  fc.oneof(
    { weight: 4, arbitrary: validProjectionArb },
    { weight: 1, arbitrary: oneInvalidFieldArb },
  ),
  anyShareArb,
);
const indexArb = fc.constantFrom<(0 | 1)[]>(0, 1);

// ---- Building and reading configs ----

/** `parts` with the share of loans[index] replaced. */
const withShare = (parts: Parts, index: 0 | 1, value: Input): Parts =>
  index === 0 ? { ...parts, first: value } : { ...parts, second: value };

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "tax.income_year", parts.year);
  setAt(c, "tax.expected_interest_ore", parts.interest);
  const { projection } = parts;
  if (projection === null) setAt(c, "tax.projection", null);
  else if (projection !== undefined) {
    const object: JsonObject = {};
    for (const field of FIELDS) {
      const value = projection[field];
      if (value !== undefined) object[field] = structuredClone(value);
    }
    setAt(c, "tax.projection", object);
  }
  for (const [index, value] of [parts.first, parts.second].entries())
    if (value !== undefined) setAt(c, sharePath(index), structuredClone(value));
  return parseConfig(c, FILE);
}

/** Every issue as "kind path", sorted; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): string[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => `${kind} ${path}`)
        .sort();

/** The only issues that the SPEC allows for these parts, as foundIssues gives them. */
function expectedIssues({ projection, first, second }: Parts): string[] {
  const fields =
    projection === null || projection === undefined
      ? []
      : FIELDS.filter((field) => !isValidField(field, projection[field])).map(fieldPath);
  const shares = [first, second].flatMap((value, index) =>
    value === undefined || value === null || isShare(value) ? [] : [sharePath(index)],
  );
  return [...fields, ...shares].map((path) => `invalid-schema ${path}`).sort();
}

/** Counts the kinds of cases that a property has seen; every kind named at the start must occur. */
function counter(...kinds: string[]) {
  const seen = new Map(kinds.map((kind) => [kind, 0]));
  return {
    count(kind: string): void {
      const n = seen.get(kind);
      if (n === undefined) throw new Error(`test bug: unknown kind of case "${kind}"`);
      seen.set(kind, n + 1);
    },
    expectAllSeen(): void {
      for (const [kind, n] of seen) expect(n, kind).toBeGreaterThan(0);
    },
  };
}

const onEachLoan = (...kinds: string[]) =>
  [0, 1].flatMap((index) => kinds.map((kind) => `${kind} on loans[${String(index)}]`));
const onEachAmount = (...kinds: string[]) =>
  AMOUNTS.flatMap((field) => kinds.map((kind) => `${kind} in ${field}`));

/** The kind of a JSON value that is not a valid one, for the counters. */
function kindOfJson(value: Json): string {
  if (typeof value === "number") {
    if (Object.is(value, -0)) return "minus zero";
    if (!Number.isInteger(value)) return "fraction";
    if (!Number.isSafeInteger(value)) return "unsafe integer";
    return value < 0 ? "negative integer" : "integer";
  }
  if (value === null) return "null";
  return Array.isArray(value) ? "list" : typeof value;
}

// ---- Invariants ----

describe("TJ12 property: in every ok config, tax has the key projection, null or exactly the four valid fields", () => {
  it("as_of is a valid date, and each amount is null or a safe integer ≥ 0 and not -0", () => {
    const seen = counter("rejected", "null", "object");
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.count("rejected");
          return;
        }
        const { tax } = result.value;
        expect("projection" in tax).toBe(true);
        const projection: unknown = tax.projection;
        if (projection === null) {
          seen.count("null");
          return;
        }
        seen.count("object");
        expect(Object.keys(projection as object).sort()).toEqual([...FIELDS].sort());
        for (const [field, value] of Object.entries(projection as Record<FieldName, unknown>))
          expect(isValidField(field as FieldName, value), field).toBe(true);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: in every ok config, each loan has the key own_interest_percent, null or a Rate from 0 to 1", () => {
  it("the key is present on both loans, and a share is at least 0 and at most 1", () => {
    const ZERO = unwrap(parseRate("0"));
    const ONE = unwrap(parseRate("1"));
    const seen = counter("rejected", ...onEachLoan("null", "zero", "inside", "one"));
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.count("rejected");
          return;
        }
        const { loans } = result.value;
        expect(loans).toHaveLength(2);
        for (const [index, loan] of loans.entries()) {
          expect("own_interest_percent" in loan).toBe(true);
          const share = loans[index]?.own_interest_percent;
          if (share === undefined) throw new Error("the share is undefined, not null");
          const on = `on loans[${String(index)}]`;
          if (share === null) {
            seen.count(`null ${on}`);
            continue;
          }
          // compareRates throws for a value that is not a Rate.
          const low = compareRates(share, ZERO);
          const high = compareRates(share, ONE);
          expect(low).toBeGreaterThanOrEqual(0);
          expect(high).toBeLessThanOrEqual(0);
          seen.count(`${low === 0 ? "zero" : high === 0 ? "one" : "inside"} ${on}`);
        }
      }),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: the returned values are those of the input, and null only for null or an absent field", () => {
  it("the object and its amounts are returned unchanged", () => {
    const seen = counter(
      "absent",
      "null",
      "object",
      ...onEachAmount("null", "zero", "inside", "largest"),
    );
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { projection } = parts;
        const returned = valueOf(parse(parts)).tax.projection;
        if (projection === null || projection === undefined) {
          seen.count(projection === null ? "null" : "absent");
          expect(returned).toBeNull();
          return;
        }
        seen.count("object");
        for (const field of AMOUNTS) {
          const value = projection[field];
          const kind =
            value === null ? "null" : value === 0 ? "zero" : value === MAX ? "largest" : "inside";
          seen.count(`${kind} in ${field}`);
        }
        expect(returned).toStrictEqual(projection);
      }),
    );
    seen.expectAllSeen();
  });

  it("each share equals parsePercent of its own input", () => {
    const seen = counter(
      ...onEachLoan("absent", "null", "zero", "hundred", "18 decimals", "other"),
      "two shares",
    );
    const kindOf = (value: string) => {
      const { num, den } = decimalToRational(value);
      if (num === 0n) return "zero";
      if (num === 100n * den) return "hundred";
      return den === 10n ** 18n ? "18 decimals" : "other";
    };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { loans } = valueOf(parse(parts));
        expect(loans).toHaveLength(2);
        const inputs = [parts.first, parts.second];
        if (inputs.every(isShare) && inputs[0] !== inputs[1]) seen.count("two shares");
        for (const [index, input] of inputs.entries()) {
          const on = `on loans[${String(index)}]`;
          const share = loans[index]?.own_interest_percent;
          if (!isShare(input)) {
            seen.count(`${input === null ? "null" : "absent"} ${on}`);
            expect(share).toBeNull();
            continue;
          }
          seen.count(`${kindOf(input)} ${on}`);
          if (share === null || share === undefined)
            throw new Error(`no share returned for ${input}`);
          expect(rateEquals(share, unwrap(parsePercent(input))), input).toBe(true);
        }
      }),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: any JSON value but null and a Money ≥ 0, as one of the amounts, gives exactly one issue", () => {
  it("one invalid-schema issue, at that field", () => {
    const seen = counter(
      ...AMOUNTS,
      "minus zero",
      "negative integer",
      "fraction",
      "unsafe integer",
      "string",
      "boolean",
      "list",
      "object",
    );
    fc.assert(
      fc.property(
        withObjectArb,
        fc.constantFrom(...AMOUNTS),
        invalidAmountArb,
        (parts, field, value) => {
          seen.count(field);
          seen.count(kindOfJson(value));
          // The control: the same config without the value loads, so the value is the only problem.
          valueOf(parse(parts));
          const projection = { ...parts.projection, [field]: value };
          expect(foundIssues(parse({ ...parts, projection }))).toEqual([
            `invalid-schema ${fieldPath(field)}`,
          ]);
        },
      ),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: n hundredths of a percent, n from 0 to 20000, is a valid share exactly when n ≤ 10000", () => {
  it("above 10000 there is exactly one issue, at the field of that loan", () => {
    const hundredthsArb = fc.oneof(
      { weight: 1, arbitrary: fc.constantFrom(0, 9999, 10000, 10001, 20000) },
      { weight: 2, arbitrary: fc.integer({ min: 0, max: 20000 }) },
    );
    const seen = counter(...onEachLoan("0", "below 10000", "10000", "10001", "above 10001"));
    const kindOf = (n: number) => {
      if (n === 0 || n === 10000 || n === 10001) return String(n);
      return n < 10000 ? "below 10000" : "above 10001";
    };
    fc.assert(
      fc.property(validPartsArb, indexArb, hundredthsArb, (parts, index, n) => {
        seen.count(`${kindOf(n)} on loans[${String(index)}]`);
        const result = parse(withShare(parts, index, formatScaled(BigInt(n), 2)));
        expect(result.ok).toBe(n <= 10000);
        expect(foundIssues(result)).toEqual(
          n <= 10000 ? [] : [`invalid-schema ${sharePath(index)}`],
        );
      }),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: any JSON value but null and a string, as a loan's share, gives exactly one issue", () => {
  it("one invalid-schema issue, at the field of that loan", () => {
    const seen = counter(
      "loans[0]",
      "loans[1]",
      "integer",
      "fraction",
      "boolean",
      "list",
      "object",
    );
    const OTHER_NUMBERS = ["minus zero", "negative integer", "unsafe integer"];
    fc.assert(
      fc.property(validPartsArb, indexArb, notTextArb, (parts, index, value) => {
        seen.count(`loans[${String(index)}]`);
        const kind = kindOfJson(value);
        seen.count(OTHER_NUMBERS.includes(kind) ? "integer" : kind);
        // The control: the same config with a valid share there loads, so the value is the only problem.
        valueOf(parse(withShare(parts, index, "50")));
        expect(foundIssues(parse(withShare(parts, index, value)))).toEqual([
          `invalid-schema ${sharePath(index)}`,
        ]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: removing projection or a share from a valid config changes only that value, to null", () => {
  it("without projection the config is valid, and everything else is the same", () => {
    const seen = counter("null", "object");
    fc.assert(
      fc.property(partsArb(fc.oneof(fc.constant(null), validObjectArb), validShareArb), (parts) => {
        seen.count(parts.projection === null ? "null" : "object");
        const before = valueOf(parse(parts));
        const after = valueOf(parse({ ...parts, projection: undefined }));
        expect(before.tax.projection).toStrictEqual(parts.projection);
        expect(after).toStrictEqual({ ...before, tax: { ...before.tax, projection: null } });
      }),
    );
    seen.expectAllSeen();
  });

  it("without the share of one loan the config is valid, and everything else is the same", () => {
    const seen = counter(...onEachLoan("null", "share"));
    fc.assert(
      fc.property(
        validPartsArb,
        indexArb,
        fc.oneof(
          { weight: 1, arbitrary: fc.constant(null) },
          { weight: 3, arbitrary: shareTextArb },
        ),
        (parts, index, share) => {
          seen.count(`${share === null ? "null" : "share"} on loans[${String(index)}]`);
          const before = valueOf(parse(withShare(parts, index, share)));
          const after = valueOf(parse(withShare(parts, index, undefined)));
          expect(before.loans[index]?.own_interest_percent === null).toBe(share === null);
          expect(after).toStrictEqual({
            ...before,
            loans: before.loans.map((loan, i) =>
              i === index ? { ...loan, own_interest_percent: null } : loan,
            ),
          });
        },
      ),
    );
    seen.expectAllSeen();
  });
});

describe("TJ12 property: validity does not depend on how the new fields relate to each other or to the tax section", () => {
  type Target = FieldName | "projection" | "first" | "second" | "year" | "interest";
  /** One field, and two values that are both valid by its own rule. */
  type Change = { readonly target: Target; readonly values: readonly [Input, Input] };
  const pairOf = (target: Target, value: fc.Arbitrary<Input>): fc.Arbitrary<Change> =>
    fc.tuple(value, value).map((values) => ({ target, values }));
  const changeArb = fc.oneof(
    pairOf("as_of", dateArb),
    ...AMOUNTS.map((field: Amount) => pairOf(field, amountOrNullArb)),
    pairOf("first", validShareArb),
    pairOf("second", validShareArb),
    pairOf("year", incomeYearArb),
    pairOf("interest", amountOrNullArb),
    fc
      .tuple(validProjectionArb, validProjectionArb)
      .map((values) => ({ target: "projection", values }) as const),
  );
  type AnyChange = typeof changeArb extends fc.Arbitrary<infer C> ? C : never;
  const TARGETS = [...FIELDS, "projection", "first", "second", "year", "interest"];

  /** The object present, valid or with one invalid field, so that a field of it can be changed. */
  const objectPartsArb = partsArb(
    fc.oneof(
      { weight: 3, arbitrary: validObjectArb },
      { weight: 1, arbitrary: oneInvalidFieldArb },
    ),
    anyShareArb,
  );
  type ObjectParts = Parts & { readonly projection: Projection };

  const apply = (parts: ObjectParts, change: AnyChange, which: 0 | 1): Parts => {
    const { target } = change;
    const value = change.values[which];
    return (FIELDS as readonly string[]).includes(target)
      ? { ...parts, projection: { ...parts.projection, [target]: value } }
      : { ...parts, [target]: value };
  };

  it("changing one field to another value that is valid by its own rule adds or removes no issue", () => {
    const seen = counter("ok", "rejected", ...TARGETS);
    fc.assert(
      fc.property(objectPartsArb, changeArb, (parts, change) => {
        seen.count(change.target);
        const before = apply(parts, change, 0);
        const issues = expectedIssues(before);
        seen.count(issues.length === 0 ? "ok" : "rejected");
        expect(foundIssues(parse(before))).toEqual(issues);
        expect(foundIssues(parse(apply(parts, change, 1)))).toEqual(issues);
      }),
      { numRuns: 500 },
    );
    seen.expectAllSeen();
  });

  it("any relation between two amounts, two shares, or as_of and the income year is valid", () => {
    const relations = (name: string) => ["above", "equal", "below"].map((r) => `${name} ${r}`);
    const relation = (a: number | bigint, b: number | bigint) =>
      a === b ? "equal" : a > b ? "above" : "below";
    const seen = counter(
      ...relations("holiday month against ordinary month"),
      ...relations("holiday pay base against ordinary month"),
      ...relations("ordinary month against expected interest"),
      ...relations("year of as_of against income_year"),
      ...relations("sum of the shares against 100"),
    );
    /** An amount near `base`: below, equal or above. */
    const near = (base: number, step: number) => Math.min(MAX, Math.max(0, base + step));
    const stepArb = fc.constantFrom(-5000, -1, 0, 1, 5000);
    fc.assert(
      fc.property(
        incomeYearArb,
        amountArb,
        fc.tuple(stepArb, stepArb, stepArb),
        fc.integer({ min: -2, max: 2 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.boolean(),
        (year, monthly, steps, years, first, other, exact) => {
          const holidayMonth = near(monthly, steps[0]);
          const base = near(monthly, steps[1]);
          const interest = near(monthly, steps[2]);
          const second = exact ? 100 - first : other;
          const asOfYear = year + years;
          seen.count(`holiday month against ordinary month ${relation(holidayMonth, monthly)}`);
          seen.count(`holiday pay base against ordinary month ${relation(base, monthly)}`);
          seen.count(`ordinary month against expected interest ${relation(monthly, interest)}`);
          seen.count(`year of as_of against income_year ${relation(asOfYear, year)}`);
          seen.count(`sum of the shares against 100 ${relation(first + second, 100)}`);
          const projection = {
            as_of: dateText(asOfYear, 6, 15),
            monthly_wages_ore: monthly,
            holiday_month_wages_ore: holidayMonth,
            holiday_pay_base_ore: base,
          };
          const config = valueOf(
            parse({
              projection,
              first: String(first),
              second: String(second),
              year,
              interest,
            }),
          );
          expect(config.tax.projection).toStrictEqual(projection);
        },
      ),
    );
    seen.expectAllSeen();
  });
});
