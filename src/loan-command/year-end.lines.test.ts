// T167 loan command, `year-end`: the prompts and the lines of a comparison (src/loan-command/SPEC.md § Questions of
// `year-end`, § Lines of `year-end`; criteria LR4, LR5 and LR7 to LR9; examples X1 to X9). Every run also checks that the
// store file is closed and that its rows are unchanged.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build, inFirst, row, type World } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  C_ROWS,
  expectExample,
  IMPORTED,
  WORLD,
  worldX5,
  X1,
  X1_ARGS,
  X1_DEBT,
  X1_INTEREST,
  X1_LOANS,
  X3_DEBT,
  X3_INTEREST,
  X5_C,
  X6,
  Y0,
  Y_ROWS,
  Y_START,
  Y_SUMMER,
  yearArgs,
  yearEnd,
  type YearExample,
  YEAR_EXAMPLES,
} from "../../tests/helpers/loan-year-end.js";

afterEach(removeTempDirs);

const expectIt = async (example: YearExample): Promise<void> =>
  expectExample(await build(example.world), example);

describe("LR4, LR5, LR7, LR8, LR9 and LR10 the examples", () => {
  it.each(YEAR_EXAMPLES)("$name gives exactly its prompts, lines and code", expectIt);
});

describe("LR5 a figure that is not there", () => {
  it.each([
    { answers: ["", "2220"], last: [X3_DEBT, X1_INTEREST] },
    { answers: ["12000", ""], last: [X1_DEBT, X3_INTEREST] },
    { answers: ["   ", "\t "], last: [X3_DEBT, X3_INTEREST] },
    {
      answers: ["0", "0"],
      last: [
        "year 2030: debt 12000.00 kr, tax return 0.00 kr, app minus tax return 12000.00 kr",
        "year 2030: estimated interest 2220.00 kr, tax return 0.00 kr, app minus tax return 2220.00 kr",
      ],
    },
  ])("X1 with the answers $answers", ({ answers, last }) =>
    expectIt({ ...X1, answers, out: [...X1_LOANS, ...last] }),
  );
});

describe("LR8 an account that cannot be read", () => {
  it.each(["state-invalid", "state-damaged", "record-damaged"] as const)(
    "X6 with `%s` in place of its record gives the same lines and 2",
    (spoiled) =>
      expectIt({
        ...X6,
        world: worldX5({ to: IMPORTED, records: [row("z1", "2030-01-20", -1, "X")], spoiled }),
      }),
  );

  it("X6 without `loan-y` in the arguments gives 0 and only the lines of `loan-c` and its group", () =>
    expectIt({
      ...X6,
      args: yearArgs("2030", "loan-c"),
      code: 0,
      out: [
        "year 2030: loan-c, amounts of whole loans",
        ...X5_C,
        "year 2030: debt unknown, tax return 12030.00 kr, no difference",
        "year 2030: estimated interest 780.00 kr, tax return 3000.00 kr, app minus tax return -2220.00 kr",
      ],
    }));
});

describe("LR9 later records", () => {
  it("X1 with the last balance on 2030-12-20 and the December payment on 2030-12-22 has one later record", async () => {
    const world: World = {
      ...WORLD,
      balances: { ...WORLD.balances, "loan-y": [Y_START, Y_SUMMER, ["2030-12-20", 1_200_000]] },
      accounts: inFirst(
        IMPORTED,
        Y0,
        ...C_ROWS,
        ...Y_ROWS.map((r) => (r.day === "2030-12-20" ? { ...r, day: "2030-12-22" } : r)),
      ),
    };
    const ran = await yearEnd(await build(world), X1_ARGS, { answers: X1.answers });
    expect(ran.code).toBe(0);
    expect(ran.out[1]).toBe(
      "loan-y: debt 12000.00 kr, balance on 2030-12-20, later records up to 31 December 1",
    );
  });
});
