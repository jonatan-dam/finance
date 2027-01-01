// T167 loan command, `year-end`: property tests of the T166 invariants (src/loan-command/SPEC.md § Invariants, "For
// `year-end`"; criterion LR12). The generators are in tests/helpers/loan-year-worlds.ts. After every run `yearEnd` checks
// that no row of the store has changed, that the store file is closed, that `now` was called at most once and `ask` at most
// 6 times, that nothing was on stdout before the last answer, and that no line on stderr holds a digit outside a loan id
// and the fixed example.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Ran, Setup } from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Row } from "../../tests/helpers/loan-payments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BAD_FIGURE,
  NOTHING_COMPARED,
  yearArgs,
  yearEnd,
} from "../../tests/helpers/loan-year-end.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AFTER_ALL,
  type Block,
  buildGenerated,
  commandArb,
  type Compared,
  counter,
  givenArb,
  idsOf,
  KINDS,
  othersChangedArb,
  outOfRange,
  read,
  refusalOf,
  type Typed,
  typedArb,
  withRecords,
  worldArb,
  YEARS,
} from "../../tests/helpers/loan-year-worlds.js";

afterEach(removeTempDirs);

const LIMIT = { timeout: 120_000 };
const RUNS = { numRuns: 100, seed: 167 };

const compare = (
  setup: Setup,
  year: string,
  group: readonly string[],
  ...typed: readonly Typed[]
): Promise<Ran> =>
  yearEnd(setup, yearArgs(year, ...group), {
    now: AFTER_ALL,
    answers: typed.flatMap(({ answers }) => answers),
  });
const EMPTY: Typed = { answers: [""], unusable: 0, figure: null };

/** The sum of the amounts, or null when one of them is unknown. */
const sum = (values: readonly (bigint | null)[]): bigint | null =>
  values.reduce((a, b) => (a === null || b === null ? null : a + b), 0n);

/** The amounts of one comparison, from the lines of the loans and what was typed. */
function expectCompared(compared: Compared, app: bigint | null, figure: bigint | null): void {
  expect(compared).toMatchObject({
    app,
    figure,
    difference: app === null || figure === null ? null : app - figure,
  });
}

/** Whether the lines are those of a comparison, and not a refusal or the one line `out-of-range`. */
const isShown = (ran: Ran, year: string): boolean =>
  ran.code !== 1 && ran.out[0] !== outOfRange(year)[0];

describe("LR12 invariants of `year-end`", () => {
  it("the code, the lines of each loan in order, the sums, the differences and the typed figures", {
    timeout: LIMIT.timeout,
  }, async () => {
    const seen = counter();
    await fc.assert(
      fc.asyncProperty(
        commandArb(worldArb(1)),
        typedArb,
        typedArb,
        async ({ world, year, group }, debt, interest) => {
          const ran = await compare(await buildGenerated(world), year, group, debt, interest);
          const refusal = refusalOf(world, group);
          if (refusal !== null) {
            seen.add("refused");
            expect(ran).toMatchObject({ code: 1, out: [], err: [refusal], prompts: [] });
            return;
          }
          const ends = debt.figure === "ends" || interest.figure === "ends";
          const asked = debt.figure === "ends" ? [debt] : [debt, interest];
          const messages = asked.flatMap(({ unusable }) =>
            Array.from({ length: unusable }, () => BAD_FIGURE),
          );
          expect(ran.err).toEqual(ends ? [...messages, NOTHING_COMPARED] : messages);
          expect(ran.prompts).toHaveLength(asked.flatMap(({ answers }) => answers).length);
          if (debt.figure === "ends" || interest.figure === "ends") {
            seen.add("ended");
            expect(ran).toMatchObject({ code: 2, out: [] });
            return;
          }

          const hasError = ran.out.some((line) => line.includes(": error, "));
          expect(ran.code).toBe(hasError ? 2 : 0);
          for (const line of ran.out) expect(line).not.toMatch(/(?<!estimated )\binterest -?\d/);
          if (!isShown(ran, year)) {
            seen.add("out of range");
            expect(ran.out).toEqual(outOfRange(year));
            return;
          }
          seen.add(year);
          const shown = read(ran.out, year, group);
          for (const kind of shown.blocks.flatMap(({ kinds }) => kinds)) seen.add(kind);
          const debts = sum(shown.blocks.map((block) => block.debt));
          const estimate = sum(shown.blocks.map((block) => block.interest));
          expectCompared(shown.debt, debts, debt.figure);
          expectCompared(shown.interest, estimate, interest.figure);
          const withGaps = estimate !== null && shown.blocks.some(({ gaps }) => gaps > 0);
          expect(shown.interest.withGaps).toBe(withGaps);
          if (estimate !== null) seen.add(withGaps ? "with gaps" : "without a gap");
          if ((estimate ?? 0n) > 0n) seen.add("interest above 0");
          if (group.length > 1 && debts !== null) seen.add("sum of debts");
          if (group.length > 1 && estimate !== null) seen.add("sum of interest");
          if (shown.debt.difference !== null) seen.add("difference of the debt");
          if (shown.interest.difference !== null) seen.add("difference of the interest");
        },
      ),
      { ...RUNS, numRuns: 300 },
    );
    seen.expectAll(
      ...["refused", "ended", "out of range", "with gaps", "without a gap", "interest above 0"],
      ...["sum of debts", "sum of interest"],
      ...["difference of the debt", "difference of the interest"],
      ...YEARS,
      ...KINDS,
    );
  });

  it("another figure changes only the figures and the differences", LIMIT, async () => {
    const seen = counter();
    /** The lines without the figure and the difference. */
    const ofApp = ({ out }: Ran): readonly string[] =>
      out.map((line) => line.split(", tax return ")[0] ?? "");
    await fc.assert(
      fc.asyncProperty(
        commandArb(worldArb(1)),
        fc.tuple(givenArb, givenArb),
        fc.tuple(givenArb, givenArb),
        async ({ world, year, group }, first, second) => {
          const setup = await buildGenerated(world);
          const before = await compare(setup, year, group, ...first);
          const after = await compare(setup, year, group, ...second);
          expect(after.code).toBe(before.code);
          expect(ofApp(after)).toEqual(ofApp(before));
          // The lines before the comparisons say nothing about the tax return at all.
          expect(after.out.slice(0, -2)).toEqual(before.out.slice(0, -2));
          if (after.out.some((line, i) => line !== before.out[i])) seen.add("other figures");
        },
      ),
      { ...RUNS, numRuns: 60 },
    );
    seen.expectAll("other figures");
  });

  it("another order of the loans gives the same lines for each loan and the same comparisons", {
    timeout: LIMIT.timeout,
  }, async () => {
    const seen = counter();
    const commands = commandArb(worldArb(2), 2).chain((command) =>
      fc.record({
        command: fc.constant(command),
        other: fc.shuffledSubarray([...command.group], { minLength: command.group.length }),
      }),
    );
    await fc.assert(
      fc.asyncProperty(commands, givenArb, givenArb, async ({ command, other }, ...typed) => {
        const { world, year, group } = command;
        const setup = await buildGenerated(world);
        const before = await compare(setup, year, group, ...typed);
        const after = await compare(setup, year, other, ...typed);
        expect(after.code).toBe(before.code);
        if (!isShown(before, year)) {
          expect(after.out).toEqual(before.out);
          return;
        }
        const [was, is] = [read(before.out, year, group), read(after.out, year, other)];
        const byId = (a: Block, b: Block): number => (a.id < b.id ? -1 : 1);
        expect([...is.blocks].sort(byId)).toEqual([...was.blocks].sort(byId));
        expect(after.out.slice(-2)).toEqual(before.out.slice(-2));
        if (group.join() !== other.join()) seen.add("another order");
      }),
      { ...RUNS, numRuns: 80 },
    );
    seen.expectAll("another order");
  });

  it("the lines of a loan do not depend on the group, nor on the balances and accounts of other loans", {
    timeout: LIMIT.timeout,
  }, async () => {
    const seen = counter();
    const commands = commandArb(worldArb(2), 2).chain((command) =>
      fc.record({
        command: fc.constant(command),
        others: othersChangedArb(command.world, command.group[0] ?? ""),
      }),
    );
    await fc.assert(
      fc.asyncProperty(commands, async ({ command, others }) => {
        const { world, year, group } = command;
        const [id = ""] = group;
        const alone = await compare(await buildGenerated(world), year, [id], EMPTY, EMPTY);
        // Last in the group, so that the lines of another loan come before it.
        const loans = [...group].reverse();
        const together = await compare(await buildGenerated(others), year, loans, EMPTY, EMPTY);
        if (!isShown(alone, year) || !isShown(together, year)) return;
        const [block] = read(alone.out, year, [id]).blocks;
        expect(read(together.out, year, loans).blocks.at(-1)).toEqual(block);
        seen.add("compared");
        for (const kind of block?.kinds ?? []) seen.add(kind);
      }),
      { ...RUNS, numRuns: 100 },
    );
    seen.expectAll("compared", "entered", "estimated", "not-imported", "not-readable", "unclear");
  });

  it("the order in which the records were stored changes no line", LIMIT, async () => {
    const seen = counter();
    await fc.assert(
      fc.asyncProperty(
        worldArb(1),
        fc.constantFrom("2029", "2030"),
        fc.infiniteStream(fc.nat()),
        async (world, year, keys) => {
          const shuffled = (rows: readonly Row[]): readonly Row[] => {
            const records = rows
              .map((r) => ({ r, key: keys.next().value as number }))
              .sort((a, b) => a.key - b.key)
              .map(({ r }) => r);
            if (records.some((r, i) => r !== rows[i])) seen.add("another order");
            return records;
          };
          const lines = async (other: typeof world): Promise<Ran> =>
            compare(await buildGenerated(other), year, idsOf(world), EMPTY, EMPTY);
          expect(await lines(withRecords(world, shuffled))).toEqual(await lines(world));

          // The store gives the records by id, so here the ids follow the order too. Each day has one record: of two on a
          // day, the id says which one comes first.
          const oneADay = (rows: readonly Row[]): readonly Row[] =>
            rows.filter((r, i) => rows.findIndex(({ day }) => day === r.day) === i);
          const single = await lines(withRecords(world, oneADay));
          const renamed = await lines(
            withRecords(world, (rows) =>
              shuffled(oneADay(rows)).map((r, i) => ({
                ...r,
                id: `n${String(i).padStart(2, "0")}`,
              })),
            ),
          );
          expect(renamed).toEqual(single);
          if (single.out.some((line) => line.includes(": estimated interest "))) seen.add("shown");
        },
      ),
      { ...RUNS, numRuns: 50 },
    );
    seen.expectAll("another order", "shown");
  });
});
