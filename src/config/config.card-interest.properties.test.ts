// T099 config, criterion TI10: property-test invariants for the interest that the tax card counts on
// (src/config/SPEC.md § Invariants › Property-test invariants (T099)). The generators cover
// `tax.card_interest_ore` absent, null, 0, other valid amounts up to the largest safe integer, and invalid
// values. Every value is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, setAt } from "../../tests/helpers/json.js";
// The import also fixes the fast-check seed and run count (fc.configureGlobal).
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { isValidMoneyValue, MAX } from "../../tests/helpers/money.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const CARD = "tax.card_interest_ore";

// ---- Reference rule (SPEC § Validation rules (T099)) ----

/** A core Money that is not negative. */
const isAmount = (x: unknown): x is number => isValidMoneyValue(x) && (x as number) >= 0;

// ---- Generators ----

/** The generated parts of a config. All but `card` are always valid by their own rules. */
type Parts = {
  /** `tax.card_interest_ore`; undefined is an absent field. */
  readonly card: Json | undefined;
  /** `tax.expected_interest_ore`. */
  readonly expected: number | null;
  /** `tax.income_year`. */
  readonly year: number;
  /** `alerts.tax_card_gap_ore`. */
  readonly gap: number;
};

/** Amounts from 0 to the largest safe integer; both ends and small amounts are common. */
const amountArb = fc.oneof(
  fc.constantFrom(0, 1, MAX),
  fc.integer({ min: 0, max: 5000 }),
  fc.integer({ min: 0, max: MAX }),
);
const amountOrNullArb = fc.oneof(
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 3, arbitrary: amountArb },
);
const validCardArb: fc.Arbitrary<Json | undefined> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 4, arbitrary: amountOrNullArb },
);
/** Any JSON value that is neither null nor an amount; values close to a valid one are common. */
const invalidCardArb: fc.Arbitrary<Json> = fc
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

const yearArb = fc.integer({ min: 2000, max: 2100 });

/** The other amounts are drawn on their own, or made equal to a valid card amount, which is rare by chance. */
const partsArb = (card: fc.Arbitrary<Json | undefined>): fc.Arbitrary<Parts> =>
  fc
    .record({
      parts: fc.record({ card, expected: amountOrNullArb, year: yearArb, gap: amountArb }),
      equal: fc.constantFrom("neither", "neither", "expected", "gap"),
    })
    .map(({ parts, equal }) =>
      equal !== "neither" && isAmount(parts.card) ? { ...parts, [equal]: parts.card } : parts,
    );

/** The field absent or valid. */
const validPartsArb = partsArb(validCardArb);
/** The field absent, valid or invalid. */
const mixedPartsArb = partsArb(
  fc.oneof({ weight: 2, arbitrary: validCardArb }, { weight: 1, arbitrary: invalidCardArb }),
);

// ---- Building and reading configs ----

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "tax.expected_interest_ore", parts.expected);
  setAt(c, "tax.income_year", parts.year);
  setAt(c, "alerts.tax_card_gap_ore", parts.gap);
  if (parts.card !== undefined) setAt(c, CARD, structuredClone(parts.card));
  return parseConfig(c, FILE);
}

type Found = { readonly kind: string; readonly path: string };
const REJECTED_AT_CARD: readonly Found[] = [{ kind: "invalid-schema", path: CARD }];

/** The only issues that the SPEC allows for these parts. */
const expectedIssues = ({ card }: Parts): readonly Found[] =>
  card === undefined || card === null || isAmount(card) ? [] : REJECTED_AT_CARD;

/** Kind and path of every issue; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): Found[] =>
  result.ok ? [] : issuesOf(result).map(({ kind, path }) => ({ kind, path }));

/** A property must not pass because one kind of case never occurred. */
function expectAllSeen(seen: Readonly<Record<string, number>>): void {
  for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
}

// ---- Invariants ----

describe("TI10 property: in every ok config, tax has card_interest_ore, null or a safe integer ≥ 0", () => {
  it("the key is present and its value is null or an amount", () => {
    const seen = { null: 0, amount: 0, rejected: 0 };
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        if (!result.ok) {
          seen.rejected += 1;
          return;
        }
        const { tax } = result.value;
        expect("card_interest_ore" in tax).toBe(true);
        const value: unknown = tax.card_interest_ore;
        seen[value === null ? "null" : "amount"] += 1;
        expect(value === null || isAmount(value), String(value)).toBe(true);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("TI10 property: the returned value is the one in the input, and null when the input has none", () => {
  it("null only for an absent field or null, 0 only for 0, every other amount unchanged", () => {
    const seen = { absent: 0, null: 0, zero: 0, inside: 0, largest: 0 };
    const kindOf = (card: Json | undefined): keyof typeof seen => {
      if (card === undefined) return "absent";
      if (card === null) return "null";
      if (card === 0) return "zero";
      return card === MAX ? "largest" : "inside";
    };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        seen[kindOf(parts.card)] += 1;
        expect(valueOf(parse(parts)).tax.card_interest_ore).toBe(parts.card ?? null);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("TI10 property: any JSON value that is neither null nor an amount gives exactly one issue", () => {
  it(`one invalid-schema issue, at ${CARD}`, () => {
    const seen = {
      "minus zero": 0,
      "negative integer": 0,
      fraction: 0,
      "unsafe integer": 0,
      string: 0,
      boolean: 0,
      list: 0,
      object: 0,
    };
    const kindOf = (value: Json): keyof typeof seen => {
      if (typeof value === "number") {
        if (Object.is(value, -0)) return "minus zero";
        if (!Number.isInteger(value)) return "fraction";
        return Number.isSafeInteger(value) ? "negative integer" : "unsafe integer";
      }
      if (Array.isArray(value)) return "list";
      return typeof value as "string" | "boolean" | "object";
    };
    fc.assert(
      fc.property(validPartsArb, invalidCardArb, (parts, card) => {
        seen[kindOf(card)] += 1;
        expect(foundIssues(parse({ ...parts, card }))).toEqual(REJECTED_AT_CARD);
      }),
    );
    expectAllSeen(seen);
  });
});

describe("TI10 property: removing card_interest_ore from a valid config changes only that value, to null", () => {
  it("without the field the config is valid, and everything else is the same", () => {
    const seen = { null: 0, amount: 0 };
    fc.assert(
      fc.property(validPartsArb, amountOrNullArb, (parts, card) => {
        seen[card === null ? "null" : "amount"] += 1;
        const before = valueOf(parse({ ...parts, card }));
        const after = valueOf(parse({ ...parts, card: undefined }));
        expect(before.tax.card_interest_ore).toBe(card);
        expect(after).toStrictEqual({ ...before, tax: { ...before.tax, card_interest_ore: null } });
      }),
    );
    expectAllSeen(seen);
  });
});

describe("TI10 property: validity does not depend on how the amount relates to the other settings", () => {
  /** Replaces one of the other settings by another value that is valid by its own rule. */
  type Change = { readonly name: string; readonly to: Partial<Parts> };
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    amountOrNullArb.map((expected) => ({ name: "expected_interest_ore", to: { expected } })),
    yearArb.map((year) => ({ name: "income_year", to: { year } })),
    amountArb.map((gap) => ({ name: "tax_card_gap_ore", to: { gap } })),
  );

  it("the issues are exactly those of the field's own rule, before and after changing another setting", () => {
    const seen: Record<string, number> = {
      ok: 0,
      rejected: 0,
      expected_interest_ore: 0,
      income_year: 0,
      tax_card_gap_ore: 0,
      "amount without expected": 0,
      "expected without amount": 0,
      "above expected": 0,
      "equal to expected": 0,
      "below expected": 0,
      "above year": 0,
      "below year": 0,
      "above gap": 0,
      "equal to gap": 0,
      "below gap": 0,
    };
    const count = (name: string) => {
      seen[name] = (seen[name] ?? 0) + 1;
    };
    const relation = (a: number, b: number) => {
      if (a === b) return "equal to";
      return a > b ? "above" : "below";
    };
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const changed: Parts = { ...parts, ...change.to };
        const issues = expectedIssues(parts);
        count(issues.length === 0 ? "ok" : "rejected");
        if (JSON.stringify(changed) !== JSON.stringify(parts)) count(change.name);
        const { card, expected, year, gap } = parts;
        if (isAmount(card)) {
          count(
            expected === null ? "amount without expected" : `${relation(card, expected)} expected`,
          );
          count(`${relation(card, year)} year`);
          count(`${relation(card, gap)} gap`);
        } else if (issues.length === 0 && expected !== null) {
          count("expected without amount");
        }
        expect(foundIssues(parse(parts))).toEqual(issues);
        expect(foundIssues(parse(changed))).toEqual(issues);
      }),
    );
    expectAllSeen(seen);
  });
});
