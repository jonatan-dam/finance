// T214 planner-web: property tests for every invariant marked T141 (src/planner-web/SPEC.md § Invariants; criterion W127),
// over lists of 0 to 40 documents for 1 to 5 funds, with corrections, withdrawals and groups. Each property counts the
// kinds of case it met, and requires at least one of each. Every fund, name, day and amount is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { textLines } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listArb } from "../../tests/helpers/investment-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  basisPointsOf,
  COUNTS,
  expectedFund,
  expectedOverview,
  expectedShares,
  figures,
  fundPageOf,
  fundPath,
  J1,
  marks,
  NO_FUNDS,
  OVERVIEW,
  overviewOf,
  shareBars,
  tableOf,
  UNKNOWN,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { get, post, request, signedIn } from "../../tests/helpers/planner-web.js";
import { toOre } from "../core/index.js";
import { type InvestmentDraft, investmentOverview, readInvestments } from "../investments/index.js";

const RUNS = { numRuns: 150, seed: 214 };
const TIME_LIMIT = 60_000;

/** The documents, what counts of them, and their overview. */
function resultOf(drafts: readonly InvestmentDraft[]) {
  const documents = drafts.map(stored);
  const read = readInvestments(documents);
  if (!read.ok) throw new Error("the generated list is not valid");
  return { documents, funds: read.value.funds, overview: investmentOverview(read.value) };
}

const isUnknown = (text: string): boolean => /^(?:Unknown|No share)\b/.test(text);

describe("W127 the figures are those of investmentOverview", () => {
  it(
    "each figure on both pages is the stated text of its field, and one that is not known holds no digit",
    async () => {
      const world = await signedIn();
      const reasons = Object.values(UNKNOWN);
      const met = tally("no fund", "5 funds", "40 documents", "known", ...reasons);
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const { documents, overview } = resultOf(drafts);
          const root = await overviewOf(world, documents);
          if (drafts.length === 40) met.count("40 documents");
          if (overview.funds.length === 5) met.count("5 funds");
          if (overview.funds.length === 0) {
            met.count("no fund");
            expect(figures(root)).toEqual({});
            expect(textLines(root)).toContain(NO_FUNDS);
            return;
          }
          const shown = [figures(root)];
          expect(shown[0]).toEqual(expectedOverview(overview).figures);
          for (const f of overview.funds) {
            const onFundPage = figures(await fundPageOf(world, documents, f.fundId));
            expect(onFundPage).toEqual(expectedFund(f).figures);
            shown.push(onFundPage);
          }
          for (const text of shown.flatMap((texts) => Object.values(texts)))
            if (isUnknown(text)) {
              expect(text).not.toMatch(/\d/);
              const reason = reasons.find((stated) => stated === text);
              if (reason === undefined) throw new Error(`"${text}" is not in the table of reasons`);
              met.count(reason);
            } else {
              expect(text).toMatch(/\d/);
              met.count("known");
            }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W127 the marks", () => {
  it(
    "a fund is marked before-opening or later exactly when its value is outdated, and every other mark is as stated",
    async () => {
      const world = await signedIn();
      const met = tally("outdated", "before-opening", "later", "both", "not outdated", "no value");
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const { documents, overview } = resultOf(drafts);
          const onOverview = marks(await overviewOf(world, documents));
          expect(onOverview).toEqual(
            overview.funds.length === 0 ? {} : expectedOverview(overview).marks,
          );
          for (const f of overview.funds) {
            const onFundPage = marks(await fundPageOf(world, documents, f.fundId));
            expect(onFundPage).toEqual(expectedFund(f).marks);
            const outdated = f.value.known && f.value.outdated;
            for (const [texts, prefix] of [
              [onOverview, `funds.${f.fundId}.`],
              [onFundPage, "fund."],
            ] as const) {
              const before = texts[`${prefix}before-opening`] !== undefined;
              const later = texts[`${prefix}later`] !== undefined;
              expect(before || later).toBe(outdated);
              if (before) met.count("before-opening");
              if (later) met.count("later");
              if (before && later) met.count("both");
            }
            met.count(!f.value.known ? "no value" : outdated ? "outdated" : "not outdated");
          }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "a total that leaves funds out always names them, or says that it is unknown for every fund",
    async () => {
      const world = await signedIn();
      const met = tally("named", "every fund", "none left out");
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const { documents, overview } = resultOf(drafts);
          if (overview.funds.length === 0) return;
          const root = await overviewOf(world, documents);
          for (const key of ["paidIn", "value", "gain"] as const) {
            const { without } = overview.total[key];
            const mark = marks(root)[`total.${key}.without`];
            const figure = figures(root)[`total.${key}`];
            if (without.length === 0) {
              met.count("none left out");
              expect(mark).toBeUndefined();
              expect(figure).not.toBe(UNKNOWN.everyFund);
            } else if (without.length === overview.funds.length) {
              met.count("every fund");
              expect([figure, mark]).toEqual([UNKNOWN.everyFund, undefined]);
            } else {
              met.count("named");
              const names = overview.funds
                .filter(({ fundId }) => without.includes(fundId))
                .map(({ name }) => name);
              expect(mark).toBe(`Without: ${names.join(", ")}.`);
            }
          }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W127 how each movement counts", () => {
  it(
    "up to the day of the opening: part of it; of the others, after the day of the newest value: after it; else counted",
    async () => {
      const world = await signedIn();
      const met = tally(COUNTS.covered, COUNTS.later, COUNTS.counted, "no opening", "no value");
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const { documents, funds } = resultOf(drafts);
          for (const f of funds) {
            if (f.movements.length === 0) continue;
            const openingDay = f.opening?.day;
            const valueDay = f.values.at(-1)?.day;
            if (openingDay === undefined) met.count("no opening");
            if (valueDay === undefined) met.count("no value");
            const expected = f.movements.map(({ day }) => {
              if (openingDay !== undefined && day <= openingDay) return COUNTS.covered;
              return valueDay !== undefined && day > valueDay ? COUNTS.later : COUNTS.counted;
            });
            const { rows } = tableOf(await fundPageOf(world, documents, f.fundId), "Movements");
            expect(rows.map((row) => [row[0], row.at(-1)])).toEqual(
              f.movements.map(({ day }, i) => [day, expected[i]]),
            );
            for (const kind of expected) met.count(kind);
          }
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W127 the bars", () => {
  it(
    "each width is the share of the overview; those by fund add up to 100 %, and those by group too when a fund has one",
    async () => {
      const world = await signedIn();
      const met = tally("above 0", "zero or not known", "groups", "no group", "without a bar");
      await fc.assert(
        fc.asyncProperty(listArb, async ({ drafts }) => {
          const { documents, overview } = resultOf(drafts);
          if (overview.funds.length === 0) return;
          const bars = shareBars(await overviewOf(world, documents));
          expect(bars.map(([path, text]) => [path, text])).toEqual(
            expectedShares(overview).map(([path, text]) => [path, text.trim()]),
          );
          const withGroups = overview.funds.some(({ group }) => group !== null);
          const shares = [...overview.funds, ...(withGroups ? overview.groups : [])].map(
            ({ share }) => (share.known ? share.basisPoints : null),
          );
          const widths = bars.map(([, , width]) => (width === null ? null : basisPointsOf(width)));
          expect(widths).toEqual(shares);
          if (widths.includes(null)) met.count("without a bar");

          const sumOf = (prefix: string): number =>
            bars.reduce(
              (sum, [path], i) => sum + (path.startsWith(prefix) ? (widths[i] ?? 0) : 0),
              0,
            );
          const { amount } = overview.total.value;
          const positive = amount !== null && toOre(amount) > 0;
          met.count(positive ? "above 0" : "zero or not known");
          expect(sumOf("funds.")).toBe(positive ? 10_000 : 0);
          met.count(withGroups ? "groups" : "no group");
          if (withGroups) expect(sumOf("groups.")).toBe(positive ? 10_000 : 0);
          else expect(bars.filter(([path]) => path.startsWith("groups."))).toEqual([]);
        }),
        RUNS,
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W127 no request causes a call of add", () => {
  it(
    "whatever its method, path, query and body, with and without a session",
    async () => {
      const { h, s } = await signedIn({ investments: J1 });
      const met = tally("200", "401", "404", "405");
      const textArb = fc.constantFrom("fund", "fund-a", "fund-d", "1", "add", "2030-01-31", "");
      const requestArb = fc.record({
        method: fc.constantFrom("GET", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "ADD"),
        path: fc.constantFrom(
          OVERVIEW,
          fundPath("fund-a"),
          fundPath("fund-d"),
          `${OVERVIEW}/`,
          `${OVERVIEW}/new`,
          `${OVERVIEW}/funds`,
          `${OVERVIEW}/entries`,
          `${fundPath("fund-a")}/delete`,
          "/",
        ),
        query: fc.dictionary(fc.constantFrom("add", "kind", "x"), textArb, { maxKeys: 2 }),
        body: fc.dictionary(
          fc.constantFrom("kind", "fundId", "name", "day", "amount", "action"),
          textArb,
          { maxKeys: 4 },
        ),
        session: fc.boolean(),
      });
      await fc.assert(
        fc.asyncProperty(requestArb, async ({ method, path, query, body, session }) => {
          const search = new URLSearchParams({ ...query }).toString();
          const target = search === "" ? path : `${path}?${search}`;
          const user = session ? s : null;
          const { status } =
            method === "POST"
              ? await post(h, target, { ...body }, user)
              : method === "GET"
                ? await get(h, target, user)
                : await h.web.handle(request(method, target, user));
          for (const kind of ["200", "401", "404", "405"] as const)
            if (String(status) === kind) met.count(kind);
          expect(h.investments.calls).not.toContain("add");
          expect(h.investments.documents).toEqual(J1);
        }),
        { numRuns: 500, seed: 214 },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});
