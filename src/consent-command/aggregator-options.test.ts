// T073 consent command: aggregatorOptions (src/consent-command/SPEC.md § Start of a command, the table and
// "Details (T073)"; acceptance criteria CC3, CC22 and CC21 for the examples O1 to O8). Synthetic facts only.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Change,
  CONFIG,
  factId,
  FACTS_FILE,
  factsWith,
  type Key,
  KEYS,
} from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { valueOf } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
import { loadFacts } from "../facts/index.js";
import { aggregatorOptions } from "./index.js";

/** The options of O1. */
const O1 = {
  baseUrl: "https://aggregator.example",
  jwtIssuer: "issuer.example",
  jwtAudience: "audience.example",
  jwtLifetimeSeconds: 3600,
  rateLimitedCodes: ["LIMIT_A"],
  consentExpiredCodes: ["GONE_A", "GONE_B"],
  maxRetries: 2,
  retryBackoffMs: 1000,
  maxPages: 50,
  requestTimeoutMs: 10_000,
};

type Changes = Partial<Record<Key, Change>>;
const run = (changes: Changes) => aggregatorOptions(factsWith(changes), CONFIG);
const ok = (over: Partial<typeof O1> = {}) => ({ ok: true, value: { ...O1, ...over } });
/** Exactly the keys `kind` and `id` (compared with toStrictEqual), so no part of a value. */
const unknown = (key: Key) => ({ ok: false, error: { kind: "fact-unknown", id: factId(key) } });
const invalid = (key: Key) => ({ ok: false, error: { kind: "fact-invalid", id: factId(key) } });

describe("CC21 Synthetic examples, aggregatorOptions", () => {
  it("O1 the setup, read from the synthetic facts file", () => {
    const facts = valueOf(loadFacts(repoPath(FACTS_FILE)));
    expect(aggregatorOptions(facts, CONFIG)).toStrictEqual(ok());
  });

  const examples: readonly [string, Changes, unknown][] = [
    ["O2 a lifetime of 600", { jwt_max_lifetime_seconds: "600" }, ok({ jwtLifetimeSeconds: 600 })],
    ["O3 unknown codes", { rate_limited_codes: "unknown" }, unknown("rate_limited_codes")],
    ["O4 no audience in the file", { jwt_audience: null }, unknown("jwt_audience")],
    [
      "O5 a base URL with a trailing slash",
      { base_url: "https://aggregator.example/" },
      invalid("base_url"),
    ],
    [
      "O6 a repeated code",
      { consent_expired_codes: "GONE_A GONE_A" },
      invalid("consent_expired_codes"),
    ],
    ["O7 a lifetime of 0", { jwt_max_lifetime_seconds: "0" }, invalid("jwt_max_lifetime_seconds")],
    [
      "O7 a lifetime with the unit days",
      { jwt_max_lifetime_seconds: { value: "7200", unit: "days" } },
      invalid("jwt_max_lifetime_seconds"),
    ],
    [
      "O8 an http base URL and an unknown issuer",
      { base_url: "http://aggregator.example", jwt_issuer: "unknown" },
      invalid("base_url"),
    ],
  ];
  for (const [name, changes, expected] of examples)
    it(name, () => {
      expect(run(changes)).toStrictEqual(expected);
    });
});

/** Every text gives the options of O1 with `option(text)`. */
function expectAccepted(key: Key, texts: readonly string[], option: (text: string) => object) {
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts)
    expect(run({ [key]: text }), JSON.stringify(text)).toStrictEqual(ok(option(text)));
}

/** Every text gives `fact-invalid` with the fact's id. */
function expectRefused(key: Key, texts: readonly string[]) {
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts)
    expect(run({ [key]: text }), JSON.stringify(text)).toStrictEqual(invalid(key));
}

describe("CC3 base_url: the text before the first white space, an https origin", () => {
  const origin = "https://aggregator.example";

  it("the text ends at the first white space of any kind", () => {
    expectAccepted(
      "base_url",
      ["", " ", " (a note)", "\ta note", "\na note", "\r\na note", "\u00a0note", "\u2028note"].map(
        (rest) => origin + rest,
      ),
      () => ({ baseUrl: origin }),
    );
  });

  it("another port than 443, a subdomain and a host in ASCII form are accepted", () => {
    expectAccepted(
      "base_url",
      [
        "https://aggregator.example:8443",
        "https://aggregator.example:80",
        "https://api.eu.aggregator.example",
        "https://xn--bcher-kva.example",
      ],
      (text) => ({ baseUrl: text }),
    );
  });

  it("a text that is not a URL, or has another protocol, is refused", () => {
    expectRefused("base_url", [
      "",
      "aggregator.example",
      "//aggregator.example",
      "https://",
      "https:// aggregator.example",
      "http://aggregator.example",
      "ftp://aggregator.example",
      "wss://aggregator.example",
      "blob:https://aggregator.example",
    ]);
  });

  it("an https URL that does not equal its origin is refused", () => {
    expectRefused("base_url", [
      `${origin}/`,
      `${origin}/ (a note)`,
      `${origin}/v1`,
      `${origin}?a=1`,
      `${origin}?`,
      `${origin}#a`,
      `${origin}#`,
      `${origin}:443`,
      `${origin}:`,
      "https://user@aggregator.example",
      "https://user:word@aggregator.example",
      "https://Aggregator.example",
      "HTTPS://aggregator.example",
      "https:aggregator.example",
      "https:\\\\aggregator.example",
      "https://bücher.example",
    ]);
  });

  it("a text that begins with white space is refused", () => {
    expectRefused(
      "base_url",
      [" ", "\t", "\n", "\u00a0"].map((space) => space + origin),
    );
  });
});

describe("CC3 jwt_issuer and jwt_audience: not empty, no white space", () => {
  for (const [key, option] of [
    ["jwt_issuer", "jwtIssuer"],
    ["jwt_audience", "jwtAudience"],
  ] as const) {
    it(`${key}: any text without white space is accepted as it is`, () => {
      expectAccepted(key, ["x", "https://a.example/b?c=1", "Unknown", "ø", "0"], (text) => ({
        [option]: text,
      }));
    });

    it(`${key}: an empty text and white space at any place are refused`, () => {
      expectRefused(key, [
        "",
        " ",
        "a b",
        " a",
        "a ",
        "a\n",
        "a\tb",
        "a\u00a0b",
        "a\u3000b",
        "\ufeffa",
      ]);
    });
  }
});

describe("CC3 jwt_max_lifetime_seconds: a decimal integer of at least 1, used up to 3600", () => {
  it("the option is the fact when that is below 3600", () => {
    expectAccepted("jwt_max_lifetime_seconds", ["1", "9", "10", "3599"], (text) => ({
      jwtLifetimeSeconds: Number(text),
    }));
  });

  it("the option is 3600 from 3600 on, with any number of digits", () => {
    expectAccepted(
      "jwt_max_lifetime_seconds",
      ["3600", "3601", "10000", "9007199254740993", "9".repeat(400)],
      () => ({ jwtLifetimeSeconds: 3600 }),
    );
  });

  it("any other text is refused", () => {
    expectRefused("jwt_max_lifetime_seconds", [
      "",
      "0",
      "00",
      "0600",
      "-1",
      "+600",
      "600.0",
      "600,0",
      "6e2",
      "0x10",
      "1_000",
      "1 000",
      " 600",
      "600 ",
      "600\n",
      "600s",
      "Infinity",
      "NaN",
      "\u0666\u0660\u0660",
    ]);
  });
});

describe("CC3 rate_limited_codes and consent_expired_codes: codes separated by one space", () => {
  for (const [key, option] of [
    ["rate_limited_codes", "rateLimitedCodes"],
    ["consent_expired_codes", "consentExpiredCodes"],
  ] as const) {
    it(`${key}: one or more codes are accepted, in the order of the fact`, () => {
      for (const codes of [["A"], ["A1_"], ["Z_9", "A_B", "M"], ["AB", "A", "ABC"]])
        expect(run({ [key]: codes.join(" ") }), codes.join(" ")).toStrictEqual(
          ok({ [option]: codes }),
        );
    });

    it(`${key}: no code, another form, another separator and a repeat are refused`, () => {
      expectRefused(key, [
        "",
        " ",
        "code_a",
        "CODEa",
        "1A",
        "_A",
        "CODE-A",
        "CODE.A",
        "ÅA",
        " A",
        "A ",
        "A\n",
        "A  B",
        "A\tB",
        "A\nB",
        "A\u00a0B",
        "A,B",
        "A, B",
        "A b",
        "A A",
        "A B A",
      ]);
    });
  }

  it("the two lists are not compared with each other", () => {
    expect(run({ rate_limited_codes: "SAME_A", consent_expired_codes: "SAME_A" })).toStrictEqual(
      ok({ rateLimitedCodes: ["SAME_A"], consentExpiredCodes: ["SAME_A"] }),
    );
  });
});

describe("CC3 the four settings of the config", () => {
  it("each option is its own setting, also at the lowest values of the config", () => {
    const facts = factsWith();
    expect(
      aggregatorOptions(facts, {
        ...CONFIG,
        max_retries: 7,
        retry_backoff_ms: 11,
        max_pages: 13,
        request_timeout_ms: 17,
      }),
    ).toStrictEqual(ok({ maxRetries: 7, retryBackoffMs: 11, maxPages: 13, requestTimeoutMs: 17 }));
    expect(
      aggregatorOptions(facts, {
        ...CONFIG,
        max_retries: 0,
        retry_backoff_ms: 0,
        max_pages: 1,
        request_timeout_ms: 1,
      }),
    ).toStrictEqual(ok({ maxRetries: 0, retryBackoffMs: 0, maxPages: 1, requestTimeoutMs: 1 }));
  });
});

/** A text with the right form for each fact that also parses under the unit `days`, where there is one. */
const DAYS = { value: "7200", unit: "days" } as const;

describe("CC22 one failing fact", () => {
  for (const key of KEYS) {
    it(`${key}: "unknown" and a missing id give fact-unknown, the unit days gives fact-invalid`, () => {
      expect(run({ [key]: "unknown" })).toStrictEqual(unknown(key));
      expect(run({ [key]: null })).toStrictEqual(unknown(key));
      expect(run({ [key]: DAYS })).toStrictEqual(invalid(key));
    });
  }

  it("the unit account_number is read as text too, because asText reads it", () => {
    expect(run({ jwt_issuer: { value: "0000", unit: "account_number" } })).toStrictEqual(
      ok({ jwtIssuer: "0000" }),
    );
  });

  it("without any fact the first one is reported", () => {
    const none = Object.fromEntries(KEYS.map((key) => [key, null]));
    expect(run(none)).toStrictEqual(unknown("base_url"));
  });
});

describe("CC22 two failing facts", () => {
  /** Ways to fail: the change, and the error it gives. A space alone breaks the form of each fact. */
  const failures: readonly [Change, (key: Key) => object][] = [
    ["unknown", unknown],
    [null, unknown],
    [DAYS, invalid],
    [" ", invalid],
  ];

  for (const [i, first] of KEYS.entries())
    for (const second of KEYS.slice(i + 1))
      it(`${first} is reported before ${second}, however each of them fails`, () => {
        for (const [a, expected] of failures)
          for (const [b] of failures)
            expect(run({ [first]: a, [second]: b })).toStrictEqual(expected(first));
      });
});
