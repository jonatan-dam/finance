// T164 loan command, `payments`: its lines and exit codes (src/loan-command/SPEC.md § Reading for `payments`, § Lines of
// `payments`, § Exit codes of `payments`; criteria LY4 to LY7, LY9 and LY10; examples V1 to V8). `pay` also checks that the
// store file is closed, that no row of it has changed, and that nothing was asked.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { damage, loanC } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Account,
  ALL,
  build,
  type Example,
  FORMS,
  inFirst,
  P,
  pay,
  payC,
  payQ,
  PLAIN,
  Q_CLEAR,
  R,
  R1,
  R2,
  R4,
  R7,
  R8,
  row,
  type Row,
  rules,
  shows,
  START,
  V1_V2,
  V3,
  V3_ALL,
  V3_PLAIN,
  V4,
  V5,
  V5_WITH_V6,
  V6,
  V7,
  V8,
  V8_RECORDS,
  type World,
  worldV3,
  worldV8,
} from "../../tests/helpers/loan-payments.js";

afterEach(removeTempDirs);

/** Both forms give exactly the lines and the code of the example. */
async function expectExample({ world, code, plain, all }: Example): Promise<void> {
  const setup = await build(world);
  expect(await pay(setup, PLAIN)).toMatchObject(shows(code, ...plain));
  expect(await pay(setup, ALL)).toMatchObject(shows(code, ...all));
}

/** The lines and the code of one form in a new world. */
const linesOf = async (world: World, form: readonly string[] = ALL) => {
  const { code, out, err } = await pay(await build(world), form);
  return { code, out, err };
};

describe("LY4 `payments`", () => {
  it("V1 gives exactly the stated lines and 0", async () => {
    expect(await linesOf(V1_V2.world, PLAIN)).toEqual(shows(0, ...V1_V2.plain));
  });
});

describe("LY5 `payments --show-amounts`", () => {
  it("V2 gives exactly the stated lines and 0", async () => {
    expect(await linesOf(V1_V2.world)).toEqual(shows(0, ...V1_V2.all));
  });

  it("without stored balances: no estimate, no-balance; `paid` is `without estimate`; the numbers of V1", async () => {
    const world = { ...V1_V2.world, balances: {} };
    expect(await linesOf(world, PLAIN)).toEqual(shows(0, ...V1_V2.plain));
    const { code, out } = await linesOf(world);
    expect(code).toBe(0);
    const numbers = out.filter((line) => /: payments \d/.test(line));
    expect(numbers).toEqual(V1_V2.all.filter((line) => /: payments \d/.test(line)));
    expect(out.filter((line) => /: payment \d/.test(line))).toEqual([
      "loan-c: payment 1120.00 kr on 2030-01-20, due 2030-01-20, no estimate, no-balance",
      "loan-c: payment 1110.00 kr on 2030-02-20, due 2030-02-20, no estimate, no-balance",
      "loan-q: payment 1060.00 kr on 2030-01-21, due 2030-01-20, no estimate, no-balance",
      "loan-q: payment 1055.00 kr on 2030-02-20, due 2030-02-20, no estimate, no-balance",
      "loan-q: payment 1050.00 kr on 2030-03-20, due 2030-03-20, no estimate, no-balance",
    ]);
    const nothing = "estimate: fee 0.00 kr, interest 0.00 kr, principal 0.00 kr";
    expect(out.filter((line) => line.includes(": year "))).toEqual([
      `loan-c: year 2030 (in part), paid 2230.00 kr, without estimate 2230.00 kr, returned 0.00 kr, unclear 1, missing 1, ${nothing}`,
      `loan-q: year 2030 (in part), paid 3165.00 kr, without estimate 3165.00 kr, returned 50.00 kr, unclear 1, missing 0, ${nothing}`,
    ]);
  });

  it("a payment after a return has `no estimate, after-return`, and one above the balance `no estimate, above-balance`", async () => {
    const world: World = {
      loans: [payC(), payQ()],
      balances: { ...START, "loan-q": [["2030-01-10", 100_000]] },
      accounts: inFirst(
        "2030-04-05",
        ...[R1, R2, { ...R8, id: "r9", day: "2030-01-25", description: "KID 000111" }, R4],
        row("r3", "2030-01-20", -106_000, "KID 000222"),
      ),
    };
    const { out } = await linesOf(world);
    expect(out).toContain("loan-c: return 50.00 kr on 2030-01-25");
    expect(out).toContain(
      "loan-c: payment 1110.00 kr on 2030-02-20, due 2030-02-20, no estimate, after-return",
    );
    expect(out).toContain(
      "loan-q: payment 1060.00 kr on 2030-01-20, due 2030-01-20, no estimate, above-balance",
    );
  });

  it("a fee is shown as a part of the estimate and of the year", async () => {
    const world = { ...V1_V2.world, loans: [payC({ fees_per_payment_ore: 5_000 })] };
    const { out } = await linesOf(world);
    expect(out).toContain(
      "loan-c: payment 1120.00 kr on 2030-01-20, due 2030-01-20, estimate from the balance on 2030-01-10: fee 50.00 kr, interest 120.00 kr, principal 950.00 kr",
    );
    expect(out.find((line) => line.includes(": year "))).toContain("estimate: fee 100.00 kr, ");
  });
});

describe("LY6 accounts that were not imported or cannot be read", () => {
  const to = "2030-04-05";

  it("V3 gives the stated lines and 2, with both forms", () => expectExample(V3));

  const THIRD: readonly {
    readonly name: string;
    readonly account: Account | null;
    readonly line: string;
    readonly code: 0 | 2;
  }[] = [
    {
      name: "a stored import state that is not valid",
      account: { to, records: [R2], spoiled: "state-invalid" },
      line: "loan-e: error, payments unknown, stored-invalid",
      code: 2,
    },
    {
      name: "a stored import state that cannot be opened",
      account: { to, records: [R2], spoiled: "state-damaged" },
      line: "loan-e: error, payments unknown, storage",
      code: 2,
    },
    {
      name: "a record that cannot be opened",
      account: { to, records: [R2, R4], spoiled: "record-damaged" },
      line: "loan-e: error, payments unknown, storage",
      code: 2,
    },
    {
      name: "stored records and no imported day",
      account: { to: null, records: [R2, R4] },
      line: "loan-e: payments unknown, not imported",
      code: 0,
    },
    {
      name: "nothing stored",
      account: null,
      line: "loan-e: payments unknown, not imported",
      code: 0,
    },
  ];
  it.each(THIRD)("$name: `$line`, and $code", async ({ account, line, code }) => {
    const setup = await build(worldV3(account));
    expect(await pay(setup, PLAIN)).toMatchObject(shows(code, ...V3_PLAIN, line));
    expect(await pay(setup, ALL)).toMatchObject(shows(code, ...V3_ALL, line));
  });

  it.each([
    { spoiled: "state-invalid", line: "error, payments unknown, stored-invalid", code: 2 },
    { spoiled: "record-damaged", line: "error, payments unknown, storage", code: 2 },
    { spoiled: null, line: "payments unknown, not imported", code: 0 },
  ] as const)(
    "two loans of one such account each have the line `$line`",
    async ({ spoiled, line, code }) => {
      const account: Account =
        spoiled === null ? { to: null, records: [R2] } : { to, records: [R2], spoiled };
      const setup = await build({ accounts: { "acc-001": account } });
      for (const form of FORMS)
        expect(await pay(setup, form)).toMatchObject(
          shows(code, `loan-c: ${line}`, `loan-q: ${line}`),
        );
    },
  );
});

describe("LY7 unclear records and covered days", () => {
  it("V4 gives the stated lines and 0, with both forms", () => expectExample(V4));
  it("V5 gives the stated lines and 0, with both forms", () => expectExample(V5));

  /** `loan-c` alone, with these detection rules besides its account. */
  const only = (matchers: JsonObject, ...records: readonly Row[]): World => ({
    loans: [loanC({ detection: { from_account: "acc-001", ...matchers } })],
    accounts: inFirst("2030-04-05", ...records),
  });
  const unclearLines = (out: readonly string[]): string[] =>
    out.filter((line) => line.startsWith("loan-c: unclear "));

  it("records with the same <why> share one line, those with another have their own, each followed by its records", async () => {
    const byKid = (id: string, day: string, amount: number): Row =>
      row(id, day, amount, "KID 000111", { ...P, creditor_account: null });
    const byAccount = (id: string, day: string, amount: number): Row =>
      row(id, day, amount, "PAYMENT");
    const world = only(
      { payee_account: "0000.00.00001", kid: "000111" },
      byAccount("r1", "2030-01-20", -112_000),
      byKid("r2", "2030-02-20", -111_000),
      byAccount("r3", "2030-03-20", -110_000),
      byKid("r4", "2030-03-21", 7_000),
    );
    const plain = await linesOf(world, PLAIN);
    expect(plain).toEqual(
      shows(
        0,
        "loan-c: payments 0, returns 0, unclear 4, missing 3",
        "loan-c: unclear 2, kid not found",
        "loan-c: unclear 2, payee_account not found",
      ),
    );
    const { code, out } = await linesOf(world);
    expect(code).toBe(0);
    expect(unclearLines(out)).toEqual([
      "loan-c: unclear 2, kid not found",
      "loan-c: unclear payment 1120.00 kr on 2030-01-20",
      "loan-c: unclear payment 1100.00 kr on 2030-03-20",
      "loan-c: unclear 2, payee_account not found",
      "loan-c: unclear payment 1110.00 kr on 2030-02-20",
      "loan-c: unclear return 70.00 kr on 2030-03-21",
    ]);
    // Nothing comes after the unclear lines.
    expect(out.slice(-6)).toEqual(unclearLines(out));
  });

  const NOTHING = { ...P, creditor_account: null };
  it.each([
    { fits: "payee_account", text: "PAYMENT", fields: P, why: "kid and payee_name_contains" },
    {
      fits: "kid",
      text: "KID 000111",
      fields: NOTHING,
      why: "payee_account and payee_name_contains",
    },
    {
      fits: "payee_name_contains",
      text: "TO EXAMPLE LENDER",
      fields: NOTHING,
      why: "payee_account and kid",
    },
  ])(
    "a loan with all three matchers, of which $fits fits: `$why not found`",
    async ({ text, fields, why }) => {
      const matchers = {
        payee_account: "0000.00.00001",
        kid: "000111",
        payee_name_contains: "Example Lender",
      };
      const world = only(matchers, row("r2", "2030-01-20", -112_000, text, fields));
      const { code, out } = await linesOf(world, PLAIN);
      expect(code).toBe(0);
      expect(unclearLines(out)).toEqual([`loan-c: unclear 1, ${why} not found`]);
    },
  );

  it("each other candidate is named with `also`, in the order of the candidates and not of the config", async () => {
    const loans = ["loan-z", "loan-a", "loan-m"].map((id) => ({ ...payC(), id }));
    const { out } = await linesOf(
      { loans, balances: {}, accounts: inFirst("2030-02-01", R2) },
      PLAIN,
    );
    expect(out.filter((line) => line.includes(": unclear "))).toEqual([
      "loan-z: unclear 1, every rule fits, also loan-a, also loan-m",
      "loan-a: unclear 1, every rule fits, also loan-m, also loan-z",
      "loan-m: unclear 1, every rule fits, also loan-a, also loan-z",
    ]);
  });

  it("the only booked record is after the imported day: `missing` is `unknown`, and the payment is counted and shown", async () => {
    const world: World = { loans: [payC()], accounts: inFirst("2030-02-19", R4) };
    const line = "loan-c: payments 1, returns 0, unclear 0, missing unknown";
    expect(await linesOf(world, PLAIN)).toEqual(shows(0, line));
    expect(await linesOf(world)).toEqual(
      shows(
        0,
        `${line}, no booked record up to 2030-02-19`,
        "loan-c: year 2030 (in part), paid 1110.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing unknown, estimate: fee 0.00 kr, interest 240.00 kr, principal 870.00 kr",
        "loan-c: payment 1110.00 kr on 2030-02-20, due 2030-02-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 240.00 kr, principal 870.00 kr",
      ),
    );
  });

  it("a booked record on the imported day itself is covered", async () => {
    const world: World = { loans: [payC()], accounts: inFirst("2030-02-20", R4) };
    const { out } = await linesOf(world);
    expect(out[0]).toBe(
      "loan-c: payments 1, returns 0, unclear 0, missing 0, records from 2030-02-20 to 2030-02-20",
    );
  });

  it("the covered days start at the earliest booked record of the account, whatever it is for; a pending or vanished one does not count", async () => {
    const early = [
      { ...R1, id: "r0", day: "2030-01-02", status: "pending" },
      { ...R1, id: "r01", day: "2030-01-03", status: "vanished" },
    ] as const;
    // The earliest booked record is neither the first by id nor a payment on the loan.
    const records = [...early, R2, { ...R1, id: "r9" }];
    const world: World = { loans: [payC()], accounts: inFirst("2030-02-10", ...records) };
    const { out } = await linesOf(world);
    expect(out[0]).toBe(
      "loan-c: payments 1, returns 0, unclear 0, missing 0, records from 2030-01-05 to 2030-02-10",
    );
    const none: World = { loans: [payC()], accounts: inFirst("2030-02-10", ...early) };
    expect((await linesOf(none)).out).toEqual([
      "loan-c: payments 0, returns 0, unclear 0, missing unknown, no booked record up to 2030-02-10",
    ]);
  });
});

describe("LY9 one loan with an error", () => {
  it("V6 gives the stated lines and 2, with both forms", () => expectExample(V6));
  it("V7 gives the stated lines and 2, with both forms", () => expectExample(V7));

  it("V6 with balances of loan-c that cannot be opened has `storage` in its place", async () => {
    const setup = await build(V1_V2.world);
    damage(setup, "loan-c");
    const line = "loan-c: error, balances, storage";
    expect(await pay(setup, PLAIN)).toMatchObject(shows(2, line, ...V6.plain.slice(1)));
    expect(await pay(setup, ALL)).toMatchObject(shows(2, line, ...V6.all.slice(1)));
  });

  it("V6 with KID 000111 in r7, which loan-c then fits completely: loan-q has `unclear 0` and no unclear line", async () => {
    const records = R.map((r) => (r === R7 ? { ...R7, description: "KID 000111" } : r));
    await expectExample({
      ...V6,
      world: { ...V6.world, accounts: inFirst("2030-04-05", ...records) },
      plain: [...V6.plain.slice(0, 1), ...Q_CLEAR.plain],
      all: [...V6.all.slice(0, 1), ...Q_CLEAR.all],
    });
  });

  it("V5's records and rules with the balance of V6: loan-q has the lines of V5 and no payment", () =>
    expectExample(V5_WITH_V6));
});

describe("LY10 years", () => {
  const [EARLY, FIRST, SECOND] = V8_RECORDS;
  const yearLines = async (world: World): Promise<string[]> =>
    (await linesOf(world)).out
      .filter((line) => line.includes(": year "))
      .map((line) => line.replace(/, without.*, unclear/, ", … unclear"));

  it("V8 gives the stated lines and 0, with both forms", () => expectExample(V8));

  it.each([
    { to: "2030-12-31", first: "2030-01-01", part: " (in part)" },
    { to: "2031-01-01", first: "2030-01-01", part: "" },
    { to: "2031-01-01", first: "2030-01-02", part: " (in part)" },
  ])(
    "without the payment of 2031, the first record on $first and the imported day $to: 2030$part",
    async ({ to, first, part }) => {
      const world = worldV8(to, { ...EARLY, day: first }, FIRST);
      const { code, out } = await linesOf(world);
      expect(code).toBe(0);
      expect(out.filter((line) => line.includes(": year "))).toEqual([
        `loan-c: year 2030${part}, paid 1120.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr`,
      ]);
    },
  );

  it("a payment on 2031-01-02 with the due day 2030-12-20 counts in 2031", async () => {
    const { out } = await linesOf(
      worldV8("2031-02-01", EARLY, { ...FIRST, day: "2031-01-02" }, SECOND),
    );
    expect(out.slice(1, 3)).toEqual([
      "loan-c: year 2031 (in part), paid 2230.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 230.00 kr, principal 2000.00 kr",
      "loan-c: payment 1120.00 kr on 2031-01-02, due 2030-12-20, estimate from the balance on 2030-12-10: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr",
    ]);
  });

  it("a year has a line for only an unclear record, a missing payment day or a return, and none for nothing; `missing` is of the year", async () => {
    const world: World = {
      ...worldV8(
        "2033-06-01",
        { ...R7, day: "2029-06-15" },
        { ...R8, day: "2033-03-20", description: "KID 000111" },
      ),
      // Paid off in January 2031, so that no later payment day is missing.
      balances: {
        "loan-c": [
          ["2030-12-10", 1_200_000],
          ["2031-01-10", 0],
        ],
      },
    };
    expect(await yearLines(world)).toEqual([
      "loan-c: year 2029 (in part), paid 0.00 kr, … unclear 1, missing 0, estimate: fee 0.00 kr, interest 0.00 kr, principal 0.00 kr",
      "loan-c: year 2030, paid 0.00 kr, … unclear 0, missing 1, estimate: fee 0.00 kr, interest 0.00 kr, principal 0.00 kr",
      "loan-c: year 2033 (in part), paid 0.00 kr, … unclear 0, missing 0, estimate: fee 0.00 kr, interest 0.00 kr, principal 0.00 kr",
    ]);
  });

  it("the missing payment days are ascending and counted in the year they are in", async () => {
    const { out } = await linesOf(worldV8("2031-03-15", EARLY));
    expect(out[0]).toBe(
      "loan-c: payments 0, returns 0, unclear 0, missing 3, records from 2030-01-01 to 2031-03-15",
    );
    expect(out.slice(1, 3).map((line) => /year (\d+).*missing (\d+)/.exec(line)?.slice(1))).toEqual(
      [
        ["2030", "1"],
        ["2031", "2"],
      ],
    );
    expect(out.slice(3)).toEqual([
      "loan-c: no payment for 2030-12-20",
      "loan-c: no payment for 2031-01-20",
      "loan-c: no payment for 2031-02-20",
    ]);
  });
});

describe("LY6 two accounts that were both read", () => {
  it("a record of one account changes nothing for the loan of the other", async () => {
    const other = payQ(rules("000222", "acc-002"));
    const world: World = {
      loans: [payC(), other],
      accounts: {
        ...inFirst("2030-04-05", R1, R2, R4),
        "acc-002": { to: "2030-04-05", records: [R7] },
      },
    };
    const { out } = await linesOf(world, PLAIN);
    expect(out).toEqual([
      "loan-c: payments 2, returns 0, unclear 0, missing 1",
      "loan-q: payments 0, returns 0, unclear 1, missing 0",
      "loan-q: unclear 1, kid not found",
    ]);
  });
});
