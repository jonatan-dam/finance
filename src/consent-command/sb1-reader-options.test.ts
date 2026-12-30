// T178 consent command: `sb1ReaderOptions` (src/consent-command/SPEC.md § Options of the reader; examples Q1 to Q8, SL14).
// The facts are those of fixtures/consent-command/sb1.json; every value is synthetic.
import { inspect } from "node:util";
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type FactChange,
  READER_NEEDED_KEYS,
  READER_OPTIONS,
  type ReaderFactChanges,
  readerFactsWith,
  type ReaderKey,
  SB1_CONFIG,
  sb1FactId,
  STABLE_KEY,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Reader, type Sb1ReaderOptions } from "../adapters/sb1/index.js";
import type { Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { sb1ReaderOptions } from "./index.js";

const optionsOf = (changes: ReaderFactChanges = {}, config: Sb1Config = SB1_CONFIG) =>
  sb1ReaderOptions(readerFactsWith(changes), config);
const failing = (kind: "fact-unknown" | "fact-invalid", key: ReaderKey) => ({
  ok: false,
  error: { kind, id: sb1FactId(key) },
});
/** The real reader takes the options; it throws `RangeError` for one that is not usable. */
const makeReader = (options: Sb1ReaderOptions) =>
  createSb1Reader(
    {
      http: () => Promise.resolve({ ok: false, failure: "network" }),
      sleep: () => Promise.resolve(),
      log: () => undefined,
    },
    options,
  );

describe("SL14 options of the reader: the examples", () => {
  it("has the signature of the SPEC", () => {
    expectTypeOf(sb1ReaderOptions).toEqualTypeOf<
      (
        facts: FactIndex,
        config: Sb1Config,
      ) => MoneyResult<
        Sb1ReaderOptions,
        { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string }
      >
    >();
    expect(optionsOf().ok).toBe(true);
  });

  it("Q1 gives the values of the facts and of the config, and the row limit as a number", () => {
    expect(optionsOf()).toEqual({ ok: true, value: READER_OPTIONS });
  });

  it("takes the retries, the wait and the time limit from the config, and not max_pages", () => {
    const config = {
      ...SB1_CONFIG,
      max_retries: 0,
      retry_backoff_ms: 250,
      request_timeout_ms: 7_000,
      max_pages: 9,
    };
    expect(optionsOf({}, config)).toEqual({
      ok: true,
      value: { ...READER_OPTIONS, maxRetries: 0, retryBackoffMs: 250, requestTimeoutMs: 7_000 },
    });
  });

  it("Q2 the text yes says that a key stays the same", () => {
    expect(optionsOf({ [STABLE_KEY]: "yes" })).toEqual({
      ok: true,
      value: { ...READER_OPTIONS, accountKeyStable: true },
    });
  });

  it("Q3 any other text, a missing fact and another unit say that it is not known, and are no error", () => {
    const others: FactChange[] = [
      "perhaps",
      null,
      { value: "1", unit: "days" },
      { value: "unknown", unit: "days" },
      "no",
      "Yes",
      "yes please",
    ];
    for (const change of others)
      expect(optionsOf({ [STABLE_KEY]: change })).toEqual({ ok: true, value: READER_OPTIONS });
  });

  const invalid: readonly (readonly [string, ReaderKey, readonly string[]])[] = [
    [
      "Q4 a base address that is not a plain https origin",
      "api.base_url",
      [
        "https://api.example/",
        "http://api.example",
        "https://api.example/v1",
        "https://u@api.example",
        "https://API.example",
        "api.example",
      ],
    ],
    ["an accept header that is too long", "api.accept_header", ["a".repeat(257), "a\u00e5"]],
    [
      "Q8 a request for the accounts with a dot segment, or of another form",
      "api.accounts_request",
      ["/syn/../x", "/syn/%2e%2e/x", "/syn/%2E./x", "syn/accounts", "//syn", "/syn#x", "/syn/{a}"],
    ],
    [
      "a request for the transactions without each placeholder once",
      "api.transactions_request",
      [
        "/syn?account={account}&from={from}",
        "/syn?account={account}&from={from}&to={to}&x={to}",
        "/syn/{account}?from={from}&to={to}",
        "/syn?account={account}&from={from}&to={to}&rowLimit=5",
      ],
    ],
    [
      "Q6 a row limit that is not 1 to 9 digits without a zero in front",
      "api.row_limit",
      ["0", "03", "1.5", "-3", "3 ", "1e3", "1000000000"],
    ],
  ];
  for (const [what, key, values] of invalid)
    it(`${what} is invalid`, () => {
      for (const value of values)
        expect(optionsOf({ [key]: value }), value).toEqual(failing("fact-invalid", key));
    });

  it("takes a row limit of 1 and one of 9 digits", () => {
    for (const rowLimit of [1, 999_999_999])
      expect(optionsOf({ "api.row_limit": String(rowLimit) })).toEqual({
        ok: true,
        value: { ...READER_OPTIONS, rowLimit },
      });
  });

  it("Q5 an unknown row limit is an unknown fact", () => {
    expect(optionsOf({ "api.row_limit": "unknown" })).toEqual(
      failing("fact-unknown", "api.row_limit"),
    );
  });

  it("Q7 the accept header is reported before the request for the transactions", () => {
    const changes = {
      "api.transactions_request": "/syn/transactions?account={account}&from={from}",
      "api.accept_header": "unknown",
    };
    expect(optionsOf(changes)).toEqual(failing("fact-unknown", "api.accept_header"));
  });
});

describe("SL14 options of the reader: each fact", () => {
  for (const key of READER_NEEDED_KEYS)
    it(`${key}: unknown with any unit, missing and a wrong unit give their kind and the full id`, () => {
      const { value } = { value: "3" };
      expect(optionsOf({ [key]: "unknown" })).toEqual(failing("fact-unknown", key));
      expect(optionsOf({ [key]: { value: "unknown", unit: "days" } })).toEqual(
        failing("fact-unknown", key),
      );
      expect(optionsOf({ [key]: null })).toEqual(failing("fact-unknown", key));
      expect(optionsOf({ [key]: { value, unit: "days" } })).toEqual(failing("fact-invalid", key));
    });

  it("with two failing facts the first in the order of the table is reported", () => {
    let pairs = 0;
    for (const [i, first] of READER_NEEDED_KEYS.entries())
      for (const second of READER_NEEDED_KEYS.slice(i + 1)) {
        pairs += 1;
        const wrong = { value: "1", unit: "days" } as const;
        expect(optionsOf({ [first]: wrong, [second]: null })).toEqual(
          failing("fact-invalid", first),
        );
        expect(optionsOf({ [first]: null, [second]: wrong })).toEqual(
          failing("fact-unknown", first),
        );
      }
    expect(pairs).toBe(10);
  });
});

describe("SL14 options of the reader: any texts", () => {
  const texts: Readonly<Record<ReaderKey, readonly string[]>> = {
    "api.base_url": ["https://api.example", "https://api.example:8443", "https://[::1]", "https:"],
    "api.accept_header": ["application/json", "*/*", "a".repeat(256), "\u007f"],
    "api.accounts_request": ["/", "/syn?all=true", "/a/%2e%2E/b", "/a?x={to}", "/a?b?c"],
    "api.transactions_request": [
      "/t?{account}{from}{to}",
      "/t?a={account}&f={from}&t={to}",
      "/%2e/t?a={account}&f={from}&t={to}",
      "/t?a={account}&f={from}&t={to}&row%4cimit=1",
      "/t?a={{to}account}&f={from}",
    ],
    "api.row_limit": ["1", "999999999", "1000000000", "0"],
    [STABLE_KEY]: ["yes", "no"],
  };
  const textOf = (key: ReaderKey) =>
    fc.oneof(
      { weight: 4, arbitrary: fc.constantFrom(...texts[key]) },
      { weight: 1, arbitrary: fc.string({ minLength: 1, maxLength: 40, unit: "grapheme" }) },
    );
  const facts = fc.record({
    "api.base_url": textOf("api.base_url"),
    "api.accept_header": textOf("api.accept_header"),
    "api.accounts_request": textOf("api.accounts_request"),
    "api.transactions_request": textOf("api.transactions_request"),
    "api.row_limit": textOf("api.row_limit"),
    [STABLE_KEY]: textOf(STABLE_KEY),
  });

  it("does not throw, gives only options that the reader takes, and an error with nothing but its kind and id", () => {
    const seen = { options: 0, errors: 0 };
    fc.assert(
      fc.property(facts, (changes) => {
        let index: FactIndex;
        try {
          index = readerFactsWith(changes);
        } catch {
          return; // not a facts file that `parseFacts` takes
        }
        const result = sb1ReaderOptions(index, SB1_CONFIG);
        if (result.ok) {
          expect(() => makeReader(result.value)).not.toThrow();
          seen.options += 1;
          return;
        }
        expect(Object.keys(result.error).sort()).toEqual(["id", "kind"]);
        expect(READER_NEEDED_KEYS.map(sb1FactId)).toContain(result.error.id);
        seen.errors += 1;
      }),
      { seed: 178_001, numRuns: 2_000 },
    );
    expect(seen.options).toBeGreaterThan(20);
    expect(seen.errors).toBeGreaterThan(20);
  });

  it("no error holds a part of the value", () => {
    for (const key of READER_NEEDED_KEYS) {
      const result = optionsOf({ [key]: "factmark {q178x}\u00e5" });
      expect(result).toEqual(failing("fact-invalid", key));
      expect(JSON.stringify(result) + inspect(result)).not.toMatch(/factmark|q178x/);
    }
  });
});
