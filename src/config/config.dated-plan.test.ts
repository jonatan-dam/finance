// T038 config: dated extra payments and payment holidays in `loans[]` (src/config/SPEC.md § Acceptance
// criteria › Dated extra payments and payment holidays, DX1–DX11, DX13 and DX14; DX12 is in
// config.dated-plan-types.test.ts, DX15 in config.dated-plan.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json: loans[0] is serial with the full term set (start
// 2026-01-01, 120 months, payment day 20), loans[1] an annuity with only monthly_payment_ore (payment day
// 15). The fixture itself does not change. E and H are the SPEC's base entries. Every value is synthetic.
//
// A rejection test first checks that the same loan with valid T038 fields loads. Without that control, a
// schema that does not know the new keys at all would also give an issue at a path such as
// loans[0].after_extra_payment.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig, LoanConfig } from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** The returned list; fails the test when it is absent (the SPEC makes the four fields required). */
function listOf<T>(list: readonly T[] | undefined): readonly T[] {
  if (list === undefined) throw new Error("list missing");
  return list;
}

/** The SPEC's base extra payment E. */
const E = { date: "2030-03-20", amount_ore: 500_000 } as const;
/** The second extra of DX3. */
const E2 = { date: "2030-09-20", amount_ore: 1 } as const;
/** The SPEC's base payment holiday H. */
const H = { from: "2030-06-01", to: "2030-08-31", kind: "principal" } as const;
/** The second holiday of DX6, a one-day full holiday. */
const H2 = { from: "2031-01-01", to: "2031-01-01", kind: "full" } as const;

/** The four T038 defaults (SPEC § Dated extra payments and payment holidays › Validation rules). */
const DEFAULTS = {
  after_extra_payment: "keep-term",
  after_payment_holiday: "extend",
  extra_payments: [],
  payment_holidays: [],
} as const;
const FIELDS = Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[];

type Edit = readonly [path: string, value: Json | undefined];

/** Parses the valid fixture with each [path, value] set; `undefined` deletes the key. */
function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) {
    if (value === undefined) deleteAt(c, path);
    else setAt(c, path, value);
  }
  return parseConfig(c, FILE);
}

/** The loan at `i` of a config that must have loaded. */
function loanAt(result: ConfigResult<InstanceConfig>, i: number): LoanConfig {
  const loan = valueOf(result).loans[i];
  if (loan === undefined) throw new Error(`expected a loan at loans[${String(i)}]`);
  return loan;
}

const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result).map(({ kind, path }) => ({ kind, path }));

/** The four T038 fields of a returned loan, for exact comparison. */
const planOf = (loan: LoanConfig) => ({
  after_extra_payment: loan.after_extra_payment,
  after_payment_holiday: loan.after_payment_holiday,
  extra_payments: loan.extra_payments,
  payment_holidays: loan.payment_holidays,
});

/** A copy of `base` with `key` set to `value`, or removed when `value` is undefined. */
function changed(base: JsonObject, key: string, value: Json | undefined): JsonObject {
  const copy = Object.entries(base).filter(([k]) => k !== key);
  if (value !== undefined) copy.push([key, value]);
  return Object.fromEntries<Json>(copy);
}

/** The control of the rejection tests: all four fields with valid, non-default values load on loans[0]. */
function expectValidPlanLoads(): void {
  const result = parseWith(
    ["loans[0].after_extra_payment", "keep-payment"],
    ["loans[0].after_payment_holiday", "keep-end"],
    ["loans[0].extra_payments", [E]],
    ["loans[0].payment_holidays", [H]],
  );
  expect(planOf(loanAt(result, 0))).toEqual({
    after_extra_payment: "keep-payment",
    after_payment_holiday: "keep-end",
    extra_payments: [E],
    payment_holidays: [H],
  });
}

/** Asserts the control, then exactly the given invalid-schema issue paths, in any order. */
function expectExactlyIssuesAt(result: ConfigResult<InstanceConfig>, paths: string[]): void {
  expectValidPlanLoads();
  const sortedPaths = (list: { path: string }[]) => list.map((i) => i.path).sort();
  const got = kindsAndPaths(result);
  expect(got.every((i) => i.kind === "invalid-schema")).toBe(true);
  expect(sortedPaths(got)).toEqual([...paths].sort());
}

describe("DX1: a loan without the four fields gets the defaults", () => {
  it('every loan of the fixture is returned with "keep-term", "extend", [] and []', () => {
    const { loans } = valueOf(parseWith());
    expect(loans).toHaveLength(2);
    for (const loan of loans) expect(planOf(loan)).toEqual(DEFAULTS);
  });

  it("the four fields on loans[0] leave the defaults of loans[1] as they are", () => {
    const result = parseWith(
      ["loans[0].after_extra_payment", "keep-payment"],
      ["loans[0].after_payment_holiday", "keep-end"],
      ["loans[0].extra_payments", [E]],
      ["loans[0].payment_holidays", [H]],
    );
    expect(planOf(loanAt(result, 0))).toMatchObject({ after_extra_payment: "keep-payment" });
    expect(planOf(loanAt(result, 1))).toEqual(DEFAULTS);
  });

  it("with only one of the four fields, the other three get their defaults", () => {
    const cases: [field: (typeof FIELDS)[number], value: Json][] = [
      ["after_extra_payment", "keep-payment"],
      ["after_payment_holiday", "keep-end"],
      ["extra_payments", [E]],
      ["payment_holidays", [H]],
    ];
    for (const [field, value] of cases) {
      const loan = loanAt(parseWith([`loans[0].${field}`, value]), 0);
      expect(planOf(loan), field).toEqual({ ...DEFAULTS, [field]: value });
    }
  });

  it("extra_payments: [] and payment_holidays: [] given explicitly give a config deep-equal to the one without them", () => {
    const without = valueOf(parseWith());
    const withEmpty = valueOf(
      parseWith(
        ["loans[0].extra_payments", []],
        ["loans[0].payment_holidays", []],
        ["loans[1].extra_payments", []],
        ["loans[1].payment_holidays", []],
      ),
    );
    expect(withEmpty).toEqual(without);
  });
});

describe("DX2: the two options take only their two values each", () => {
  for (const value of ["keep-term", "keep-payment"]) {
    it(`after_extra_payment "${value}" is accepted and returned unchanged`, () => {
      const result = parseWith(["loans[0].after_extra_payment", value]);
      expect(loanAt(result, 0).after_extra_payment).toBe(value);
    });
  }

  for (const value of ["keep_term", "Keep-term", "", 1, null]) {
    it(`after_extra_payment ${JSON.stringify(value)} → invalid-schema at loans[0].after_extra_payment`, () => {
      expectValidPlanLoads();
      expectIssueAt(
        parseWith(["loans[0].after_extra_payment", value]),
        "invalid-schema",
        "loans[0].after_extra_payment",
      );
    });
  }

  for (const value of ["extend", "keep-end"]) {
    it(`after_payment_holiday "${value}" is accepted and returned unchanged`, () => {
      const result = parseWith(["loans[0].after_payment_holiday", value]);
      expect(loanAt(result, 0).after_payment_holiday).toBe(value);
    });
  }

  for (const value of ["keep_end", "shorten", "", true, null]) {
    it(`after_payment_holiday ${JSON.stringify(value)} → invalid-schema at loans[0].after_payment_holiday`, () => {
      expectValidPlanLoads();
      expectIssueAt(
        parseWith(["loans[0].after_payment_holiday", value]),
        "invalid-schema",
        "loans[0].after_payment_holiday",
      );
    });
  }
});

describe("DX3: extra payments are accepted and returned unchanged, in order", () => {
  for (const i of [0, 1]) {
    it(`extra_payments [E, {2030-09-20, 1}] on loans[${String(i)}] is returned deep-equal and in order`, () => {
      const result = parseWith([`loans[${String(i)}].extra_payments`, [E, E2]]);
      expect(loanAt(result, i).extra_payments).toEqual([E, E2]);
    });
  }

  it("one entry with amount_ore 9007199254740991 (the largest safe integer) loads", () => {
    const entry = { date: "2030-03-20", amount_ore: Number.MAX_SAFE_INTEGER };
    const result = parseWith(["loans[0].extra_payments", [entry]]);
    expect(loanAt(result, 0).extra_payments).toEqual([entry]);
  });
});

describe("DX4: an invalid extra payment is invalid-schema at its path", () => {
  const P = "loans[0].extra_payments[0]";
  const cases: [label: string, entry: Json, path: string][] = [
    ...[0, -1, 2.5, "500000", null, 2 ** 53].map((v): [string, Json, string] => [
      `amount_ore ${JSON.stringify(v)}`,
      changed(E, "amount_ore", v),
      `${P}.amount_ore`,
    ]),
    ...["2030-02-30", "2030-3-20", "20300320", "", null, 20300320].map(
      (v): [string, Json, string] => [
        `date ${JSON.stringify(v)}`,
        changed(E, "date", v),
        `${P}.date`,
      ],
    ),
    ["date removed", changed(E, "date", undefined), `${P}.date`],
    ["amount_ore removed", changed(E, "amount_ore", undefined), `${P}.amount_ore`],
    ["an extra key note", changed(E, "note", "x"), `${P}.note`],
    ["the entry null", null, P],
    ["the entry []", [], P],
    ['the entry "x"', "x", P],
  ];
  for (const [label, entry, path] of cases) {
    it(`${label} → invalid-schema at ${path}`, () => {
      expectValidPlanLoads();
      expectIssueAt(parseWith(["loans[0].extra_payments", [entry]]), "invalid-schema", path);
    });
  }

  for (const list of [{}, null, "x"]) {
    it(`extra_payments ${JSON.stringify(list)} → invalid-schema at loans[0].extra_payments`, () => {
      expectValidPlanLoads();
      expectIssueAt(
        parseWith(["loans[0].extra_payments", list]),
        "invalid-schema",
        "loans[0].extra_payments",
      );
    });
  }
});

describe("DX5: extra payment dates are strictly increasing; a violation is one issue at the later date", () => {
  const extras = (...dates: string[]) => dates.map((date) => ({ date, amount_ore: 500_000 }));
  const P = "loans[0].extra_payments";
  const cases: [dates: string[], path: string][] = [
    [["2030-03-20", "2030-03-20"], `${P}[1].date`],
    [["2030-09-20", "2030-03-20"], `${P}[1].date`],
    [["2030-01-20", "2030-02-20", "2030-01-25"], `${P}[2].date`],
    // An invalid date gets its own issue and is compared with nothing.
    [["2030-02-30", "2030-01-01"], `${P}[0].date`],
  ];
  for (const [dates, path] of cases) {
    it(`dates ${dates.join(", ")} → exactly one issue, at ${path}`, () => {
      expectExactlyIssuesAt(parseWith([P, extras(...dates)]), [path]);
    });
  }
});

describe("DX6: payment holidays are accepted and returned unchanged, in order", () => {
  for (const i of [0, 1]) {
    it(`payment_holidays [H, {2031-01-01 to 2031-01-01, full}] on loans[${String(i)}] is returned deep-equal and in order`, () => {
      const result = parseWith([`loans[${String(i)}].payment_holidays`, [H, H2]]);
      expect(loanAt(result, i).payment_holidays).toEqual([H, H2]);
    });
  }

  it("two holidays that end on 2030-08-31 and start on 2030-09-01 load", () => {
    const next = { from: "2030-09-01", to: "2030-09-30", kind: "full" };
    const result = parseWith(["loans[0].payment_holidays", [H, next]]);
    expect(loanAt(result, 0).payment_holidays).toEqual([H, next]);
  });
});

describe("DX7: an invalid payment holiday is invalid-schema at its path", () => {
  const P = "loans[0].payment_holidays[0]";
  const cases: [label: string, entry: Json, path: string][] = [
    ...["interest", "Full", "", null].map((v): [string, Json, string] => [
      `kind ${JSON.stringify(v)}`,
      changed(H, "kind", v),
      `${P}.kind`,
    ]),
    ["kind removed", changed(H, "kind", undefined), `${P}.kind`],
    ...["2030-06-31", "2030-6-1", null].map((v): [string, Json, string] => [
      `from ${JSON.stringify(v)}`,
      changed(H, "from", v),
      `${P}.from`,
    ]),
    ["from removed", changed(H, "from", undefined), `${P}.from`],
    ['to "2030-13-01"', changed(H, "to", "2030-13-01"), `${P}.to`],
    ["to removed", changed(H, "to", undefined), `${P}.to`],
    ["an extra key days", changed(H, "days", 92), `${P}.days`],
    ["the entry null", null, P],
    ['the entry "x"', "x", P],
  ];
  for (const [label, entry, path] of cases) {
    it(`${label} → invalid-schema at ${path}`, () => {
      expectValidPlanLoads();
      expectIssueAt(parseWith(["loans[0].payment_holidays", [entry]]), "invalid-schema", path);
    });
  }

  for (const list of [{}, null]) {
    it(`payment_holidays ${JSON.stringify(list)} → invalid-schema at loans[0].payment_holidays`, () => {
      expectValidPlanLoads();
      expectIssueAt(
        parseWith(["loans[0].payment_holidays", list]),
        "invalid-schema",
        "loans[0].payment_holidays",
      );
    });
  }
});

describe("DX8: holidays have from ≤ to, are in date order and do not overlap", () => {
  const P = "loans[0].payment_holidays";
  const cases: [label: string, holidays: Json[], path: string][] = [
    [
      "from 2030-08-31, to 2030-06-01",
      [{ from: "2030-08-31", to: "2030-06-01", kind: "principal" }],
      `${P}[0].to`,
    ],
    [
      "H then 2030-08-31 to 2030-09-30 (touching on one day)",
      [H, { from: "2030-08-31", to: "2030-09-30", kind: "full" }],
      `${P}[1].from`,
    ],
    [
      "2031-01-01 to 2031-01-31, then H",
      [{ from: "2031-01-01", to: "2031-01-31", kind: "full" }, H],
      `${P}[1].from`,
    ],
    [
      // An invalid date gets its own issue and is compared with nothing.
      "H with to 2030-02-30, then 2030-07-01 to 2030-07-31",
      [
        { ...H, to: "2030-02-30" },
        { from: "2030-07-01", to: "2030-07-31", kind: "full" },
      ],
      `${P}[0].to`,
    ],
  ];
  for (const [label, holidays, path] of cases) {
    it(`${label} → exactly one issue, at ${path}`, () => {
      expectExactlyIssuesAt(parseWith([P, holidays]), [path]);
    });
  }
});

describe("DX9: the new fields are not checked against the loan's start, term, payment day or form", () => {
  // Before the start, after the term of loans[0], and the ends of the date range.
  const dates = ["1900-01-01", "2025-12-31", "2040-01-20", "9999-12-31"];
  for (const i of [0, 1]) {
    for (const date of dates) {
      it(`loans[${String(i)}] with one extra on ${date} and one holiday from and to ${date} loads`, () => {
        const extra = { date, amount_ore: 500_000 };
        const holiday = { from: date, to: date, kind: "principal" };
        const result = parseWith(
          [`loans[${String(i)}].extra_payments`, [extra]],
          [`loans[${String(i)}].payment_holidays`, [holiday]],
        );
        expect(planOf(loanAt(result, i))).toMatchObject({
          extra_payments: [extra],
          payment_holidays: [holiday],
        });
      });
    }
  }

  it("a holiday from 2030-06-02 to 2030-06-03, which contains no payment day, loads", () => {
    const holiday = { from: "2030-06-02", to: "2030-06-03", kind: "full" };
    const result = parseWith(["loans[0].payment_holidays", [holiday]]);
    expect(loanAt(result, 0).payment_holidays).toEqual([holiday]);
  });

  it('"keep-payment" and "keep-end" load on the annuity with only monthly_payment_ore', () => {
    const result = parseWith(
      ["loans[1].after_extra_payment", "keep-payment"],
      ["loans[1].after_payment_holiday", "keep-end"],
    );
    expect(loanAt(result, 1)).toMatchObject({
      amortisation: "annuity",
      monthly_payment_ore: 250_000,
      after_extra_payment: "keep-payment",
      after_payment_holiday: "keep-end",
    });
  });
});

describe("DX10: all problems in the new fields are reported together", () => {
  it("four problems on two loans give at least those four issues, at their paths", () => {
    expectValidPlanLoads();
    const result = parseWith(
      ["loans[0].after_extra_payment", "x"],
      ["loans[0].extra_payments", [{ ...E, amount_ore: 0 }]],
      ["loans[0].payment_holidays", [{ ...H, kind: "x" }]],
      ["loans[1].after_payment_holiday", "x"],
    );
    for (const path of [
      "loans[0].after_extra_payment",
      "loans[0].extra_payments[0].amount_ore",
      "loans[0].payment_holidays[0].kind",
      "loans[1].after_payment_holiday",
    ]) {
      expectIssueAt(result, "invalid-schema", path);
    }
  });
});

describe("DX11: no issue message contains a value from the new fields", () => {
  it("distinct option, kind, amount and date values, and out-of-order 2031 dates, are not echoed", () => {
    expectValidPlanLoads();
    const result = parseWith(
      ["loans[0].after_extra_payment", "zz-distinct-after-zz"],
      ["loans[0].extra_payments", [{ date: "zz-distinct-date-zz", amount_ore: 987654.5 }]],
      ["loans[0].payment_holidays", [{ ...H, kind: "zz-distinct-kind-zz" }]],
      [
        "loans[1].extra_payments",
        [
          { date: "2031-07-13", amount_ore: 500_000 },
          { date: "2031-07-12", amount_ore: 500_000 },
        ],
      ],
    );
    for (const path of [
      "loans[0].after_extra_payment",
      "loans[0].extra_payments[0].date",
      "loans[0].extra_payments[0].amount_ore",
      "loans[0].payment_holidays[0].kind",
      "loans[1].extra_payments[1].date",
    ]) {
      expectIssueAt(result, "invalid-schema", path);
    }
    for (const { message } of issuesOf(result)) {
      for (const value of ["zz-distinct", "987654", "2031"]) expect(message).not.toContain(value);
    }
  });
});

describe("DX13: the new lists and their entries are frozen", () => {
  it("with DX3's extras and DX6's holidays, the lists and each entry are frozen", () => {
    const loan = loanAt(
      parseWith(["loans[0].extra_payments", [E, E2]], ["loans[0].payment_holidays", [H, H2]]),
      0,
    );
    expect(loan.extra_payments).toHaveLength(2);
    expect(loan.payment_holidays).toHaveLength(2);
    expect(Object.isFrozen(loan.extra_payments)).toBe(true);
    expect(Object.isFrozen(loan.payment_holidays)).toBe(true);
    for (const entry of [...listOf(loan.extra_payments), ...listOf(loan.payment_holidays)]) {
      expect(Object.isFrozen(entry)).toBe(true);
    }
  });

  it("the default [] lists of a loan without the fields are frozen too", () => {
    const loan = loanAt(parseWith(), 1);
    expect(loan.extra_payments).toEqual([]);
    expect(loan.payment_holidays).toEqual([]);
    expect(Object.isFrozen(loan.extra_payments)).toBe(true);
    expect(Object.isFrozen(loan.payment_holidays)).toBe(true);
  });
});

describe("DX14: config/example.json shows all four fields on one loan and none on another", () => {
  it("loads with ok: true; one loan returns its own values and another the defaults", () => {
    const { loans } = readJson("config/example.json") as { loans: JsonObject[] };
    const fieldsOn = (loan: JsonObject) => FIELDS.filter((key) => Object.hasOwn(loan, key)).length;
    const all = loans.findIndex((loan) => fieldsOn(loan) === 4);
    const none = loans.findIndex((loan) => fieldsOn(loan) === 0);
    expect(all, "a loan in the example carries all four fields").toBeGreaterThanOrEqual(0);
    expect(none, "a loan in the example carries none of the four fields").toBeGreaterThanOrEqual(0);

    const source = loans[all] as JsonObject;
    expect((source.extra_payments as Json[]).length, "at least one extra").toBeGreaterThanOrEqual(
      1,
    );
    expect(
      (source.payment_holidays as Json[]).length,
      "at least one holiday",
    ).toBeGreaterThanOrEqual(1);

    const result = loadConfig(repoPath("config/example.json"));
    expect(planOf(loanAt(result, all))).toEqual({
      after_extra_payment: source.after_extra_payment,
      after_payment_holiday: source.after_payment_holiday,
      extra_payments: source.extra_payments,
      payment_holidays: source.payment_holidays,
    });
    expect(planOf(loanAt(result, none))).toEqual(DEFAULTS);
  });
});
