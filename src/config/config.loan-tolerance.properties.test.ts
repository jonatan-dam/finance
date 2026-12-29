// T142 config, criterion BT10: property-test invariants for the tolerance for a loan's balance against its
// forecast (src/config/SPEC.md § Invariants › Property-test invariants (T142)). For each of the two loans, the
// generators cover `balance_tolerance_ore` absent, 0, other valid amounts up to the largest safe integer, and
// invalid values. Every value is synthetic.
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
const pathOn = (index: number) => `loans[${String(index)}].balance_tolerance_ore`;

// ---- Reference rule (SPEC § Validation rules (T142)) ----

/** A core Money that is not negative. */
const isAmount = (x: unknown): x is number => isValidMoneyValue(x) && (x as number) >= 0;

// ---- Generators ----

/** The value of the field on one loan; undefined is an absent field. */
type Field = Json | undefined;

/** The generated parts of a config. All but the two tolerances are always valid by their own rules. */
type Parts = {
  /** `balance_tolerance_ore` of loans[0]. */
  readonly first: Field;
  /** `balance_tolerance_ore` of loans[1]. */
  readonly second: Field;
  /** `loans[0].principal_ore`. */
  readonly principal: number;
  /** `loans[1].monthly_payment_ore`. */
  readonly payment: number;
  /** `alerts.balance_mismatch_tolerance_ore`. */
  readonly accounts: number;
};

/** Amounts from `min` to the largest safe integer; both ends and small amounts are common. */
const amountFrom = (min: 0 | 1) =>
  fc.oneof(
    fc.constantFrom(min, 1, MAX),
    fc.integer({ min, max: 5000 }),
    fc.integer({ min, max: MAX }),
  );
const amountArb = amountFrom(0);
const validFieldArb: fc.Arbitrary<Field> = fc.oneof(
  { weight: 1, arbitrary: fc.constant(undefined) },
  { weight: 3, arbitrary: amountArb },
);
/** Any JSON value that is not an amount; values close to a valid one are common. */
const invalidArb: fc.Arbitrary<Json> = fc
  .oneof(
    fc.jsonValue().map((value) => value as Json),
    fc.integer({ min: -MAX, max: -1 }),
    fc.constantFrom<Json[]>(-1, -0, 0.5, 2500.5, -0.5, MAX + 1, "", "0", "null", null, true, false),
    fc.constantFrom<Json[]>([], {}, [null]),
    amountArb.map(String),
    amountArb.map((amount) => [amount]),
    amountArb.map((amount) => ({ amount })),
  )
  .filter((value) => !isAmount(value));
/** Any safe integer but -0; both ends and the values around 0 are common. */
const integerArb = fc
  .oneof(
    fc.constantFrom(-MAX, -1, 0, 1, MAX),
    fc.integer({ min: -5000, max: 5000 }),
    fc.integer({ min: -MAX, max: MAX }),
  )
  .filter((n) => !Object.is(n, -0));
const indexArb = fc.constantFrom<(0 | 1)[]>(0, 1);

/** The other amounts are drawn on their own, or made equal to a tolerance, which is rare by chance. */
const partsArb = (field: fc.Arbitrary<Field>): fc.Arbitrary<Parts> =>
  fc
    .record({
      parts: fc.record({
        first: field,
        second: field,
        principal: amountFrom(1),
        payment: amountFrom(1),
        accounts: amountArb,
      }),
      equal: fc.boolean(),
    })
    .map(({ parts, equal }) => {
      if (!equal) return parts;
      const { first, second } = parts;
      return {
        ...parts,
        ...(isAmount(first) && first > 0 ? { principal: first, accounts: first } : {}),
        ...(isAmount(second) && second > 0 ? { payment: second } : {}),
      };
    });

/** On each loan, the field absent or valid. */
const validPartsArb = partsArb(validFieldArb);
/** On each loan, the field absent, valid or invalid. */
const mixedPartsArb = partsArb(
  fc.oneof({ weight: 3, arbitrary: validFieldArb }, { weight: 1, arbitrary: invalidArb }),
);

// ---- Building and reading configs ----

/** `parts` with the field of loans[index] replaced. */
const withField = (parts: Parts, index: 0 | 1, value: Field): Parts =>
  index === 0 ? { ...parts, first: value } : { ...parts, second: value };

/** Parses the synthetic fixture with the generated parts. */
function parse(parts: Parts): ConfigResult<InstanceConfig> {
  const c = validConfig();
  setAt(c, "loans[0].principal_ore", parts.principal);
  setAt(c, "loans[1].monthly_payment_ore", parts.payment);
  setAt(c, "alerts.balance_mismatch_tolerance_ore", parts.accounts);
  for (const [index, value] of [parts.first, parts.second].entries())
    if (value !== undefined) setAt(c, pathOn(index), structuredClone(value));
  return parseConfig(c, FILE);
}

type Found = { readonly kind: string; readonly path: string };
const rejectedAt = (index: number): Found => ({ kind: "invalid-schema", path: pathOn(index) });

/** The only issues that the SPEC allows for these parts, in loan order. */
const expectedIssues = ({ first, second }: Parts): Found[] =>
  [first, second].flatMap((value, index) =>
    value === undefined || isAmount(value) ? [] : [rejectedAt(index)],
  );

/** Kind and path of every issue, sorted by path; empty when the config is ok. */
const foundIssues = (result: ConfigResult<InstanceConfig>): Found[] =>
  result.ok
    ? []
    : issuesOf(result)
        .map(({ kind, path }) => ({ kind, path }))
        .sort((a, b) => a.path.localeCompare(b.path));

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

// ---- Invariants ----

describe("BT10 property: in every ok config, each loan has balance_tolerance_ore, a safe integer ≥ 0", () => {
  it("the key is present on both loans, and its value is an amount and not -0", () => {
    const seen = counter("ok", "rejected");
    fc.assert(
      fc.property(mixedPartsArb, (parts) => {
        const result = parse(parts);
        seen.count(result.ok ? "ok" : "rejected");
        if (!result.ok) return;
        expect(result.value.loans).toHaveLength(2);
        for (const loan of result.value.loans) {
          expect("balance_tolerance_ore" in loan).toBe(true);
          const value: unknown = loan.balance_tolerance_ore;
          expect(isAmount(value), String(value)).toBe(true);
        }
      }),
    );
    seen.expectAllSeen();
  });
});

describe("BT10 property: the returned value of each loan is the one in the input, and 0 when it has none", () => {
  it("0 for an absent field, every amount unchanged, each on its own loan", () => {
    const seen = counter(...onEachLoan("absent", "zero", "inside", "largest"), "two amounts");
    const kindOf = (value: Field) => {
      if (value === undefined) return "absent";
      if (value === 0) return "zero";
      return value === MAX ? "largest" : "inside";
    };
    fc.assert(
      fc.property(validPartsArb, (parts) => {
        const { first, second } = parts;
        seen.count(`${kindOf(first)} on loans[0]`);
        seen.count(`${kindOf(second)} on loans[1]`);
        if ((first ?? 0) !== (second ?? 0)) seen.count("two amounts");
        const { loans } = valueOf(parse(parts));
        expect(loans.map((loan) => loan.balance_tolerance_ore)).toEqual([first ?? 0, second ?? 0]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("BT10 property: for any safe integer n but -0, the config is valid exactly when n ≥ 0", () => {
  it("a negative n gives exactly one issue, at the field of that loan", () => {
    const seen = counter(...onEachLoan("negative", "zero", "positive"));
    fc.assert(
      fc.property(validPartsArb, indexArb, integerArb, (parts, index, n) => {
        const sign = n === 0 ? "zero" : n < 0 ? "negative" : "positive";
        seen.count(`${sign} on loans[${String(index)}]`);
        const result = parse(withField(parts, index, n));
        expect(result.ok).toBe(n >= 0);
        expect(foundIssues(result)).toEqual(n >= 0 ? [] : [rejectedAt(index)]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("BT10 property: any JSON value but a safe integer ≥ 0, and -0, gives exactly one issue", () => {
  it("one invalid-schema issue, at the field of that loan", () => {
    const seen = counter(
      "loans[0]",
      "loans[1]",
      "minus zero",
      "negative integer",
      "fraction",
      "unsafe integer",
      "string",
      "boolean",
      "null",
      "list",
      "object",
    );
    const kindOf = (value: Json): string => {
      if (typeof value === "number") {
        if (Object.is(value, -0)) return "minus zero";
        if (!Number.isInteger(value)) return "fraction";
        return Number.isSafeInteger(value) ? "negative integer" : "unsafe integer";
      }
      if (value === null) return "null";
      return Array.isArray(value) ? "list" : typeof value;
    };
    fc.assert(
      fc.property(validPartsArb, indexArb, invalidArb, (parts, index, value) => {
        seen.count(`loans[${String(index)}]`);
        seen.count(kindOf(value));
        // The control: the same config with a valid amount there loads, so the value is the only problem.
        valueOf(parse(withField(parts, index, 1)));
        expect(foundIssues(parse(withField(parts, index, value)))).toEqual([rejectedAt(index)]);
      }),
    );
    seen.expectAllSeen();
  });
});

describe("BT10 property: removing the field from a loan of a valid config changes only that value, to 0", () => {
  it("without the field the config is valid, and everything else is the same", () => {
    const seen = counter(...onEachLoan("zero", "above zero"));
    fc.assert(
      fc.property(validPartsArb, indexArb, amountArb, (parts, index, amount) => {
        seen.count(`${amount === 0 ? "zero" : "above zero"} on loans[${String(index)}]`);
        const before = valueOf(parse(withField(parts, index, amount)));
        const after = valueOf(parse(withField(parts, index, undefined)));
        expect(before.loans[index]?.balance_tolerance_ore).toBe(amount);
        expect(after).toStrictEqual({
          ...before,
          loans: before.loans.map((loan, i) =>
            i === index ? { ...loan, balance_tolerance_ore: 0 } : loan,
          ),
        });
      }),
    );
    seen.expectAllSeen();
  });
});

describe("BT10 property: validity does not depend on how the amount relates to the other amounts", () => {
  /** Replaces one of the other amounts by another value that is valid by its own rule. */
  type Change = { readonly name: string; readonly to: Partial<Parts> };
  const changeArb: fc.Arbitrary<Change> = fc.oneof(
    amountFrom(1).map((principal) => ({ name: "principal_ore", to: { principal } })),
    amountFrom(1).map((payment) => ({ name: "monthly_payment_ore", to: { payment } })),
    amountArb.map((accounts) => ({ name: "balance_mismatch_tolerance_ore", to: { accounts } })),
  );
  const relations = (name: string) => ["above", "equal to", "below"].map((r) => `${r} ${name}`);

  it("changing principal_ore, monthly_payment_ore or the tolerance of the accounts adds or removes no issue", () => {
    const seen = counter(
      "ok",
      "rejected",
      "principal_ore",
      "monthly_payment_ore",
      "balance_mismatch_tolerance_ore",
      ...relations("principal"),
      ...relations("payment"),
      ...relations("accounts"),
    );
    const relate = (field: Field, other: number, name: string) => {
      if (!isAmount(field)) return;
      const relation = field === other ? "equal to" : field > other ? "above" : "below";
      seen.count(`${relation} ${name}`);
    };
    fc.assert(
      fc.property(mixedPartsArb, changeArb, (parts, change) => {
        const issues = expectedIssues(parts);
        seen.count(issues.length === 0 ? "ok" : "rejected");
        seen.count(change.name);
        relate(parts.first, parts.principal, "principal");
        relate(parts.second, parts.payment, "payment");
        relate(parts.first, parts.accounts, "accounts");
        expect(foundIssues(parse(parts))).toEqual(issues);
        expect(foundIssues(parse({ ...parts, ...change.to }))).toEqual(issues);
      }),
    );
    seen.expectAllSeen();
  });

  it("changing the field of the other loan to another valid amount, or removing it, adds or removes no issue", () => {
    const seen = counter("ok", "rejected", ...relations("the other loan"), "other loan without it");
    fc.assert(
      fc.property(
        validPartsArb,
        indexArb,
        fc.oneof({ weight: 3, arbitrary: validFieldArb }, { weight: 1, arbitrary: invalidArb }),
        validFieldArb,
        fc.boolean(),
        (parts, index, own, drawn, same) => {
          // Equal amounts on both loans are rare by chance.
          const other = same && isAmount(own) ? own : drawn;
          const start = withField(parts, index, own);
          const issues = own === undefined || isAmount(own) ? [] : [rejectedAt(index)];
          seen.count(issues.length === 0 ? "ok" : "rejected");
          if (other === undefined) seen.count("other loan without it");
          else if (isAmount(own) && isAmount(other)) {
            const relation = own === other ? "equal to" : own > other ? "above" : "below";
            seen.count(`${relation} the other loan`);
          }
          expect(foundIssues(parse(start))).toEqual(issues);
          const otherIndex = index === 0 ? 1 : 0;
          expect(foundIssues(parse(withField(start, otherIndex, other)))).toEqual(issues);
        },
      ),
    );
    seen.expectAllSeen();
  });
});
