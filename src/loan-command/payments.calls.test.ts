// T164 loan command, `payments`: what it calls and in which order, and what an exception does (src/loan-command/SPEC.md
// § Reading for `payments`, § Failures; criteria LY6, LY8, LY11 and LY12). The functions of src/ingest and src/loans and the
// store are the real ones; a layer around them takes notes and can make one call throw.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Ran, run, type Setup, UNEXPECTED } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL,
  build,
  FORMS,
  importInto,
  inFirst,
  marked,
  pay,
  payC,
  payQ,
  PLAIN,
  R1,
  R2,
  R4,
  R7,
  row,
  rules,
  shows,
  V1_V2,
  V3_PLAIN,
  V4,
  V6,
  V7,
  V8,
  type World,
  worldV3,
} from "../../tests/helpers/loan-payments.js";
import type { LoanConfig } from "../config/index.js";
import type { OpenStoreOptions } from "../store/index.js";

const MARKER = "exceptionmark-t164x";
type Fault = {
  /** The function that throws. */
  readonly at: string;
  /** The account or the loan of the call that throws; every call when it is left out. */
  readonly id?: string;
  readonly error: Error;
};
const notes = vi.hoisted(() => ({
  on: false,
  /** Every noted call, with its account or loan. */
  calls: [] as string[],
  fault: null as { at: string; id?: string; error: Error } | null,
  /** Runs once, after the first read of an account has ended. */
  afterFirstRead: null as (() => Promise<void>) | null,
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
  const between = async (): Promise<void> => {
    const run = notes.afterFirstRead;
    notes.afterFirstRead = null;
    if (run === null) return;
    notes.on = false;
    await run();
    notes.on = true;
  };
  const storedImportedTo: typeof real.storedImportedTo = async (imports, id) => {
    hit("day", id);
    const result = await real.storedImportedTo(imports, id);
    await between();
    return result;
  };
  const storedRecords: typeof real.storedRecords = async (imports, id) => {
    hit("records", id);
    const result = await real.storedRecords(imports, id);
    await between();
    return result;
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
              if (notes.fault?.at === "state") hit("state", id);
              return imports.state(id);
            },
            records: (id: string) => {
              if (notes.fault?.at === "stored") hit("stored", id);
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
  return {
    ...real,
    findLoanPayments,
    readLoanBalances: loud("balances", real.readLoanBalances),
    divideLoanPayments: loud("divide", real.divideLoanPayments),
    missingLoanPayments: loud("missing", real.missingLoanPayments),
    totalLoanPayments: loud("total", real.totalLoanPayments),
  };
});

const quiet = (): void => {
  Object.assign(notes, { on: false, calls: [], fault: null, afterFirstRead: null });
};
beforeEach(quiet);
afterEach(removeTempDirs);

type Noted = {
  readonly fault?: Fault;
  readonly afterFirstRead?: () => Promise<void>;
  readonly out?: (line: string) => void;
};
/** One form of the command with the notes on; they are in `notes.calls` after it, also each line on stdout as `out`. */
async function noted(setup: Setup, form: readonly string[], o: Noted = {}): Promise<Ran> {
  quiet();
  Object.assign(notes, {
    on: true,
    fault: o.fault ?? null,
    afterFirstRead: o.afterFirstRead ?? null,
  });
  try {
    return await pay(setup, form, {
      out: (line) => {
        notes.calls.push("out");
        o.out?.(line);
      },
      secret: [MARKER],
    });
  } finally {
    notes.on = false;
  }
}
/** The noted calls of these functions, in order. */
const callsOf = (...names: readonly string[]): string[] =>
  notes.calls.filter((call) => names.includes(call.split(" ")[0] ?? ""));

describe("LY8 order and number of calls", () => {
  const to = "2030-04-05";
  /** Two loans of acc-002, one of acc-001, one of acc-004 without an import, and records in acc-003, which no loan names. */
  const WORLD: World = {
    loans: [
      payQ(rules("000222", "acc-002")),
      payC(),
      { ...payC(rules("000333", "acc-002")), id: "loan-e" },
      { ...payC(rules("000444", "acc-004")), id: "loan-u" },
    ],
    accounts: {
      ...inFirst(to, R1, R2),
      "acc-002": { to, records: [R7] },
      "acc-003": { to, records: [R4] },
    },
  };

  it("each account is read once, in the order in which the loans name them, first its day and then its records; `list` once per loan; `out` after the last read", async () => {
    const setup = await build(WORLD);
    for (const form of FORMS) {
      const ran = await noted(setup, form);
      expect(ran.code).toBe(0);
      expect(callsOf("day", "records")).toEqual([
        "day acc-002",
        "records acc-002",
        "day acc-001",
        "records acc-001",
        "day acc-004",
      ]);
      expect(callsOf("list")).toEqual(["list loan-q", "list loan-c", "list loan-e"]);
      const reads = callsOf("day", "records", "list", "out");
      expect(reads.indexOf("out")).toBe(8);
      expect(reads.slice(8)).toEqual(ran.out.map(() => "out"));
    }
  });

  it("the records are not read when the imported day gives an error, and `list` is not called for a loan of such an account", async () => {
    const setup = await build({
      accounts: { "acc-001": { to, records: [R2], spoiled: "state-invalid" } },
    });
    for (const form of FORMS) {
      expect((await noted(setup, form)).code).toBe(2);
      expect(callsOf("day", "records", "list")).toEqual(["day acc-001"]);
    }
  });

  it("the payments are found once for all loans whose account was read, in config order, also a loan whose balances cannot be read", async () => {
    const setup = await build({ ...WORLD, invalidBalanceOf: "loan-c" });
    for (const form of FORMS) {
      expect((await noted(setup, form)).code).toBe(2);
      expect(callsOf("find")).toEqual(["find loan-q loan-c loan-e"]);
    }
  });

  it("without covered days the missing payments are not asked for", async () => {
    const setup = await build(V4.world);
    for (const form of FORMS) {
      expect((await noted(setup, form)).code).toBe(0);
      expect(callsOf("divide", "missing")).toEqual(["divide loan-c", "divide loan-q"]);
    }
  });

  it("the totals are asked for once for each year that is shown", async () => {
    const setup = await build(V8.world);
    await noted(setup, ALL);
    expect(callsOf("total")).toEqual(["total loan-c", "total loan-c"]);
  });

  it("an import between the two reads of an account never makes a payment day missing that it paid", async () => {
    const MARCH = row("r9", "2030-03-20", -110_000, "KID 000111");
    const world: World = { loans: [payC()], accounts: inFirst("2030-03-10", R1, R2, R4) };
    // The same data without an import between the reads: the payment day of March is missing once it is covered.
    const later = { ...world, accounts: inFirst(to, R1, R2, R4) };
    expect(await noted(await build(later), PLAIN)).toMatchObject(
      shows(0, "loan-c: payments 2, returns 0, unclear 0, missing 1"),
    );

    const setup = await build(world);
    quiet();
    Object.assign(notes, {
      on: true,
      afterFirstRead: () => importInto(setup, "acc-001", { to, records: [MARCH] }),
    });
    // Not with `pay`, which checks that no row of the store has changed.
    const { code, out } = await run(setup, ALL);
    expect(code).toBe(0);
    expect(notes.afterFirstRead, "the import has run").toBeNull();
    // The new record was read, but not yet the new imported day.
    expect(out[0]).toBe(
      "loan-c: payments 3, returns 0, unclear 0, missing 0, records from 2030-01-05 to 2030-03-10",
    );
    expect(out.filter((line) => line.includes("no payment for"))).toEqual([]);
  });
});

describe("LY6 an exception while an account or a balance is read is `storage`", () => {
  const third = worldV3({ to: "2030-04-05", records: [R2] });

  it.each([
    { at: "state", what: "the store, for the import state" },
    { at: "stored", what: "the store, for the records" },
    { at: "day", what: "storedImportedTo" },
    { at: "records", what: "storedRecords" },
  ])(
    "from $what: the loan of that account has the line, and the others keep theirs",
    async ({ at }) => {
      const setup = await build(third);
      const fault = { at, id: "acc-003", error: new TypeError(MARKER) };
      expect(await noted(setup, PLAIN, { fault })).toMatchObject(
        shows(2, ...V3_PLAIN, "loan-e: error, payments unknown, storage"),
      );
      const { code, out } = await noted(setup, ALL, { fault });
      expect([code, out.at(-1)]).toEqual([2, "loan-e: error, payments unknown, storage"]);
    },
  );

  it("LY9 from `list`: V6 with `storage`, with both forms", async () => {
    const setup = await build(V1_V2.world);
    const fault = { at: "list", id: "loan-c", error: new Error(MARKER) };
    const line = "loan-c: error, balances, storage";
    expect(await noted(setup, PLAIN, { fault })).toMatchObject(
      shows(2, line, ...V6.plain.slice(1)),
    );
    expect(await noted(setup, ALL, { fault })).toMatchObject(shows(2, line, ...V6.all.slice(1)));
  });
});

describe("LY9 a RangeError of one loan", () => {
  it.each(["divide", "missing", "total"])(
    "from the function `%s`: `out-of-range` for that loan only, and 2",
    async (at) => {
      const setup = await build(V1_V2.world);
      const fault = { at, id: "loan-c", error: new RangeError(MARKER) };
      const line = V7.plain[0] ?? "";
      expect(await noted(setup, PLAIN, { fault })).toMatchObject(
        shows(2, line, ...V6.plain.slice(1)),
      );
      expect(await noted(setup, ALL, { fault })).toMatchObject(shows(2, line, ...V6.all.slice(1)));
    },
  );
});

describe("LY12 exceptions", () => {
  const REFUSED = { code: 1, out: [], err: [UNEXPECTED] };

  it.each(["find", "balances", "divide", "missing", "total"])(
    "a TypeError from the function `%s` of src/loans gives `unexpected error`, 1 and nothing on stdout",
    async (at) => {
      const setup = await build(V1_V2.world);
      // For the last loan, when the lines of the first could have been written.
      const fault = {
        at,
        ...(at === "find" ? {} : { id: "loan-q" }),
        error: new TypeError(`synthetic ${MARKER}`),
      };
      for (const form of FORMS) expect(await noted(setup, form, { fault })).toMatchObject(REFUSED);
    },
  );

  it("a RangeError from finding the payments belongs to no loan: `unexpected error` and 1", async () => {
    const setup = await build(V1_V2.world);
    const fault = { at: "find", error: new RangeError(MARKER) };
    for (const form of FORMS) expect(await noted(setup, form, { fault })).toMatchObject(REFUSED);
  });

  it("LY11 with markers in every private text, an unexpected error still gives only `unexpected error`", async () => {
    const setup = await build(marked(V1_V2.world));
    const fault = { at: "divide", id: "loan-q", error: new TypeError(MARKER) };
    for (const form of FORMS) expect(await noted(setup, form, { fault })).toMatchObject(REFUSED);
  });

  it("an exception from `out` changes neither the code nor the other lines", async () => {
    for (const [example, form, lines] of [
      [V1_V2, PLAIN, V1_V2.plain],
      [V1_V2, ALL, V1_V2.all],
      [V6, PLAIN, V6.plain],
      [V6, ALL, V6.all],
    ] as const) {
      const out = (): void => {
        throw new Error(MARKER);
      };
      const ran = await noted(await build(example.world), form, { out });
      expect(ran).toMatchObject(shows(example.code, ...lines));
    }
  });
});
