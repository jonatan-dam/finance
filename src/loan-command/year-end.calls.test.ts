// T167 loan command, `year-end`: what it calls and in which order, and what an exception does (src/loan-command/SPEC.md
// § Reading for `year-end`, § Exit codes and failures of `year-end`; criterion LR10, of LR8 the exception from the store, and
// of LR11 the exceptions from src/loans). The functions of src/ingest and src/loans and the store are the real ones; a layer
// around them takes notes and can make one call throw.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  expectRefused,
  type Ran,
  type Setup,
  UNEXPECTED,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  build,
  inFirst,
  marked,
  payC,
  PRIVATE,
  row,
  rules,
  type World,
} from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BOTH,
  C_ROWS,
  IMPORTED,
  payY,
  WORLD,
  X1,
  X1_ARGS,
  X2,
  X6,
  X9_RANGE,
  Y0,
  Y_ROWS,
  yearArgs,
  yearEnd,
  type YearExample,
} from "../../tests/helpers/loan-year-end.js";
import type { LoanConfig } from "../config/index.js";
import type { OpenStoreOptions } from "../store/index.js";

const MARKER = "exceptionmark-t167x";
type Fault = {
  /** The function that throws. */
  readonly at: string;
  /** The account or the loan of the call that throws; every call when it is left out. */
  readonly id?: string;
  readonly error: Error;
};
const notes = vi.hoisted(() => ({
  on: false,
  /** Every noted call, with its account or loans. */
  calls: [] as string[],
  fault: null as { at: string; id?: string; error: Error } | null,
}));
/** Notes a call, and throws when it is the one that must. */
const hit = vi.hoisted(() => (at: string, id: string): void => {
  if (!notes.on) return;
  notes.calls.push(`${at} ${id}`);
  const { fault } = notes;
  if (fault?.at === at && (fault.id === undefined || fault.id === id)) throw fault.error;
});

vi.mock("../ingest/index.js", async (load) => {
  const real = await load<typeof import("../ingest/index.js")>();
  const storedImportedTo: typeof real.storedImportedTo = (imports, id) => {
    hit("day", id);
    return real.storedImportedTo(imports, id);
  };
  const storedRecords: typeof real.storedRecords = (imports, id) => {
    hit("records", id);
    return real.storedRecords(imports, id);
  };
  return { ...real, storedImportedTo, storedRecords };
});

vi.mock("../store/index.js", async (load) => {
  const real = await load<typeof import("../store/index.js")>();
  return {
    ...real,
    openStore: async (options: OpenStoreOptions) => {
      const opened = await real.openStore(options);
      if (!notes.on || !opened.ok) return opened;
      const { imports, loanBalances } = opened.value;
      return {
        ok: true,
        value: {
          ...opened.value,
          imports: {
            ...imports,
            state: (id: string) => {
              hit("state", id);
              return imports.state(id);
            },
            records: (id: string) => {
              hit("stored", id);
              return imports.records(id);
            },
          },
          loanBalances: {
            ...loanBalances,
            list: (id: string) => {
              hit("list", id);
              return loanBalances.list(id);
            },
          },
          close: () => {
            opened.value.close();
          },
        },
      };
    },
  };
});

vi.mock("../loans/index.js", async (load) => {
  const real = await load<typeof import("../loans/index.js")>();
  const loud =
    <A extends readonly unknown[], R>(at: string, f: (loan: LoanConfig, ...rest: A) => R) =>
    (loan: LoanConfig, ...rest: A): R => {
      hit(at, loan.id);
      return f(loan, ...rest);
    };
  const findLoanPayments: typeof real.findLoanPayments = (loans, records) => {
    hit("find", loans.map(({ id }) => id).join(" "));
    return real.findLoanPayments(loans, records);
  };
  const checkLoanYear: typeof real.checkLoanYear = (year, loans, figures, facts) => {
    hit("check", [String(year), ...loans.map(({ loan }) => loan.id)].join(" "));
    return real.checkLoanYear(year, loans, figures, facts);
  };
  return {
    ...real,
    findLoanPayments,
    checkLoanYear,
    readLoanBalances: loud("balances", real.readLoanBalances),
    divideLoanPayments: loud("divide", real.divideLoanPayments),
  };
});

const quiet = (): void => {
  Object.assign(notes, { on: false, calls: [], fault: null });
};
beforeEach(quiet);
afterEach(removeTempDirs);

/** The command with the notes on; they are in `notes.calls` after it, also `ask` when a question is asked, and `out`. */
async function noted(
  setup: Setup,
  { args, answers }: Pick<YearExample, "args" | "answers">,
  fault: Fault | null = null,
): Promise<Ran> {
  quiet();
  Object.assign(notes, { on: true, fault });
  const loud = answers.map(
    (answer): Answer =>
      (at) => {
        notes.calls.push("ask");
        return typeof answer === "function" ? answer(at) : answer;
      },
  );
  try {
    return await yearEnd(setup, args, {
      answers: loud,
      out: () => {
        notes.calls.push("out");
      },
      secret: [MARKER, ...Object.values(PRIVATE)],
    });
  } finally {
    notes.on = false;
  }
}
/** The noted calls of these functions, in order. */
const callsOf = (...names: readonly string[]): string[] =>
  notes.calls.filter((call) => names.includes(call.split(" ")[0] ?? ""));

const READS = ["list", "day", "state", "records", "stored"] as const;

describe("LR10 order and number of calls", () => {
  /**
   * `loan-c` and `loan-e` have acc-001, `loan-y` has acc-002, and for acc-004 of `loan-u` nothing is stored. No loan names
   * acc-003, which has a record.
   */
  const FOUR: World = {
    loans: [
      payC(),
      payY(rules("000333", "acc-002")),
      { ...payC(rules("000444")), id: "loan-e" },
      { ...payC(rules("000555", "acc-004")), id: "loan-u" },
    ],
    balances: WORLD.balances ?? {},
    accounts: {
      ...inFirst(IMPORTED, Y0, ...C_ROWS),
      "acc-002": { to: IMPORTED, records: Y_ROWS },
      "acc-003": { to: IMPORTED, records: [Y0] },
    },
  };

  it("`list` once for each loan in the group, in the order of the arguments, and for no other", async () => {
    const setup = await build(FOUR);
    expect((await noted(setup, X2)).code).toBe(0);
    expect(callsOf("list")).toEqual(["list loan-y", "list loan-c"]);
    expect((await noted(setup, X1)).code).toBe(0);
    expect(callsOf("list")).toEqual(["list loan-y"]);
  });

  it("each account that a configured loan names is read once, first its imported day and then its records, also with one loan in the group", async () => {
    const setup = await build(FOUR);
    for (const example of [X1, X2]) {
      expect((await noted(setup, example)).code).toBe(0);
      // Of an account without an import, the records need not be read.
      const reads = callsOf("day", "records").filter((call) => call !== "records acc-004");
      expect([...reads].sort()).toEqual(
        ["acc-001", "acc-002", "acc-004"]
          .flatMap((id) => (id === "acc-004" ? [`day ${id}`] : [`day ${id}`, `records ${id}`]))
          .sort(),
      );
      for (const id of ["acc-001", "acc-002"])
        expect(reads.indexOf(`day ${id}`)).toBeLessThan(reads.indexOf(`records ${id}`));
    }
  });

  it("the first question comes after the last read, `checkLoanYear` once after the last answer, and the lines after it", async () => {
    const setup = await build(FOUR);
    const { out } = await noted(setup, X2);
    const order = callsOf(...READS, "ask", "check", "out");
    const first = order.indexOf("ask");
    expect(first).toBeGreaterThan(0);
    expect(order.slice(0, first).every((call) => READS.some((name) => call.startsWith(name)))).toBe(
      true,
    );
    expect(order.slice(first)).toEqual([
      "ask",
      "ask",
      "check 2030 loan-y loan-c",
      ...out.map(() => "out"),
    ]);
  });

  it("without a last answer `checkLoanYear` is not called", async () => {
    const ran = await noted(await build(FOUR), { args: X1_ARGS, answers: ["12000", null] });
    expect(ran.code).toBe(2);
    expect(callsOf("ask", "check", "out")).toEqual(["ask", "ask"]);
  });

  it("the payments are found once, for every configured loan whose account was read, also outside the group", async () => {
    await noted(await build(FOUR), X1);
    expect(callsOf("find")).toEqual(["find loan-c loan-y loan-e"]);
  });
});

describe("LR10 records that fit a loan outside the group", () => {
  const gapsOf = (ran: Ran): readonly string[] =>
    ran.out.filter((line) => line.startsWith("loan-y: gap, "));

  it("one without a KID, which also fits `loan-c` in part, is an unclear record of `loan-y`; the payments of `loan-c` are not", async () => {
    const world = {
      ...WORLD,
      accounts: inFirst(
        IMPORTED,
        Y0,
        ...C_ROWS,
        ...Y_ROWS,
        row("u1", "2030-06-21", -100, "PAYMENT"),
      ),
    };
    const ran = await noted(await build(world), X1);
    expect(ran.code).toBe(0);
    expect(gapsOf(ran)).toEqual(["loan-y: gap, unclear records 1"]);
    // Without it there is no gap at all, while the payments of `loan-c` are there.
    expect(gapsOf(await noted(await build(WORLD), X1))).toEqual([]);
  });

  it("those that also fit a loan outside the group completely are unclear, and no payments of `loan-y`", async () => {
    const loans = [...(WORLD.loans ?? []), { ...payY(), id: "loan-e" }];
    const ran = await noted(await build({ ...WORLD, loans }), X1);
    expect(ran.code).toBe(0);
    expect(gapsOf(ran)).toContain("loan-y: gap, unclear records 12");
  });
});

describe("LR8 an exception from the store or while an account is read", () => {
  it.each(["state", "stored", "day", "records"])(
    "from `%s` for the account of `loan-y`: X6, `not readable` and 2",
    async (at) => {
      const world: World = {
        ...X6.world,
        accounts: { ...X6.world.accounts, "acc-002": { to: IMPORTED, records: Y_ROWS } },
      };
      const fault = { at, id: "acc-002", error: new TypeError(MARKER) };
      const setup = await build(world);
      expect(await noted(setup, X6, fault)).toMatchObject({
        code: 2,
        out: X6.out,
        err: [],
        prompts: BOTH,
      });
      // Without the exception the account can be read.
      expect((await noted(setup, X6)).code).toBe(0);
    },
  );

  it("an account of a loan outside the group changes nothing: X1 with `loan-e` of acc-002", async () => {
    const loans = [...(WORLD.loans ?? []), { ...payC(rules("000444", "acc-002")), id: "loan-e" }];
    const fault = { at: "state", id: "acc-002", error: new Error(MARKER) };
    const ran = await noted(await build({ ...WORLD, loans }), X1, fault);
    expect(ran).toMatchObject({ code: 0, out: X1.out, err: [] });
  });

  it("LR3 from `list`: the refusal with `storage`, and no question", async () => {
    const fault = { at: "list", id: "loan-c", error: new Error(MARKER) };
    expectRefused(
      await noted(await build(WORLD), X2, fault),
      "loan-c: the stored balances cannot be read: storage",
    );
  });
});

describe("LR10 and LR11 exceptions from src/loans", () => {
  /** For the last loan of X2, when the lines of the first could have been written. */
  const FUNCTIONS = [
    { at: "find" },
    { at: "balances", id: "loan-c" },
    { at: "divide", id: "loan-c" },
    { at: "check" },
  ];

  it.each(FUNCTIONS)(
    "a TypeError from the function `$at` gives `unexpected error`, 1 and nothing on stdout, also with markers in every private text",
    async (where) => {
      const fault = { ...where, error: new TypeError(`synthetic ${MARKER}`) };
      const setup = await build(marked(WORLD));
      const ran = await noted(setup, X2, fault);
      expect(ran).toMatchObject({ code: 1, out: [], err: [UNEXPECTED] });
    },
  );

  it.each(FUNCTIONS.slice(2))(
    "a RangeError from the function `$at` gives the one line `out-of-range` and 2",
    async (where) => {
      const fault = { ...where, error: new RangeError(`synthetic ${MARKER}`) };
      const ran = await noted(await build(WORLD), X2, fault);
      expect(ran).toMatchObject({ code: 2, out: X9_RANGE.out, err: [], prompts: BOTH });
    },
  );

  it("a RangeError from finding the payments has no line of its own: `unexpected error` and 1", async () => {
    const fault = { at: "find", error: new RangeError(MARKER) };
    const ran = await noted(await build(WORLD), X1, fault);
    expect(ran).toMatchObject({ code: 1, out: [], err: [UNEXPECTED] });
  });

  it("the line `out-of-range` has the year as it was typed", async () => {
    const fault = { at: "check", error: new RangeError(MARKER) };
    const example = { args: yearArgs("0987", "loan-y"), answers: ["", ""] };
    const ran = await noted(await build(WORLD), example, fault);
    expect(ran).toMatchObject({ code: 2, out: ["year 0987: error, out-of-range"], err: [] });
  });
});
