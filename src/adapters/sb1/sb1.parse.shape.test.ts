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
    { what: "P1: no rowLimit", text: `{"answer":${EMPTY}}` },
    { what: "P1: rowLimit 0", text: stored([], { rowLimit: "0" }) },
    { what: "rowLimit -1", text: stored([], { rowLimit: "-1" }) },
    { what: "P1: rowLimit 1.5", text: stored([], { rowLimit: "1.5" }) },
    { what: 'P1: rowLimit "100"', text: stored([], { rowLimit: '"100"' }) },
    { what: "rowLimit null", text: stored([], { rowLimit: "null" }) },
    { what: "rowLimit 100.0, not only digits", text: stored([], { rowLimit: "100.0" }) },
    { what: "rowLimit 1e2, not only digits", text: stored([], { rowLimit: "1e2" }) },
    {
      what: "rowLimit 2^53, not a safe integer",
      text: stored([], { rowLimit: "9007199254740992" }),
    },
    { what: "no answer", text: '{"rowLimit":100}' },
    { what: "P1: answer []", text: '{"rowLimit":100,"answer":[]}' },
    { what: "answer null", text: '{"rowLimit":100,"answer":null}' },
    { what: "answer 7", text: '{"rowLimit":100,"answer":7}' },
    { what: "P1: answer {}", text: '{"rowLimit":100,"answer":{}}' },
    { what: "transactions {}", text: '{"rowLimit":100,"answer":{"transactions":{}}}' },
    { what: "transactions null", text: '{"rowLimit":100,"answer":{"transactions":null}}' },
    { what: "transactions 7", text: '{"rowLimit":100,"answer":{"transactions":7}}' },
    { what: "P1: an item 7", text: stored(["7"]) },
    { what: "an item null, after a good one", text: stored([item(), "null"]) },
    { what: "an item [], before a good one", text: stored(["[]", item()]) },
    { what: "an item that is a text", text: stored(['"X"']) },
  ])("$what", ({ text }) => {
    expect(parseText(text)).toStrictEqual(SHAPE_ERROR);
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

  it.each(["1", "9007199254740991"])("rowLimit %s, the ends of what is allowed", (rowLimit) => {
    expect(parsed(parseText(stored([], { rowLimit }))).incomplete).toStrictEqual([]);
  });

  it("other members of the text, of answer and of an item are ignored", () => {
    const extra = item({ other: '{"amount":[1.5]}', bookingDate: "7" });
    const answer = objectText({ page: "1", transactions: `[${extra}]`, accounts: "null" });
    const text = objectText({ errors: '["E"]', version: "2", rowLimit: "100", answer });
    expect(parsed(parseText(text))).toStrictEqual(parseItems([item()]));
  });

  it("the texts that the reader makes for storing can be parsed", async () => {
    const h = readerHarness({
      transactions: [reply(200, `{ "transactions" : [ ${item()} ] }`)],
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
        rowLimit: fc.oneof(fc.constant("2"), anyJson),
        errors: fc.option(anyJson, { nil: undefined }),
      })
      .map(({ items, rowLimit, errors }) => stored(items, { rowLimit, more: { errors } })),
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
