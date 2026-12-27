// T038 config, criterion DX15: property-test invariants of the dated extra payments and payment holidays
// (src/config/SPEC.md § Invariants › Property-test invariants (T038)). The generators cover both options
// (present, absent or invalid), 0–4 extras and 0–4 holidays per loan (valid and invalid dates, amounts
// and kinds, ordered and unordered lists), on both loans of fixtures/config/valid.json. Every value is
// synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig, LoanConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const DAY_MS = 86_400_000;

const DEFAULTS = {
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
} as const;
type Field = keyof typeof DEFAULTS;
const FIELDS = Object.keys(DEFAULTS) as Field[];

const AFTER_EXTRA = ["keep-term", "keep-payment"] as const;
const AFTER_HOLIDAY = ["extend", "keep-end"] as const;
const KINDS = ["principal", "full"] as const;

// ---- Reference date check (SPEC § Validation rules: YYYY-MM-DD and a valid calendar date) ----

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** True when `value` is a `YYYY-MM-DD` string naming a real calendar day. */
function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  const last = m === 2 && isLeap(y) ? 29 : (DAYS_IN_MONTH[m - 1] as number);
  return d <= last;
}

// ---- Generators ----

const MIN_DAY = Date.UTC(1900, 0, 1) / DAY_MS;
const MAX_DAY = Date.UTC(9999, 11, 31) / DAY_MS;
/** A day number; dates near 2030 are common, so equal and close dates occur. */
const dayArb = fc.oneof(
  { weight: 2, arbitrary: fc.integer({ min: MIN_DAY, max: MAX_DAY }) },
  {
    weight: 3,
    arbitrary: fc.integer({
      min: Date.UTC(2030, 0, 1) / DAY_MS,
      max: Date.UTC(2030, 11, 31) / DAY_MS,
    }),
  },
);
const isoOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const validDateArb = dayArb.map(isoOf);
const invalidDateArb = fc.constantFrom<Json>(
  "2030-02-30",
  "2030-06-31",
  "2031-02-29",
  "2030-13-01",
  "2030-3-20",
  "20300320",
  "",
  null,
  20300320,
);
const anyDateArb = fc.oneof({ weight: 4, arbitrary: validDateArb }, invalidDateArb);

const validAmountArb = fc.oneof(
  fc.constantFrom(1, 500_000, Number.MAX_SAFE_INTEGER),
  fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
);
const invalidAmountArb = fc.constantFrom<Json>(0, -1, 2.5, "500000", null, 2 ** 53);
const anyAmountArb = fc.oneof({ weight: 4, arbitrary: validAmountArb }, invalidAmountArb);

const kindArb = fc.constantFrom(...KINDS);
const anyKindArb = fc.oneof(
  { weight: 4, arbitrary: kindArb },
  fc.constantFrom<Json>("interest", "Full", "", null),
);
const afterExtraArb = fc.constantFrom(...AFTER_EXTRA);
const afterHolidayArb = fc.constantFrom(...AFTER_HOLIDAY);

type Extra = { date: string; amount_ore: number };
type Holiday = { from: string; to: string; kind: (typeof KINDS)[number] };

/** 0–4 (or `min`–4) valid extras with strictly increasing dates. */
const validExtrasArb = (min = 0): fc.Arbitrary<Extra[]> =>
  fc
    .uniqueArray(fc.record({ day: dayArb, amount_ore: validAmountArb }), {
      minLength: min,
      maxLength: 4,
      selector: (e) => e.day,
    })
    .map((list) =>
      [...list]
        .sort((a, b) => a.day - b.day)
        .map(({ day, amount_ore }) => ({ date: isoOf(day), amount_ore })),
    );

/** 0–4 (or `min`–4) valid holidays: from ≤ to, each from after the previous to; some one-day. */
const validHolidaysArb = (min = 0): fc.Arbitrary<Holiday[]> =>
  fc.integer({ min, max: 4 }).chain((n) =>
    fc
      .tuple(
        fc.uniqueArray(dayArb, { minLength: 2 * n, maxLength: 2 * n }),
        fc.array(fc.boolean(), { minLength: n, maxLength: n }),
        fc.array(kindArb, { minLength: n, maxLength: n }),
      )
      .map(([days, oneDay, kinds]) => {
        const sorted = [...days].sort((a, b) => a - b);
        return kinds.map((kind, k) => {
          const from = sorted[2 * k] as number;
          const to = oneDay[k] === true ? from : (sorted[2 * k + 1] as number);
          return { from: isoOf(from), to: isoOf(to), kind };
        });
      }),
  );

/** 0–4 extras with any dates and amounts, in any order. */
const anyExtrasArb = fc.array(fc.record({ date: anyDateArb, amount_ore: anyAmountArb }), {
  maxLength: 4,
});
/** 0–4 holidays with any dates and kinds, in any order. */
const anyHolidaysArb = fc.array(fc.record({ from: anyDateArb, to: anyDateArb, kind: anyKindArb }), {
  maxLength: 4,
});

/** The four fields of one loan, each present or absent, all valid. */
const validPlanArb = fc.record(
  {
    after_extra_payment: afterExtraArb,
    after_payment_holiday: afterHolidayArb,
    extra_payments: validExtrasArb(),
    payment_holidays: validHolidaysArb(),
  },
  { requiredKeys: [] },
);

/** The four fields of one loan, each present or absent, valid or not. */
const anyPlanArb: fc.Arbitrary<JsonObject> = fc.record(
  {
    after_extra_payment: fc.oneof(
      { weight: 3, arbitrary: afterExtraArb },
      fc.constantFrom<Json>("keep_term", "Keep-term", "", 1, null),
    ),
    after_payment_holiday: fc.oneof(
      { weight: 3, arbitrary: afterHolidayArb },
      fc.constantFrom<Json>("keep_end", "shorten", "", true, null),
    ),
    extra_payments: fc.oneof(validExtrasArb(), anyExtrasArb),
    payment_holidays: fc.oneof(validHolidaysArb(), anyHolidaysArb),
  },
  { requiredKeys: [] },
);

/** The valid fixture with the given plan fields set on loans[0] and loans[1]. */
function configWith(plans: readonly [JsonObject, JsonObject]): JsonObject {
  const c = validConfig();
  plans.forEach((plan, i) => {
    for (const [key, value] of Object.entries(plan)) setAt(c, `loans[${String(i)}].${key}`, value);
  });
  return c;
}

const parse = (c: JsonObject): ConfigResult<InstanceConfig> => parseConfig(c, FILE);

/** What the SPEC says the returned four fields are for a valid plan. */
const expectedPlan = (plan: JsonObject) => ({ ...DEFAULTS, ...plan });

const planOf = (loan: LoanConfig) => ({
  after_extra_payment: loan.after_extra_payment,
  after_payment_holiday: loan.after_payment_holiday,
  extra_payments: loan.extra_payments,
  payment_holidays: loan.payment_holidays,
});

/** The returned list; fails the test when it is absent (the SPEC makes the four fields required). */
function listOf<T>(list: readonly T[] | undefined, label: string): readonly T[] {
  if (list === undefined) throw new Error(`${label}: list missing`);
  return list;
}

/** Asserts the T038 rules on one returned loan (invariant 1). */
function expectPlanRulesHold(loan: LoanConfig, label: string): void {
  expect(AFTER_EXTRA as readonly unknown[], label).toContain(loan.after_extra_payment);
  expect(AFTER_HOLIDAY as readonly unknown[], label).toContain(loan.after_payment_holiday);

  expect(Array.isArray(loan.extra_payments), label).toBe(true);
  const extras = listOf(loan.extra_payments, label);
  extras.forEach((extra, j) => {
    expect(isValidDate(extra.date), `${label} extra ${String(j)} date`).toBe(true);
    expect(Number.isSafeInteger(extra.amount_ore), `${label} extra ${String(j)} amount`).toBe(true);
    expect(extra.amount_ore, `${label} extra ${String(j)} amount`).toBeGreaterThan(0);
    const previous = extras[j - 1];
    if (previous !== undefined)
      expect(extra.date > previous.date, `${label} extra order`).toBe(true);
  });

  expect(Array.isArray(loan.payment_holidays), label).toBe(true);
  const holidays = listOf(loan.payment_holidays, label);
  holidays.forEach((holiday, j) => {
    expect(isValidDate(holiday.from), `${label} holiday ${String(j)} from`).toBe(true);
    expect(isValidDate(holiday.to), `${label} holiday ${String(j)} to`).toBe(true);
    expect(holiday.from <= holiday.to, `${label} holiday ${String(j)} from ≤ to`).toBe(true);
    expect(KINDS as readonly unknown[], `${label} holiday ${String(j)} kind`).toContain(
      holiday.kind,
    );
    const previous = holidays[j - 1];
    if (previous !== undefined) {
      expect(holiday.from > previous.to, `${label} holiday order`).toBe(true);
    }
  });
}

describe("property (T038): every loan of an ok config has the four fields, and they follow the rules", () => {
  it("options in their sets; valid, positive, strictly increasing extras; valid, ordered holidays", () => {
    fc.assert(
      fc.property(anyPlanArb, anyPlanArb, (p0, p1) => {
        const result = parse(configWith([p0, p1]));
        if (!result.ok) return;
        expect(result.value.loans).toHaveLength(2);
        result.value.loans.forEach((loan, i) => {
          expectPlanRulesHold(loan, `loans[${String(i)}]`);
        });
      }),
      // Always include the fixture as it is: no new field on either loan, so every field is a default.
      { examples: [[{}, {}]] },
    );
  });
});

describe("property (T038): for a valid config, the returned lists equal the input lists", () => {
  it("entry by entry and in order; options as given, else their defaults", () => {
    fc.assert(
      fc.property(validPlanArb, validPlanArb, (p0, p1) => {
        const { loans } = valueOf(parse(configWith([p0, p1])));
        expect(planOf(loans[0] as LoanConfig)).toEqual(expectedPlan(p0));
        expect(planOf(loans[1] as LoanConfig)).toEqual(expectedPlan(p1));
      }),
    );
  });
});

describe("property (T038): removing a field changes only that field of that loan, to its default", () => {
  for (const field of FIELDS) {
    it(field, () => {
      fc.assert(
        fc.property(validPlanArb, validPlanArb, fc.constantFrom(0, 1), (p0, p1, index) => {
          const full = valueOf(parse(configWith([p0, p1])));
          const without = deleteAt(configWith([p0, p1]), `loans[${String(index)}].${field}`);
          const expectedLoans = full.loans.map((loan, i) =>
            i === index ? { ...loan, [field]: DEFAULTS[field] } : loan,
          );
          expect(valueOf(parse(without))).toEqual({ ...full, loans: expectedLoans });
        }),
      );
    });
  }
});

describe("property (T038): swapping two entries makes a valid config invalid at the later index", () => {
  /** Two distinct indices i < j of a list of length `n` (n ≥ 2). */
  const pairArb = (n: number) =>
    fc
      .uniqueArray(fc.integer({ min: 0, max: n - 1 }), { minLength: 2, maxLength: 2 })
      .map(([a, b]) => [Math.min(a as number, b as number), Math.max(a as number, b as number)]);
  const swapped = <T>(list: readonly T[], i: number, j: number): T[] => {
    const copy = [...list];
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    return copy;
  };

  it("two extras (all dates differ) → an issue at the later index's date", () => {
    fc.assert(
      fc.property(
        validExtrasArb(2).chain((extras) => fc.tuple(fc.constant(extras), pairArb(extras.length))),
        fc.constantFrom(0, 1),
        ([extras, [i, j]], loan) => {
          const path = `loans[${String(loan)}].extra_payments`;
          valueOf(parse(setAt(validConfig(), path, extras))); // the control: valid before the swap
          const c = setAt(validConfig(), path, swapped(extras, i as number, j as number));
          expectIssueAt(parse(c), "invalid-schema", `${path}[${String(j)}].date`);
        },
      ),
    );
  });

  it("two holidays → an issue at the later index's from", () => {
    fc.assert(
      fc.property(
        validHolidaysArb(2).chain((holidays) =>
          fc.tuple(fc.constant(holidays), pairArb(holidays.length)),
        ),
        fc.constantFrom(0, 1),
        ([holidays, [i, j]], loan) => {
          const path = `loans[${String(loan)}].payment_holidays`;
          valueOf(parse(setAt(validConfig(), path, holidays))); // the control: valid before the swap
          const c = setAt(validConfig(), path, swapped(holidays, i as number, j as number));
          expectIssueAt(parse(c), "invalid-schema", `${path}[${String(j)}].from`);
        },
      ),
    );
  });
});

describe("property (T038): validity of the new fields does not depend on the loan's own schedule fields", () => {
  const SCHEDULE_KEYS = [
    "amortisation",
    "principal_ore",
    "term_months",
    "start_date",
    "monthly_payment_ore",
    "payment_day",
  ];
  const moneyArb = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
  const paymentDayArb = fc.integer({ min: 1, max: 31 });
  /** A loan valid by its own rules: the term set (serial or annuity, with or without a payment), or an annuity with only monthly_payment_ore. */
  const shapeArb: fc.Arbitrary<JsonObject> = fc.oneof(
    fc
      .tuple(
        fc.constantFrom("serial", "annuity"),
        moneyArb,
        fc.integer({ min: 1, max: 2000 }),
        fc.constantFrom("1990-01-01", "2026-01-01", "2028-02-29", "2035-07-31", "2060-12-31"),
        fc.option(moneyArb, { nil: undefined }),
        paymentDayArb,
      )
      .map(
        ([
          amortisation,
          principal_ore,
          term_months,
          start_date,
          payment,
          payment_day,
        ]): JsonObject => ({
          amortisation,
          principal_ore,
          term_months,
          start_date,
          payment_day,
          ...(payment === undefined ? {} : { monthly_payment_ore: payment }),
        }),
      ),
    fc.tuple(moneyArb, paymentDayArb).map(
      ([monthly_payment_ore, payment_day]): JsonObject => ({
        amortisation: "annuity",
        monthly_payment_ore,
        payment_day,
      }),
    ),
  );
  /** A plan that is valid by construction, or any plan. */
  const taggedPlanArb = fc.oneof(
    validPlanArb.map((plan) => ({ valid: true, plan })),
    anyPlanArb.map((plan) => ({ valid: false, plan })),
  );

  /** The valid fixture with loans[k] given `shape` in place of its schedule fields, and `plan`. */
  function configOf(k: number, shape: JsonObject, plan: JsonObject): JsonObject {
    const c = validConfig();
    for (const key of SCHEDULE_KEYS) deleteAt(c, `loans[${String(k)}].${key}`);
    for (const [key, value] of Object.entries({ ...shape, ...plan })) {
      setAt(c, `loans[${String(k)}].${key}`, value);
    }
    return c;
  }

  /** The issues under the new fields of loans[k], as sorted "kind path message" lines. */
  function planIssues(result: ConfigResult<InstanceConfig>, k: number): string[] {
    if (result.ok) return [];
    const prefixes = FIELDS.map((field) => `loans[${String(k)}].${field}`);
    return result.error.issues
      .filter((i) =>
        prefixes.some(
          (p) => i.path === p || i.path.startsWith(`${p}[`) || i.path.startsWith(`${p}.`),
        ),
      )
      .map((i) => `${i.kind} ${i.path} ${i.message}`)
      .sort();
  }

  it("two valid shapes of one loan give the same issues under the four fields", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(0, 1),
        shapeArb,
        shapeArb,
        taggedPlanArb,
        (k, shapeA, shapeB, { valid, plan }) => {
          const a = parse(configOf(k, shapeA, plan));
          const b = parse(configOf(k, shapeB, plan));
          if (valid) {
            // The control: a valid plan loads on any loan that is valid by its own rules.
            expect(planOf(valueOf(a).loans[k] as LoanConfig)).toEqual(expectedPlan(plan));
            expect(planOf(valueOf(b).loans[k] as LoanConfig)).toEqual(expectedPlan(plan));
          }
          expect(planIssues(a, k)).toEqual(planIssues(b, k));
        },
      ),
    );
  });
});
