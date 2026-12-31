// T167 loan command, `year-end`: what no line may hold (src/loan-command/SPEC.md § Privacy of `year-end`; criterion LR11).
// Each example runs with a marker in every private text: the ids, descriptions and fields of the records, the account ids
// and the three matchers. Its lines must be exactly those of the example. Every run also looks for the markers in the
// nicknames and in the paths. An unexpected error with markers is in year-end.calls.test.ts.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { build, marked, PRIVATE } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BAD_FIGURE,
  expectExample,
  WORLD,
  X1,
  X1_ARGS,
  X1_INTEREST,
  X1_LOANS,
  YEAR_EXAMPLES,
  yearEnd,
} from "../../tests/helpers/loan-year-end.js";

afterEach(removeTempDirs);

const MARKERS = Object.values(PRIVATE);

describe("LR11 no private text is in a line", () => {
  it.each(YEAR_EXAMPLES)("$name with markers gives exactly its lines", async (example) => {
    const hidden = marked(example.world);
    // Every marker is in the world, so that a line could hold it; X7 has no records.
    const text = JSON.stringify(hidden);
    const hasRecords = Object.values(hidden.accounts).some(({ records = [] }) => records.length);
    for (const marker of hasRecords ? MARKERS : [PRIVATE.account, PRIVATE.payee, PRIVATE.kid])
      expect(text).toContain(marker);
    const setup = await build(hidden);
    expect(readFileSync(setup.configPath, "utf8")).toContain("NICKMARK");
    await expectExample(setup, example, { secret: MARKERS });
  });

  it("an answer that is not usable is in no line, at either question", async () => {
    const MARKER = "answermark-lr11x";
    const answers = [`${MARKER} 100`, "12000", MARKER, "2220"];
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers, secret: [MARKER] });
    expect(ran).toMatchObject({ code: 0, out: X1.out, err: [BAD_FIGURE, BAD_FIGURE] });
  });
});

describe("LR11 a figure is only in its comparison, in the form of the app", () => {
  it("X1 with the debt typed as `12 345,60`", async () => {
    const typed = "12 345,60";
    const answers = [typed, "1.234", "2220"];
    const ran = await yearEnd(await build(WORLD), X1_ARGS, { answers, secret: [typed] });
    expect(ran).toMatchObject({
      code: 0,
      out: [
        ...X1_LOANS,
        "year 2030: debt 12000.00 kr, tax return 12345.60 kr, app minus tax return -345.60 kr",
        X1_INTEREST,
      ],
      err: [BAD_FIGURE],
    });
    expect(ran.out.join("\n").split("12345.60")).toHaveLength(2);
    expect(ran.err.join("\n")).not.toContain("12345.60");
  });
});
