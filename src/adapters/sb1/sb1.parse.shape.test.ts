// T180 SB1 adapter, parsing: the form of a stored text (SPEC.md § Parsing, Shape; acceptance criterion SP1 with
// the examples P1).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_ID,
  DEFAULT_PROFILE,
  expectSeen,
  item,
  ITEM,
  nested,
  objectText,
  parseBody,
  parsed,
  parseItems,
  parseText,
  RAW_REF,
  rawTransactions,
  refused,
  RULES,
  stored,
  storedAnswer,
  WINDOW,
} from "../../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fetchAccount, readerHarness, valueOf } from "../../../tests/helpers/sb1-reader.js";
import { parseTransactions } from "./index.js";

const JSON_ERROR = refused({ kind: "invalid-response", detail: "json" });
const SHAPE_ERROR = refused({ kind: "invalid-response", detail: "shape" });
const EMPTY = '{"transactions":[]}';

describe("SP1 the number of texts", () => {
  it.each([
    { what: "no text", pages: [] },
    { what: "two texts", pages: [stored([]), stored([])] },
  ])('P1: $what gives "shape"', ({ pages }) => {
    const result = parseTransactions(rawTransactions(...pages), RAW_REF, DEFAULT_PROFILE, RULES);
    expect(result).toStrictEqual(SHAPE_ERROR);
  });
});

describe('SP1 a text that gives "json"', () => {
  it.each([
    { what: "P1: HTML", text: "<html>" },
    { what: "an empty text", text: "" },
    { what: "a text that is cut off", text: stored([item()]).slice(0, -1) },
  ])("$what", ({ text }) => {
    expect(parseText(text)).toStrictEqual(JSON_ERROR);
  });

  it("P1: a list beside the transactions that is nested 100 000 levels deep", () => {
    const text = stored([item()], { more: { deep: nested(100_000) } });
    expect(parseText(text)).toStrictEqual(JSON_ERROR);
  });
});

describe('SP1 a text that gives "shape"', () => {
  it.each([
    { what: "P1: a list", text: "[]" },
    { what: "null", text: "null" },
    { what: "a number", text: "7" },
    { what: "P1: the old form", text: `{"rowLimit":100,"answer":${EMPTY}}` },
    { what: "only an answer", text: `{"answer":${EMPTY}}` },
    { what: "P1: answer []", text: storedAnswer("[]") },
    { what: "answer null", text: storedAnswer("null") },
    { what: "answer 7", text: storedAnswer("7") },
    { what: "P1: answer {}", text: storedAnswer("{}") },
    { what: "transactions {}", text: storedAnswer('{"transactions":{}}') },
    { what: "transactions null", text: storedAnswer('{"transactions":null}') },
    { what: "transactions 7", text: storedAnswer('{"transactions":7}') },
    { what: "P1: an item 7", text: stored(["7"]) },
    { what: "an item null, after a good one", text: stored([item(), "null"]) },
    { what: "an item [], before a good one", text: stored(["[]", item()]) },
    { what: "an item that is a text", text: stored(['"X"']) },
  ])("$what", ({ text }) => {
    expect(parseText(text)).toStrictEqual(SHAPE_ERROR);
  });
});

describe.each(["longer", "others"])('CL6 a wrong %s gives "shape"', (name) => {
  it.each([
    ["P1: -1", "-1"],
    ["P1: 1.5", "1.5"],
    ['P1: "100"', '"100"'],
    ["-0, not only digits", "-0"],
    ["100.0, not only digits", "100.0"],
    ["1e2, not only digits", "1e2"],
    ["2^53, not a safe integer", "9007199254740992"],
    ["false", "false"],
    ["a list", "[100]"],
  ])("%s", (_what, value) => {
    expect(parseText(stored([], { [name]: value }))).toStrictEqual(SHAPE_ERROR);
  });

  it("absent", () => {
    const text = stored([]).replace(new RegExp(`"${name}":[^,]*,`), "");
    expect(text).not.toContain(name);
    expect(parseText(text)).toStrictEqual(SHAPE_ERROR);
  });
});

describe('CL6 a wrong list of lists gives "shape"', () => {
  const entry = `{"as":"first","from":"${WINDOW.from}","to":"${WINDOW.to}","answer":${EMPTY}}`;
  const withLists = (lists: string) => `{"longer":100,"others":null,"lists":${lists}}`;

  it("the entry of these tests is right", () => {
    expect(withLists(`[${entry}]`)).toBe(stored([]));
    expect(parseText(withLists(`[${entry}]`))).toMatchObject({ ok: true });
  });

  it.each([
    { what: "no entry", text: withLists("[]") },
    { what: "two entries", text: withLists(`[${entry},${entry}]`) },
    { what: "an entry that is null", text: withLists("[null]") },
    { what: "an entry that is a list", text: withLists(`[[${entry}]]`) },
    { what: "an entry and not a list", text: withLists(entry) },
    { what: "null", text: withLists("null") },
    { what: "no lists", text: '{"longer":100,"others":null}' },
    { what: 'as "second"', text: stored([], { as: '"second"' }) },
    { what: 'as "First"', text: stored([], { as: '"First"' }) },
    { what: "as null", text: stored([], { as: "null" }) },
    { what: "no as", text: stored([]).replace('"as":"first",', "") },
    { what: "no from", text: stored([]).replace(`"from":"${WINDOW.from}",`, "") },
    { what: "no to", text: stored([]).replace(`"to":"${WINDOW.to}",`, "") },
    { what: "no answer", text: stored([]).replace(`,"answer":${EMPTY}`, "") },
    { what: "a from that is a number", text: stored([], { from: "20260301" }) },
    { what: "a to that is null", text: stored([], { to: "null" }) },
    { what: "another from than the window", text: stored([], { from: '"2026-03-02"' }) },
    { what: "another to than the window", text: stored([], { to: '"2026-03-30"' }) },
  ])("$what", ({ text }) => {
    expect(parseText(text)).toStrictEqual(SHAPE_ERROR);
  });

  /** The same days in the text and in `raw.window`, so that only the days themselves can be wrong. */
  const withDays = (from: string, to: string) =>
    parseTransactions(
      {
        accountId: ACCOUNT_ID,
        window: { from, to },
        pages: [stored([], { from: JSON.stringify(from), to: JSON.stringify(to) })],
      },
      RAW_REF,
      DEFAULT_PROFILE,
      RULES,
    );

  it.each([
    ["a from that is no real date", "2026-02-30", "2026-03-31"],
    ["a to that is no real date", "2026-03-01", "2026-04-31"],
    ["days that are written in another way", "20260301", "20260331"],
    ["a from after to", "2026-03-02", "2026-03-01"],
  ])("%s, also when the window has the same days", (_what, from, to) => {
    expect(withDays(from, to)).toStrictEqual(SHAPE_ERROR);
  });

  it("a window of one day is accepted", () => {
    expect(withDays("2026-03-01", "2026-03-01")).toMatchObject({ ok: true });
  });
});

describe("SP1 a text that is accepted", () => {
  it("an empty list gives an empty batch, with incomplete and skipped empty", () => {
    expect(parseText(stored([]))).toStrictEqual({
      ok: true,
      value: {
        batch: {
          accountId: ACCOUNT_ID,
          window: WINDOW,
          pendingComplete: true,
          transactions: [],
        },
        incomplete: [],
        skipped: [],
      },
    });
  });

  it.each(["null", "0", "9007199254740991"])(
    "longer and others %s, the ends of what is allowed",
    (value) => {
      expect(parsed(parseText(stored([], { longer: value }))).incomplete).toStrictEqual([]);
      expect(parsed(parseText(stored([], { others: value }))).incomplete).toStrictEqual([]);
    },
  );

  it("other members of the text, of the entry, of answer and of an item are ignored", () => {
    const extra = item({ other: '{"amount":[1.5]}', bookingDate: "7" });
    const answer = objectText({ page: "1", transactions: `[${extra}]`, accounts: "null" });
    const entry = objectText({
      errors: '["E"]',
      as: '"first"',
      from: JSON.stringify(WINDOW.from),
      to: JSON.stringify(WINDOW.to),
      answer,
    });
    const text = objectText({
      errors: '["E"]',
      version: "2",
      rowLimit: "1",
      longer: "100",
      others: "null",
      lists: `[${entry}]`,
    });
    expect(parsed(parseText(text))).toStrictEqual(parseItems([item()]));
  });

  it("the texts that the reader makes for storing can be parsed", async () => {
    const h = readerHarness({
      transactions: [
        reply(200, `{ "transactions" : [ ${item()} ] }`),
        // The longer period has one item more, so the first list is whole.
        reply(200, `{ "transactions" : [ ${item()}, ${item()} ] }`),
      ],
    });
    const fetched = await fetchAccount(h);
    const raw = valueOf(fetched.transactions);
    expect(parsed(parseTransactions(raw, RAW_REF, DEFAULT_PROFILE, RULES))).toStrictEqual(
      parseItems([item()]),
    );
    expect(parsed(parseBody(valueOf(fetched.balance).body)).amount).toBe(150_000);
  });
});

describe("SP1 any texts", () => {
  /** JSON texts of any value, and numbers written in ways that JSON.stringify does not use. */
  const anyJson = fc.oneof(
    fc.json(),
    fc.constantFrom("-0.0", "1e3", "1E-7", "12.345", "99999999999999999999", "1e999", '"\\ud800"'),
  );
  const anyItem = fc.oneof(
    { weight: 1, arbitrary: anyJson },
    {
      weight: 4,
      arbitrary: fc
        .dictionary(
          fc.constantFrom(...Object.keys(ITEM), "accountCurrency", "currencyAmount"),
          anyJson,
        )
        .map((over) => item(over)),
    },
  );
  const anyText = fc.oneof(
    fc.string(),
    fc.json(),
    fc
      .record({
        items: fc.array(anyItem, { maxLength: 4 }),
        longer: fc.oneof({ weight: 4, arbitrary: fc.constant("2") }, anyJson),
        others: fc.oneof({ weight: 4, arbitrary: fc.constant("null") }, anyJson),
        from: fc.oneof({ weight: 9, arbitrary: fc.constant(`"${WINDOW.from}"`) }, anyJson),
        errors: fc.option(anyJson, { nil: undefined }),
      })
      .map(({ items, errors, ...parts }) => stored(items, { ...parts, more: { errors } })),
  );

  it("parseTransactions gives a result and never throws", () => {
    const seen = { ok: 0, json: 0, shape: 0, skipped: 0 };
    fc.assert(
      fc.property(
        fc.oneof(
          { weight: 1, arbitrary: fc.array(anyText, { maxLength: 3 }) },
          { weight: 4, arbitrary: anyText.map((text) => [text]) },
        ),
        (pages) => {
          const result = parseTransactions(
            rawTransactions(...pages),
            RAW_REF,
            DEFAULT_PROFILE,
            RULES,
          );
          if (result.ok) {
            seen.ok += 1;
            if (result.value.skipped.length > 0) seen.skipped += 1;
            return;
          }
          // The only error that the SPEC lets this function give.
          if (result.error.kind !== "invalid-response") throw new Error(result.error.kind);
          expect(result).toStrictEqual(
            refused({ kind: "invalid-response", detail: result.error.detail }),
          );
          seen[result.error.detail] += 1;
        },
      ),
      { numRuns: 500 },
    );
    expectSeen(seen);
  });

  it("parseBalance gives a result and never throws", () => {
    const anyBody = fc.oneof(
      fc.string(),
      fc.json(),
      fc
        .record({
          balance: fc.option(fc.oneof(fc.constant("1500.00"), anyJson), { nil: undefined }),
          availableBalance: fc.option(anyJson, { nil: undefined }),
          currencyCode: fc.oneof(
            { weight: 4, arbitrary: fc.constant('"NOK"') },
            { weight: 1, arbitrary: anyJson },
          ),
        })
        .map(objectText),
    );
    const seen = {
      ok: 0,
      "invalid-response": 0,
      "unsupported-currency": 0,
      "invalid-amount": 0,
      "missing-balance-type": 0,
    };
    fc.assert(
      fc.property(anyBody, (body) => {
        const result = parseBody(body);
        seen[result.ok ? "ok" : result.error.kind] += 1;
      }),
      { numRuns: 500 },
    );
    expectSeen(seen);
  });
});
