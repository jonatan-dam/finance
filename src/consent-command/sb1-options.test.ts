// T155 consent command: sb1LoginOptions (src/consent-command/SPEC.md § Options of the login and § Details of the
// stored access, "Options"; acceptance criterion SL3, and CC21 for the examples P1 to P9). Synthetic facts only.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type FactChange,
  type FactChanges,
  type FactKey,
  NEEDED_KEYS,
  type NeededKey,
  OPTIONS,
  sb1Bank,
  SB1_CONFIG,
  sb1FactId,
  sb1FactsWith,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clientOf } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { createSb1Login, type Sb1LoginOptions } from "../adapters/sb1/index.js";
import type { FactUnit } from "../facts/index.js";
import { sb1LoginOptions } from "./index.js";

const run = (changes: FactChanges = {}, bankKey?: string) =>
  sb1LoginOptions(sb1FactsWith(changes), SB1_CONFIG, sb1Bank(bankKey));
const ok = (over: Partial<Sb1LoginOptions> = {}) => ({ ok: true, value: { ...OPTIONS, ...over } });
/** Exactly the keys `kind` and `id` (compared with toStrictEqual), so no part of a value. */
const unknown = (key: FactKey) => ({
  ok: false,
  error: { kind: "fact-unknown", id: sb1FactId(key) },
});
const invalid = (key: FactKey) => ({
  ok: false,
  error: { kind: "fact-invalid", id: sb1FactId(key) },
});
const KEY_MISSING = { ok: false, error: { kind: "bank-key-missing" } };

describe("SL3 synthetic examples P1 to P9", () => {
  const examples: readonly [string, FactChanges, string | undefined, unknown][] = [
    ["P1 the setup", {}, undefined, ok()],
    [
      "P2 both optional facts are known",
      { refresh_rolls_forward: "yes", "api.refresh_end_field": "syn_end" },
      undefined,
      ok({ refreshRollsForward: true, refreshEndField: "syn_end" }),
    ],
    [
      "P3 both optional facts have another form",
      { refresh_rolls_forward: "perhaps", "api.refresh_end_field": "two words" },
      undefined,
      ok(),
    ],
    [
      "P4 a bank parameter, and a bank with a key",
      { "api.bank_parameter": "syn_bank" },
      "bank-x",
      ok({ bankParameter: { name: "syn_bank", value: "bank-x" } }),
    ],
    [
      "P5 a bank parameter, and a bank without a key",
      { "api.bank_parameter": "syn_bank" },
      undefined,
      KEY_MISSING,
    ],
    [
      "P6 a token address with http",
      { "api.token_url": "http://login.example/token" },
      undefined,
      invalid("api.token_url"),
    ],
    [
      "P7 a wrong client authentication before an unknown scope",
      { "api.client_authentication": "form", "api.login_scope": "unknown" },
      undefined,
      invalid("api.client_authentication"),
    ],
    [
      "P8 a repeated code",
      { "api.grant_refused_codes": "a a" },
      undefined,
      invalid("api.grant_refused_codes"),
    ],
    [
      "P9 a lifetime of 0 days",
      { refresh_token_lifetime: "0" },
      undefined,
      invalid("refresh_token_lifetime"),
    ],
    [
      "P9 a lifetime of 20 minutes",
      { refresh_token_lifetime: { value: "20", unit: "minutes" } },
      undefined,
      invalid("refresh_token_lifetime"),
    ],
  ];
  for (const [name, changes, bankKey, expected] of examples)
    it(name, () => {
      expect(run(changes, bankKey)).toStrictEqual(expected);
    });
});

/** A unit that is wrong for the fact, with a value that is right for the option where that is possible. */
const wrongUnit = (key: NeededKey): FactChange => {
  const units: Partial<Record<NeededKey, FactUnit>> = {
    access_token_lifetime: "days",
    refresh_token_lifetime: "minutes",
  };
  return { value: "20", unit: units[key] ?? "days" };
};

describe("SL3 one failing fact", () => {
  for (const key of NEEDED_KEYS)
    it(`${key}: "unknown" and a missing fact give fact-unknown, a wrong unit fact-invalid`, () => {
      expect(run({ [key]: "unknown" })).toStrictEqual(unknown(key));
      expect(run({ [key]: { value: "unknown", unit: "NOK" } })).toStrictEqual(unknown(key));
      expect(run({ [key]: null })).toStrictEqual(unknown(key));
      expect(run({ [key]: wrongUnit(key) })).toStrictEqual(invalid(key));
    });

  it("a lifetime as text is fact-invalid", () => {
    for (const key of ["access_token_lifetime", "refresh_token_lifetime"] as const)
      expect(run({ [key]: { value: "20", unit: "text" } }), key).toStrictEqual(invalid(key));
  });
});

describe("SL3 two failing facts: the first in the order of the table is reported", () => {
  for (const [i, first] of NEEDED_KEYS.entries())
    for (const second of NEEDED_KEYS.slice(i + 1))
      it(`${first} before ${second}, however each of them fails`, () => {
        for (const [a, expected] of [
          ["unknown", unknown],
          [null, unknown],
          [wrongUnit(first), invalid],
        ] as const)
          for (const b of ["unknown", null, wrongUnit(second)])
            expect(run({ [first]: a, [second]: b })).toStrictEqual(expected(first));
      });

  it("a missing bank key is reported only after all eight facts", () => {
    for (const key of ["api.grant_refused_codes", "refresh_token_lifetime"] as const)
      expect(run({ "api.bank_parameter": "syn_bank", [key]: "unknown" })).toStrictEqual(
        unknown(key),
      );
  });
});

/** Every text gives the options of P1 with `option(text)`. */
function expectAccepted(
  key: FactKey,
  texts: readonly string[],
  option: (text: string) => Partial<Sb1LoginOptions>,
  bankKey?: string,
) {
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts)
    expect(run({ [key]: text }, bankKey), JSON.stringify(text)).toStrictEqual(ok(option(text)));
}
/** Every text gives `fact-invalid` with the fact's id. */
function expectRefused(key: NeededKey, texts: readonly string[]) {
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts)
    expect(run({ [key]: text }), JSON.stringify(text)).toStrictEqual(invalid(key));
}

describe("SL3 the form of each fact", () => {
  for (const [key, option] of [
    ["api.authorize_url", "authorizeUrl"],
    ["api.token_url", "tokenUrl"],
  ] as const) {
    it(`${key}: an https address that is written as its URL gives it`, () => {
      expectAccepted(
        key,
        ["https://login.example/", "https://login.example:8443/a/b", "https://a.b.example/x.y"],
        (text) => ({ [option]: text }),
      );
    });

    it(`${key}: another protocol, a user, a query, a fragment or another spelling is refused`, () => {
      expectRefused(key, [
        "",
        "login.example/token",
        "ftp://login.example/token",
        "https://login.example",
        "https://user@login.example/token",
        "https://user:word@login.example/token",
        "https://login.example/token?a=1",
        "https://login.example/token?",
        "https://login.example/token#a",
        "https://login.example/token#",
        "https://Login.example/token",
        "https://login.example:443/token",
        " https://login.example/token",
        "https://login.example/token (a note)",
      ]);
    });
  }

  it("api.client_authentication: only body and basic", () => {
    expectAccepted("api.client_authentication", ["body", "basic"], (text) => ({
      clientAuthentication: text as "body" | "basic",
    }));
    expectRefused("api.client_authentication", ["", "Body", "basic ", "none", "body basic"]);
  });

  it("api.login_scope: none, or words with one space between them", () => {
    expectAccepted(
      "api.login_scope",
      ["read", "read accounts", "! #[]~", "None", "https://api.example/read"],
      (text) => ({ scope: text }),
    );
    expectRefused("api.login_scope", [
      "",
      " ",
      " read",
      "read ",
      "read  accounts",
      "read\taccounts",
      "read\n",
      'read"',
      "read\\",
      "lesé",
      "read\u007f",
    ]);
  });

  it("api.bank_parameter: none, or a name of 1 to 64 characters; the value is the bank's key", () => {
    expectAccepted(
      "api.bank_parameter",
      ["a", "Az09._-", "x".repeat(64)],
      (name) => ({ bankParameter: { name, value: "bank-x" } }),
      "bank-x",
    );
    expectRefused("api.bank_parameter", [
      "",
      "two words",
      "a=b",
      "a&b",
      "ø",
      "a\n",
      "x".repeat(65),
    ]);
  });

  it("api.bank_parameter: a key that the login does not need is left out", () => {
    expect(run({}, "bank-x")).toStrictEqual(ok());
  });

  it("api.grant_refused_codes: codes with one space between them, in their order, no repeats", () => {
    expectAccepted(
      "api.grant_refused_codes",
      ["a", "invalid_grant expired.token", "Z9_.- b A"],
      (text) => ({ grantRefusedCodes: text.split(" ") }),
    );
    expectRefused("api.grant_refused_codes", [
      "",
      " a",
      "a ",
      "a  b",
      "a,b",
      "9a",
      "_a",
      "a\n",
      "a b a",
      "å",
    ]);
  });

  for (const [key, option] of [
    ["access_token_lifetime", "accessTokenMinutes"],
    ["refresh_token_lifetime", "refreshTokenDays"],
  ] as const)
    it(`${key}: 1 to 99999`, () => {
      expectAccepted(key, ["1", "10", "99999"], (text) => ({ [option]: Number(text) }));
      expectRefused(key, ["0", "100000"]);
    });

  it("refresh_rolls_forward: true only for the text yes, and never an error", () => {
    for (const change of [
      null,
      "unknown",
      "no",
      "Yes",
      "yes ",
      "",
      "true",
      { value: "true", unit: "boolean" },
      { value: "1", unit: "days" },
    ] as const)
      expect(run({ refresh_rolls_forward: change }), JSON.stringify(change)).toStrictEqual(ok());
  });

  it("api.refresh_end_field: a name, and null for everything else, never an error", () => {
    expectAccepted("api.refresh_end_field", ["a", "Az09._-", "x".repeat(64)], (text) => ({
      refreshEndField: text,
    }));
    for (const change of [
      null,
      "unknown",
      "none",
      "",
      "a b",
      "ø",
      "x".repeat(65),
      { value: "20", unit: "days" },
    ] as const)
      expect(run({ "api.refresh_end_field": change }), JSON.stringify(change)).toStrictEqual(ok());
  });
});

describe("SL3 the config", () => {
  it("requestTimeoutMs is request_timeout_ms, and no other setting is used", () => {
    const config = {
      ...SB1_CONFIG,
      max_retries: 7,
      retry_backoff_ms: 11,
      max_pages: 13,
      request_timeout_ms: 17,
    };
    expect(sb1LoginOptions(sb1FactsWith(), config, sb1Bank())).toStrictEqual(
      ok({ requestTimeoutMs: 17 }),
    );
  });

  it("the adapter of the bank is not checked", () => {
    const bank = { ...sb1Bank(), adapter: "enable-banking" as const };
    expect(sb1LoginOptions(sb1FactsWith(), SB1_CONFIG, bank)).toStrictEqual(ok());
  });
});

describe("SL3 property: any text in any of the text facts", () => {
  it("gives options that createSb1Login accepts, or an error with only the kind and an id of the table", () => {
    const seen = { options: 0, unknown: 0, invalid: 0, keyMissing: 0 };
    const likely: Record<(typeof TEXT_KEYS)[number], fc.Arbitrary<string>> = {
      "api.authorize_url": fc.webUrl({ validSchemes: ["https", "http"] }),
      "api.token_url": fc.webUrl({
        validSchemes: ["https"],
        withQueryParameters: true,
      }),
      "api.client_authentication": fc.constantFrom("body", "basic", "form"),
      "api.login_scope": fc.stringMatching(/^[!-~]{1,9}( [!-~]{1,9})?$/),
      "api.bank_parameter": fc.constantFrom("none", "syn_bank", "a b"),
      "api.grant_refused_codes": fc.stringMatching(/^[a-c]( [a-c])?$/),
      refresh_rolls_forward: fc.constantFrom("yes", "no"),
      "api.refresh_end_field": fc.string(),
    };
    /** At most two facts differ from the setup, so that every kind of result occurs. */
    const change = fc
      .constantFrom(...TEXT_KEYS)
      .chain((key) =>
        fc.tuple(
          fc.constant(key),
          fc.oneof(
            { weight: 6, arbitrary: likely[key] },
            { weight: 2, arbitrary: fc.string({ unit: "binary" }) },
            { weight: 1, arbitrary: fc.constant("unknown") },
          ),
        ),
      );
    fc.assert(
      fc.property(fc.array(change, { maxLength: 2 }), fc.boolean(), (changes, withKey) => {
        const result = run(Object.fromEntries(changes), withKey ? "bank-x" : undefined);
        if (result.ok) {
          seen.options += 1;
          const http = () => Promise.reject(new Error("no request"));
          const deps = { http, client: clientOf("id", "secret"), now: () => new Date(0) };
          expect(() => createSb1Login(deps, result.value)).not.toThrow();
        } else if (result.error.kind === "bank-key-missing") {
          seen.keyMissing += 1;
          expect(withKey).toBe(false);
          expect(result.error).toStrictEqual({ kind: "bank-key-missing" });
        } else {
          const { kind, id } = result.error;
          expect(result.error).toStrictEqual({ kind, id });
          expect(NEEDED_KEYS.map(sb1FactId)).toContain(id);
          seen[kind === "fact-unknown" ? "unknown" : "invalid"] += 1;
        }
      }),
      { seed: 155_001, numRuns: 1_000 },
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

/** The facts whose unit is `text`. */
const TEXT_KEYS = [
  "api.authorize_url",
  "api.token_url",
  "api.client_authentication",
  "api.login_scope",
  "api.bank_parameter",
  "api.grant_refused_codes",
  "refresh_rolls_forward",
  "api.refresh_end_field",
] as const;
