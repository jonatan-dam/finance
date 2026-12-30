// Helpers for the tests of the command `year-end` (T167; src/loan-command/SPEC.md § Year-end check, § Synthetic examples X1
// to X10). Test code only; nothing here is the implementation. The worlds are those of tests/helpers/loan-payments.ts. Every
// value is synthetic.
//
// `yearEnd` runs the command. After every run it checks, besides what `run` checks, that no row of the store has changed,
// that at most 6 questions were asked, and that nothing was on stdout when a question was asked.
import { expect } from "vitest";
import type { JsonObject } from "./json.js";
import {
  type Answer,
  loan,
  PREFIX_OF_Q,
  type Ran,
  rateFact,
  type RunOptions,
  type Setup,
} from "./loan-command.js";
import {
  D,
  inFirst,
  pay,
  payC,
  payQ,
  R1,
  type Row,
  row,
  rules,
  type World,
} from "./loan-payments.js";

/** The prompts of § Questions of `year-end`. */
export const ASK_DEBT =
  "tax return, debt of these loans at the end of the year, in kroner, or Enter if it is not there: ";
export const ASK_INTEREST =
  "tax return, interest of these loans in the year, in kroner, or Enter if it is not there: ";
export const BOTH = [ASK_DEBT, ASK_INTEREST] as const;
export const BAD_FIGURE =
  "the amount is not usable: write kroner without a sign, for example 1234567,89 or 1 234 567,89";
export const NOTHING_COMPARED = "nothing was compared";
export const NEEDS_TERMINAL = "year-end needs a terminal";
export const NOT_OVER = "the year is not over";

/** `now` of the examples. */
export const FEBRUARY = "2031-02-01T12:00:00Z";
export const yearArgs = (year: string, ...loans: readonly string[]): readonly string[] => [
  "year-end",
  year,
  ...loans,
];
export const X1_ARGS = yearArgs("2030", "loan-y");
export const X2_ARGS = yearArgs("2030", "loan-y", "loan-c");

export async function yearEnd(
  setup: Setup,
  args: readonly string[],
  o: RunOptions = {},
): Promise<Ran> {
  const ran = await pay(setup, args, { now: FEBRUARY, ...o });
  expect(ran.prompts.length, "how many questions").toBeLessThanOrEqual(6);
  for (const { out } of ran.moments) expect(out, "on stdout before the last answer").toEqual([]);
  return ran;
}

// ---- The data ----

export const payY = (over: JsonObject = {}): JsonObject =>
  loan("loan-y", { principal_ore: 2_400_000, term_months: 24, ...rules("000333"), ...over });

export const Y0: Row = { ...R1, id: "y0", day: "2030-01-01" };
/** Payments on the 20th of each month of 2030: `first` øre, then 1 000 less each month. */
const monthly = (name: string, kid: string, first: number): readonly Row[] =>
  Array.from({ length: 12 }, (_, i) => {
    const month = String(i + 1).padStart(2, "0");
    return row(`${name}${month}`, `2030-${month}-20`, -(first - i * 1_000), `KID ${kid}`);
  });
export const C_ROWS = monthly("c", "000111", 112_000);
export const Y_ROWS = monthly("y", "000333", 124_000);

export const IMPORTED = "2031-01-31";
const C_START = ["2030-01-10", 1_200_000] as const;
const C_BALANCES = [C_START, ["2030-12-31", 3_000]] as const;
export const Y_START = ["2030-01-10", 2_400_000] as const;
export const Y_SUMMER = ["2030-07-31", 1_700_000] as const;
const Y_END = ["2030-12-31", 1_200_000] as const;
const Y_BALANCES = [Y_START, Y_SUMMER, Y_END] as const;

/** The data of X1 and X2. */
export const WORLD: World = {
  loans: [payC(), payY()],
  balances: { "loan-c": C_BALANCES, "loan-y": Y_BALANCES },
  accounts: inFirst(IMPORTED, Y0, ...C_ROWS, ...Y_ROWS),
};

/** The data of X5, with this in `acc-002`; null for nothing. */
export const worldX5 = (second: World["accounts"][string] | null): World => ({
  loans: [payC(), payY(rules("000333", "acc-002"))],
  balances: { "loan-c": [C_START], "loan-y": Y_BALANCES },
  accounts: {
    ...inFirst(IMPORTED, Y0, ...C_ROWS),
    ...(second === null ? {} : { "acc-002": second }),
  },
});

// ---- The examples X1 to X8, and the last one of X9 ----

export type YearExample = {
  readonly name: string;
  readonly world: World;
  readonly args: readonly string[];
  readonly answers: readonly Answer[];
  readonly code: 0 | 2;
  readonly out: readonly string[];
};

/** Runs the example: exactly the two prompts, its lines and its code, and nothing on stderr. */
export async function expectExample(
  setup: Setup,
  { args, answers, code, out }: YearExample,
  o: RunOptions = {},
): Promise<void> {
  const ran = await yearEnd(setup, args, { answers, ...o });
  expect(ran).toMatchObject({ code, out, err: [], prompts: BOTH });
}

const Y_LINES = [
  "loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December 0",
  "loan-y: estimated interest 2220.00 kr, fees not in it 0.00 kr, gaps 0",
  "loan-y: rate 12 %, config",
];
const C_INTEREST = [
  "loan-c: estimated interest 780.00 kr, fees not in it 0.00 kr, gaps 0",
  "loan-c: rate 12 %, config",
];
const Y_GROUP = "year 2030: loan-y, amounts of whole loans";
const YC_GROUP = "year 2030: loan-y, loan-c, amounts of whole loans";

export const X1_DEBT =
  "year 2030: debt 12000.00 kr, tax return 12000.00 kr, app minus tax return 0.00 kr";
export const X1_INTEREST =
  "year 2030: estimated interest 2220.00 kr, tax return 2220.00 kr, app minus tax return 0.00 kr";
export const X3_DEBT = "year 2030: debt 12000.00 kr, tax return not given, no difference";
export const X3_INTEREST =
  "year 2030: estimated interest 2220.00 kr, tax return not given, no difference";
/** The lines of X1 before the two comparisons. */
export const X1_LOANS: readonly string[] = [Y_GROUP, ...Y_LINES];

export const X1: YearExample = {
  name: "X1",
  world: WORLD,
  args: X1_ARGS,
  answers: ["12 000,00", "2220"],
  code: 0,
  out: [...X1_LOANS, X1_DEBT, X1_INTEREST],
};
export const X2: YearExample = {
  name: "X2",
  world: WORLD,
  args: X2_ARGS,
  answers: ["12000", "3100,50"],
  code: 0,
  out: [
    YC_GROUP,
    ...Y_LINES,
    "loan-c: debt 30.00 kr, balance on 2030-12-31, later records up to 31 December 0",
    ...C_INTEREST,
    "year 2030: debt 12030.00 kr, tax return 12000.00 kr, app minus tax return 30.00 kr",
    "year 2030: estimated interest 3000.00 kr, tax return 3100.50 kr, app minus tax return -100.50 kr",
  ],
};
export const X3: YearExample = {
  ...X1,
  name: "X3",
  answers: ["", ""],
  out: [...X1_LOANS, X3_DEBT, X3_INTEREST],
};
export const X4: YearExample = {
  name: "X4",
  world: {
    ...WORLD,
    balances: { "loan-c": C_BALANCES, "loan-y": [Y_SUMMER, Y_END] },
    accounts: inFirst(
      IMPORTED,
      { ...Y0, day: "2030-01-02" },
      ...C_ROWS,
      ...Y_ROWS.filter(({ day }) => day !== "2030-06-20"),
      row("u1", "2030-06-20", -119_000, "PAYMENT"),
      row("b1", "2030-12-28", 113_000, "KID 000333", D),
    ),
  },
  args: X1_ARGS,
  answers: ["", "2220"],
  code: 0,
  out: [
    Y_GROUP,
    "loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December 0",
    "loan-y: estimated interest 750.00 kr, fees not in it 0.00 kr, gaps 5",
    "loan-y: gap, records from 2030-01-02 to 2031-01-31, needed from 2030-01-01 to 2031-01-04",
    "loan-y: gap, no payment for 2030-06-20",
    "loan-y: gap, unclear records 1",
    "loan-y: gap, payments without an estimate 7280.00 kr",
    "loan-y: gap, returned 1130.00 kr",
    "loan-y: rate 12 %, config",
    X3_DEBT,
    "year 2030: estimated interest 750.00 kr with gaps, tax return 2220.00 kr, app minus tax return -1470.00 kr",
  ],
};

/** The lines of `loan-c` in X5. */
export const X5_C: readonly string[] = [
  "loan-c: debt unknown, payment-after, newest balance 12000.00 kr on 2030-01-10",
  ...C_INTEREST,
];
/** The lines of X5, with this line about the interest of `loan-y`. */
const x5Lines = (interest: string): readonly string[] => [
  YC_GROUP,
  "loan-y: debt 12000.00 kr, balance on 2030-12-31, later records up to 31 December unknown",
  interest,
  ...X5_C,
  "year 2030: debt unknown, tax return 12030.00 kr, no difference",
  "year 2030: interest unknown, tax return 3000.00 kr, no difference",
];
export const X5: YearExample = {
  name: "X5",
  world: worldX5(null),
  args: X2_ARGS,
  answers: ["12030", "3000"],
  code: 0,
  out: x5Lines("loan-y: interest unknown, not imported"),
};
export const X6: YearExample = {
  ...X5,
  name: "X6",
  world: worldX5({ to: IMPORTED, spoiled: "record-invalid" }),
  code: 2,
  out: x5Lines("loan-y: error, interest unknown, not readable"),
};

/** X7 with these records and this gap. */
const x7 = (name: string, records: readonly Row[], gap: string): YearExample => ({
  name,
  world: {
    ...WORLD,
    balances: { "loan-c": C_BALANCES },
    accounts: inFirst(IMPORTED, ...records),
  },
  args: X1_ARGS,
  answers: ["", ""],
  code: 0,
  out: [
    Y_GROUP,
    "loan-y: debt unknown, no-balance",
    "loan-y: interest unknown, no-estimate, gaps 1",
    `loan-y: gap, ${gap}`,
    "year 2030: debt unknown, tax return not given, no difference",
    "year 2030: interest unknown, tax return not given, no difference",
  ],
});
export const X7 = x7("X7", [], "no booked record, needed from 2030-01-01 to 2031-01-04");
export const X7_WITH_Y0 = x7(
  "X7 with the record y0",
  [Y0],
  `no payment for ${Y_ROWS.map(({ day }) => day).join(", ")}`,
);
export const X8: YearExample = {
  name: "X8",
  world: {
    loans: [payQ({ fees_per_payment_ore: 5_000 })],
    facts: [
      rateFact(`${PREFIX_OF_Q}.p1`, "2030-01-01", "2030-01-31", { label: "L" }),
      rateFact(`${PREFIX_OF_Q}.p2`, "2030-02-01", "2030-12-31", { value: "12", label: "V" }),
    ],
    balances: {
      "loan-q": [
        ["2030-01-10", 1_200_000],
        ["2030-03-31", 0],
      ],
    },
    accounts: inFirst(
      IMPORTED,
      Y0,
      row("q1", "2030-01-20", -111_000, "KID 000222"),
      row("q2", "2030-02-20", -110_500, "KID 000222"),
      row("q3", "2030-03-20", -1_015_000, "KID 000222"),
    ),
  },
  args: yearArgs("2030", "loan-q"),
  answers: ["0", "365,00"],
  code: 0,
  out: [
    "year 2030: loan-q, amounts of whole loans",
    "loan-q: debt 0.00 kr, balance on 2030-03-31, later records up to 31 December 0",
    "loan-q: estimated interest 215.00 kr, fees not in it 150.00 kr, gaps 0",
    "loan-q: rate 6 %, fact example.loan_rate.p1 [L]",
    "loan-q: rate 12 %, fact example.loan_rate.p2 [V]",
    "year 2030: debt 0.00 kr, tax return 0.00 kr, app minus tax return 0.00 kr",
    "year 2030: estimated interest 215.00 kr, tax return 365.00 kr, app minus tax return -150.00 kr",
  ],
};
/** The last case of X9: the sum of the debts is more than Money can hold. */
export const X9_RANGE: YearExample = {
  ...X2,
  name: "X9 with a sum outside the safe range",
  world: {
    ...WORLD,
    balances: {
      "loan-c": [C_START, ["2030-12-31", Number.MAX_SAFE_INTEGER]],
      "loan-y": Y_BALANCES,
    },
  },
  code: 2,
  out: ["year 2030: error, out-of-range"],
};

export const YEAR_EXAMPLES: readonly YearExample[] = [
  ...[X1, X2, X3, X4, X5, X6, X7, X7_WITH_Y0, X8, X9_RANGE],
];
