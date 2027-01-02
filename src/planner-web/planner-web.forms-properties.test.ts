// T216 planner-web: property tests for every invariant marked T215 (src/planner-web/SPEC.md § Invariants; criterion W161), over
// lists of 0 to 40 documents for 1 to 5 funds, with corrections and withdrawals. Each property counts the kinds of case it
// met, and requires at least one of each. Every fund, name, day and amount is synthetic.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tally } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { elements, parsePage } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listArb } from "../../tests/helpers/investment-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fund, LARGEST, stored } from "../../tests/helpers/investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FORM_KINDS,
  formPath,
  idField,
  MESSAGES,
  typedNames,
} from "../../tests/helpers/planner-web-forms.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { trimmed } from "../../tests/helpers/planner-web-layout.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { header, kr, NBSP, post, signedIn } from "../../tests/helpers/planner-web.js";
import { parseMoney, toOre } from "../core/index.js";
import { type Investments, readInvestments } from "../investments/index.js";

const SEED = 216;
const TIME_LIMIT = 120_000;

/** What counts of these documents; throws when `readInvestments` refuses them. */
function countedOf(documents: readonly unknown[]): Investments {
  const read = readInvestments(documents);
  if (!read.ok) throw new Error("the stored list is not valid");
  return read.value;
}

/** Everything that counted in `before` counts in `after`, with the same content. */
function expectStillCounts(before: Investments, after: Investments): void {
  for (const f of before.funds) {
    const now = after.funds.find(({ fundId }) => fundId === f.fundId);
    expect(now).toMatchObject({ name: f.name, group: f.group });
    if (f.opening !== null) expect(now?.opening).toEqual(f.opening);
    const movements = new Map(now?.movements.map((x) => [x.movementId, x]));
    for (const x of f.movements) expect(movements.get(x.movementId)).toEqual(x);
    const values = new Map(now?.values.map((x) => [x.day, x]));
    for (const x of f.values) expect(values.get(x.day)).toEqual(x);
  }
}

// Few ids, days and amounts, so that the same key and the same content come back.
const IDS = ["1".repeat(32), "2".repeat(32), "3".repeat(32)];
const dayArb = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom("2029-12-31", "2030-01-10", "2030-01-31", "2030-06-30") },
  { weight: 1, arbitrary: fc.constantFrom("2030-07-01", "zq-day", "1899-12-31", "") },
);
const amountArb = fc.oneof(
  { weight: 8, arbitrary: fc.constantFrom("0", "1", "900", "1 000 000 000") },
  { weight: 1, arbitrary: fc.constantFrom("zq-amount", "1.000", "", "1000000000,01") },
);
const postArb = (fundIds: readonly string[]) =>
  fc.record({
    kind: fc.constantFrom(...FORM_KINDS),
    fundId: fc.constantFrom(...fundIds),
    id: fc.oneof(
      { weight: 9, arbitrary: fc.constantFrom(...IDS) },
      { weight: 1, arbitrary: fc.constant("zq-id") },
    ),
    /** How many documents were added after the form was opened; below 0: the revision is ahead of the store. */
    behind: fc.oneof({ weight: 6, arbitrary: fc.constant(0) }, fc.integer({ min: -1, max: 5 })),
    day: dayArb,
    amount: amountArb,
    name: fc.constantFrom("Example zq-one", "Example zq-two", " ", "zq-name\u0007"),
    group: fc.constantFrom("", "zq-group", "zq-long".repeat(20)),
  });
type Post = Readonly<Record<"id" | "day" | "amount" | "name" | "group", string>>;
/** All fields but `revision`; each form reads only its own. */
const typedFields = ({ id, day, amount, name, group }: Post) => ({
  fund_id: id,
  movement_id: id,
  day,
  amount,
  name,
  group,
});
const caseArb = listArb.chain(({ fundIds, drafts }) =>
  fc.record({
    fundIds: fc.constant(fundIds),
    documents: fc.constant(drafts.map(stored)),
    // Some of the posts come again later, after other ones.
    posts: fc
      .tuple(fc.array(postArb(fundIds), { minLength: 1, maxLength: 5 }), fc.array(fc.nat(4)))
      .map(([posts, again]) => [...posts, ...again.flatMap((i) => posts[i] ?? [])]),
  }),
);

describe("W161 any stored list and any POST to a form route", () => {
  it(
    "at most one add; not 303: nothing changes; 303: only added, still valid, everything that counted still counts, and the same form again adds nothing",
    async () => {
      const { h, s } = await signedIn();
      const met = tally(
        "303 saved",
        "303 counts already",
        "404",
        "409",
        "422",
        "40 documents",
        "5 funds",
        "two documents saved",
        ...FORM_KINDS,
      );
      await fc.assert(
        fc.asyncProperty(caseArb, async ({ fundIds, documents, posts }) => {
          h.investments.documents = documents;
          if (documents.length === 40) met.count("40 documents");
          if (fundIds.length === 5) met.count("5 funds");
          for (const p of posts) {
            const older = h.investments.documents;
            const before = countedOf(older);
            const path = formPath(p.kind, p.fundId);
            const fields = {
              ...typedFields(p),
              revision: String(Math.max(0, older.length - p.behind)),
            };
            const from = h.investments.added.length;
            const response = await post(h, path, fields, s);
            const added = h.investments.added.slice(from);
            expect(added.length).toBeLessThanOrEqual(1);
            const now = h.investments.documents;
            if (response.status !== 303) {
              expect(now).toEqual(older);
              expect(added).toEqual([]);
              if (response.status === 404) met.count("404");
              else if (response.status === 409) met.count("409");
              else if (response.status === 422) met.count("422");
              else throw new Error(`the status ${String(response.status)}`);
              continue;
            }
            expect(now.slice(0, older.length)).toEqual(older);
            expectStillCounts(before, countedOf(now));
            met.count(added.length === 1 ? "303 saved" : "303 counts already");
            if (added[0]?.length === 2) met.count("two documents saved");
            if (added.length === 1) met.count(p.kind);

            const again = await post(h, path, fields, s);
            expect(again.status).toBe(303);
            expect(header(again, "location")).toBe(header(response, "location"));
            expect(h.investments.documents).toEqual(now);
            expect(h.investments.added.length).toBe(from + added.length);
          }
        }),
        { numRuns: 300, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "no message and no log entry holds a text that was typed",
    async () => {
      const { h, s } = await signedIn();
      const met = tally("message", "day", "amount", "name", "group");
      const fixed: readonly string[] = Object.values(MESSAGES);
      await fc.assert(
        fc.asyncProperty(caseArb, async ({ documents, posts }) => {
          h.investments.documents = documents;
          for (const p of posts) {
            const from = h.logs.length;
            const revision = String(h.investments.documents.length);
            const fields = { ...typedFields(p), revision };
            const { body } = await post(h, formPath(p.kind, p.fundId), fields, s);
            const messages = body === "" ? [] : elements(parsePage(body), "li").map(trimmed);
            for (const message of messages) {
              expect(message).not.toContain("zq");
              expect(fixed).toContain(message);
              met.count("message");
            }
            if (messages.length > 0)
              for (const name of ["day", "amount", "name", "group"] as const)
                if (typedNames(p.kind).includes(name) && p[name].startsWith("zq")) met.count(name);
            const logged = JSON.stringify(h.logs.slice(from));
            expect(logged).not.toMatch(/zq|\d{4}|Example/);
            expect(logged).not.toContain(p.id);
          }
        }),
        { numRuns: 200, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});

describe("W161 the saved amount", () => {
  const FUND = [stored(fund("A"))];
  const DAY = "2030-01-31";

  /** What the form of a value saves for this text. */
  async function savedFor(
    { h, s }: Awaited<ReturnType<typeof signedIn>>,
    amount: string,
  ): Promise<number> {
    expect(idField("value")).toBeNull();
    h.investments.documents = FUND;
    const { status } = await post(h, formPath("value"), { revision: "1", day: DAY, amount }, s);
    expect(status, amount).toBe(303);
    const saved = countedOf(h.investments.documents).funds[0]?.values[0];
    if (saved === undefined) throw new Error("no value was saved");
    return toOre(saved.value);
  }

  const oreArb = fc.oneof(
    fc.integer({ min: 0, max: LARGEST }),
    fc.integer({ min: 0, max: 200_000 }),
    fc.constantFrom(0, 1, 99, 100, 99_999, 100_000, LARGEST - 1, LARGEST),
  );

  it(
    "the text of formatAmount (formatMoney without kr) is read as that amount, from 0 to MAX_AMOUNT_ORE",
    async () => {
      const world = await signedIn();
      const met = tally("with a space", "without a space", "0", "largest");
      await fc.assert(
        fc.asyncProperty(oreArb, async (amount) => {
          const text = kr(amount).slice(0, -`${NBSP}kr`.length);
          expect(await savedFor(world, text)).toBe(amount);
          met.count(text.includes(NBSP) ? "with a space" : "without a space");
          if (amount === 0) met.count("0");
          if (amount === LARGEST) met.count("largest");
        }),
        { numRuns: 300, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );

  it(
    "any accepted text is saved as parseMoney reads it without its spaces and with a point in place of a comma",
    async () => {
      const world = await signedIn();
      const met = tally("no decimals", "1 decimal", "2 decimals", "comma", "point", "grouped");
      const textArb = fc.record({
        whole: fc.integer({ min: 0, max: LARGEST / 100 - 1 }),
        space: fc.constantFrom("", " ", NBSP, "\u202f"),
        mark: fc.constantFrom(",", "."),
        decimals: fc.constantFrom("", "0", "5", "00", "05", "99"),
        ends: fc.constantFrom("", " ", NBSP),
      });
      await fc.assert(
        fc.asyncProperty(textArb, async ({ whole, space, mark, decimals, ends }) => {
          const grouped = String(whole).replace(/\B(?=(?:\d{3})+$)/g, space);
          const text = `${ends}${grouped}${decimals === "" ? "" : mark + decimals}${ends}`;
          const expected = parseMoney(text.replace(/[ \u00a0\u202f]/g, "").replace(",", "."));
          if (!expected.ok) throw new Error(`test setup: ${text}`);
          expect(await savedFor(world, text), text).toBe(toOre(expected.value));
          met.count(
            (["no decimals", "1 decimal", "2 decimals"] as const)[decimals.length] ?? "comma",
          );
          if (decimals !== "") met.count(mark === "," ? "comma" : "point");
          if (grouped !== String(whole)) met.count("grouped");
        }),
        { numRuns: 300, seed: SEED },
      );
      met.expectEach();
    },
    TIME_LIMIT,
  );
});
