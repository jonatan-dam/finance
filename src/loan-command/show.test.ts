// T146 loan command: show (src/loan-command/SPEC.md § Show, § Messages; criteria LC5, LC6 and LC7; examples K1 to K4, K14
// and K15). `run` also checks that show asks nothing, stores nothing, and does not use the clock or the stop signal.
import { existsSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNTS,
  damage,
  documentOf,
  type Entries,
  FACTS,
  factRate,
  JANUARY,
  loan,
  loanC,
  loanQ,
  machine,
  rateFact,
  run,
  S,
  store,
  storeRaw,
} from "../../tests/helpers/loan-command.js";

afterEach(removeTempDirs);

const ALL = ["show", AMOUNTS];
const K2_C = [
  "loan-c: compared, large difference, balance 10150.00 kr on 2030-02-28, forecast 10000.00 kr from 2030-01-31, payments 1, difference 150.00 kr",
  "loan-c: rate from payment 1: 12 %, config",
];
const K2_Q =
  "loan-q: no forecast, rate-unavailable, unknown-value, balance 10000.00 kr on 2030-02-28, forecast from 2030-02-10, example.loan_rate.p2";
const K3: Entries = {
  "loan-c": [
    ["2030-01-10", 1_200_000],
    ["2030-01-31", 1_100_000],
  ],
  "loan-q": [
    ["2030-01-10", 1_200_000],
    ["2030-03-31", 1_000_000],
  ],
};

describe("LC5 show, without amounts", () => {
  it("K1 a large difference, and a rate that is unknown", async () => {
    expect(await run(await machine({ stored: S }), ["show"])).toMatchObject({
      code: 0,
      err: [],
      out: [
        "loan-c: compared, large difference",
        "loan-q: no forecast, rate-unavailable, unknown-value",
      ],
    });
  });

  it("K3 a difference within the tolerance, and a large one", async () => {
    expect(await run(await machine({ stored: K3 }), ["show"])).toMatchObject({
      code: 0,
      err: [],
      out: ["loan-c: compared, within tolerance", "loan-q: compared, large difference"],
    });
  });

  it("K4 a first balance, and no balance", async () => {
    expect(await run(await machine({ stored: JANUARY }), ["show"])).toMatchObject({
      code: 0,
      err: [],
      out: ["loan-c: first balance", "loan-q: no balance"],
    });
  });

  it("without a store file every loan has no balance", async () => {
    const ran = await run(await machine(), ["show"]);
    expect(ran).toMatchObject({ code: 0, out: ["loan-c: no balance", "loan-q: no balance"] });
  });

  it("a difference of exactly the tolerance is not large, and one øre more is", async () => {
    // The forecast of K2 for 2030-02-28 is 1 000 000 øre; the tolerance is 5 000.
    for (const [balance, words] of [
      [1_005_000, "within tolerance"],
      [1_005_001, "large difference"],
      [995_000, "within tolerance"],
      [994_999, "large difference"],
    ] as const) {
      const stored = { "loan-c": [...(JANUARY["loan-c"] ?? []), ["2030-02-28", balance] as const] };
      const ran = await run(await machine({ loans: [loanC()], stored }), ["show"]);
      expect(ran).toMatchObject({ code: 0, out: [`loan-c: compared, ${words}`] });
    }
  });
});

/** Two balances in January and February 2030. */
const TWO: readonly (readonly [string, number])[] = [
  ["2030-01-31", 1_100_000],
  ["2030-02-28", 1_015_000],
];
const fromSeries = (value: JsonObject): readonly JsonObject[] => [
  rateFact("example.other_rate.p1", "2030-01-01", "2030-12-31", value),
];
const OTHER = factRate("example.other_rate");

/** Each `no forecast`: the loan, the facts, the two balances, the reason and what is added with amounts. */
const NO_FORECAST: readonly {
  readonly reason: string;
  readonly over: JsonObject;
  readonly facts?: readonly JsonObject[];
  readonly entries?: typeof TWO;
  readonly rate?: string;
}[] = [
  {
    reason: "rate-unavailable, unknown-series",
    over: factRate("example.absent"),
    rate: "example.absent",
  },
  {
    reason: "rate-unavailable, no-period",
    over: OTHER,
    facts: [rateFact("example.other_rate.p1", "2031-01-01", "2031-12-31")],
    rate: "example.other_rate",
  },
  {
    reason: "rate-unavailable, unknown-value",
    over: factRate("example.loan_rate"),
    entries: [
      ["2030-02-10", 1_100_000],
      ["2030-02-28", 1_000_000],
    ],
    rate: "example.loan_rate.p2",
  },
  {
    reason: "rate-unavailable, unit-mismatch",
    over: OTHER,
    facts: fromSeries({ unit: "days" }),
    rate: "example.other_rate.p1",
  },
  { reason: "invalid-input, annualRate", over: OTHER, facts: fromSeries({ value: "-1" }) },
  {
    reason: "term-ended",
    over: { term_months: 1 },
  },
  { reason: "payment-too-low", over: { amortisation: "annuity", monthly_payment_ore: 1 } },
  { reason: "invalid-terms, termMonths", over: { max_schedule_rows: 3 } },
];

describe("LC5 no forecast, with its reason", () => {
  it.each(NO_FORECAST)("$reason", async ({ reason, over, facts, entries = TWO, rate }) => {
    const plain = loan("loan-n", over);
    // A fixed payment replaces the term: config takes one or the other.
    if ("monthly_payment_ore" in over)
      for (const key of ["principal_ore", "term_months", "start_date"])
        Reflect.deleteProperty(plain, key);
    const setup = await machine({
      loans: [plain],
      stored: { "loan-n": entries },
      facts: facts ?? FACTS,
    });
    const line = `loan-n: no forecast, ${reason}`;
    expect(await run(setup, ["show"])).toMatchObject({ code: 0, err: [], out: [line] });
    const [from, to] = [entries[0]?.[0] ?? "", entries[1]?.[0] ?? ""];
    const kroner = entries === TWO ? "10150.00" : "10000.00";
    const more = `balance ${kroner} kr on ${to}, forecast from ${from}`;
    expect(await run(setup, ALL)).toMatchObject({
      code: 0,
      err: [],
      out: [`${line}, ${more}${rate === undefined ? "" : `, ${rate}`}`],
    });
  });
});

describe("LC6 show --show-amounts", () => {
  it("K2 the amounts, the days and a config rate; the fact of an unknown rate", async () => {
    const ran = await run(await machine({ stored: S }), ALL);
    expect(ran).toMatchObject({ code: 0, err: [], out: [...K2_C, K2_Q] });
  });

  it("K3 the rate of a fact with its label, and one that is carried on", async () => {
    const ran = await run(await machine({ stored: K3 }), ALL);
    expect(ran).toMatchObject({
      code: 0,
      err: [],
      out: [
        "loan-c: compared, within tolerance, balance 11000.00 kr on 2030-01-31, forecast 11000.00 kr from 2030-01-10, payments 1, difference 0.00 kr",
        "loan-c: rate from payment 1: 12 %, config",
        "loan-q: compared, large difference, balance 10000.00 kr on 2030-03-31, forecast 9000.00 kr from 2030-01-10, payments 3, difference 1000.00 kr",
        "loan-q: rate from payment 1: 6 %, fact example.loan_rate.p1 [L]",
        "loan-q: rate from payment 3: 6 %, fact example.loan_rate.p1 [L], carried on, unknown-value, example.loan_rate.p2",
      ],
    });
  });

  it("a rate that is carried on without a fact names only the reason", async () => {
    const setup = await machine({ stored: K3, facts: FACTS.slice(0, 1) });
    const { out } = await run(setup, ALL);
    expect(out.at(-1)).toBe(
      "loan-q: rate from payment 3: 6 %, fact example.loan_rate.p1 [L], carried on, no-period",
    );
  });

  it("K4 a first balance, and no balance", async () => {
    expect(await run(await machine({ stored: JANUARY }), ALL)).toMatchObject({
      code: 0,
      err: [],
      out: ["loan-c: first balance, balance 11000.00 kr on 2030-01-31", "loan-q: no balance"],
    });
  });

  it("a balance below the forecast has a difference with a minus sign", async () => {
    const stored = { "loan-c": [...(JANUARY["loan-c"] ?? []), ["2030-02-28", 985_000] as const] };
    const { out } = await run(await machine({ loans: [loanC()], stored }), ALL);
    expect(out[0]).toMatch(/, forecast 10000\.00 kr .*, difference -150\.00 kr$/);
  });

  it.each([
    { name: "K2", stored: S },
    { name: "K3", stored: K3 },
    { name: "K4", stored: JANUARY },
  ])("$name: each line of plain show begins the first line of its loan", async ({ stored }) => {
    const setup = await machine({ stored });
    const plain = await run(setup, ["show"]);
    const all = await run(setup, ALL);
    expect(plain.out).toHaveLength(2);
    const first = all.out.filter((line) => !line.includes(": rate from payment "));
    expect(first).toHaveLength(2);
    for (const [i, line] of plain.out.entries())
      expect(first[i] === line || first[i]?.startsWith(`${line}, `)).toBe(true);
    expect(all.code).toBe(plain.code);
  });

  it("shows a balance that is dated after today like any other", async () => {
    const stored: Entries = { "loan-c": [["2099-01-31", 1_100_000]] };
    const { code, out } = await run(await machine({ loans: [loanC()], stored }), ALL);
    expect(code).toBe(0);
    expect(out).toEqual(["loan-c: first balance, balance 11000.00 kr on 2099-01-31"]);
  });
});

describe("LC7 errors of one loan, a config without loans, and loans that are not in the config", () => {
  /** The largest balance, and one that the forecast from it cannot be compared with. */
  const TOO_LARGE: Entries = {
    "loan-c": [
      ["2030-01-10", Number.MAX_SAFE_INTEGER],
      ["2030-01-31", 1_100_000],
    ],
  };

  it("K14 out-of-range: the error line, code 2, and the line of the other loan", async () => {
    const setup = await machine({
      loans: [loanC({ term_months: 1 }), loanQ()],
      stored: { ...S, ...TOO_LARGE },
    });
    expect(await run(setup, ALL)).toMatchObject({
      code: 2,
      err: [],
      out: ["loan-c: error, out-of-range, balance 11000.00 kr on 2030-01-31", K2_Q],
    });
    expect(await run(setup, ["show"])).toMatchObject({
      code: 2,
      err: [],
      out: ["loan-c: error, out-of-range", "loan-q: no forecast, rate-unavailable, unknown-value"],
    });
  });

  it("amounts before the newest two balances that cannot be compared do not matter", async () => {
    const setup = await machine({
      loans: [loanC({ term_months: 1 })],
      stored: { "loan-c": [...(TOO_LARGE["loan-c"] ?? []), ["2030-02-28", 1_100_000]] },
    });
    const ran = await run(setup, ["show"]);
    expect(ran).toMatchObject({ code: 0, out: ["loan-c: no forecast, term-ended"] });
  });

  it.each(["stored-invalid", "storage"])(
    "%s: the error line for the first or the second loan, and the lines of the other",
    async (kind) => {
      for (const id of ["loan-c", "loan-q"]) {
        const setup = await machine({ stored: S });
        if (kind === "storage") damage(setup, id);
        else await storeRaw(setup, id, { ...documentOf(id, "2030-03-01", 1), balance: -1 });
        const line = `${id}: error, ${kind}`;
        const others = id === "loan-c" ? [line, K2_Q] : [...K2_C, line];
        expect(await run(setup, ALL)).toMatchObject({ code: 2, err: [], out: others });
        const plain = await run(setup, ["show"]);
        expect(plain.code).toBe(2);
        expect(plain.out).toHaveLength(2);
        expect(plain.out).toContain(line);
      }
    },
  );

  it("K15 without a loan: its line and 0, without a secret, a facts file or a store file", async () => {
    const setup = await machine({ loans: [] });
    rmSync(setup.factsPath);
    const env = { ...setup.env, FINANCE_SECRETS_DIR: undefined };
    for (const args of [["show"], ALL])
      expect(await run(setup, args, { env })).toMatchObject({
        code: 0,
        err: [],
        out: ["no loan is configured"],
      });
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("entries of a loan that is not in the config change no line", async () => {
    const setup = await machine({ stored: S });
    const before = await run(setup, ALL);
    await store(setup, { "loan-gone": [["2030-02-28", 1_100_000]] });
    await storeRaw(setup, "loan-old", { version: 9 });
    expect(await run(setup, ALL)).toEqual(before);
  });
});
