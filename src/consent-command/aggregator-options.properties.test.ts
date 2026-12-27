// T073 consent command: property test of aggregatorOptions (src/consent-command/SPEC.md § Invariants, "Stored
// consent, options and reading (T073)"). Deterministic: a fixed seed.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CONFIG, factId, factsWith, type Key, KEYS } from "../../tests/helpers/consent-command.js";
import { aggregatorOptions } from "./index.js";

/** Any text at all, "unknown" among them. */
const anyText = fc.oneof(
  { weight: 4, arbitrary: fc.string({ unit: "binary" }) },
  { weight: 2, arbitrary: fc.string() },
  { weight: 1, arbitrary: fc.constant("unknown") },
);

const code = fc.stringMatching(/^[A-Z][A-Z0-9_]{0,8}$/);
const codes = fc.array(code, { minLength: 1, maxLength: 4 }).map((list) => list.join(" "));
const word = fc.stringMatching(/^[!-~]{1,20}$/);

/** Texts that have the form of the fact, or almost: a repeat, a path or a zero can occur. */
const likely: Record<Key, fc.Arbitrary<string>> = {
  base_url: fc
    .tuple(
      fc.constantFrom("https://", "https://", "https://", "http://"),
      fc.domain(),
      fc.constantFrom("", "", ":8443", ":443", "/", "/v1"),
      fc.constantFrom("", " (a note)", "\nnote"),
    )
    .map((parts) => parts.join("")),
  jwt_issuer: word,
  jwt_audience: word,
  jwt_max_lifetime_seconds: fc.oneof(
    fc.integer({ min: 0, max: 7200 }).map(String),
    fc.bigInt({ min: 0n, max: 10n ** 400n }).map(String),
  ),
  rate_limited_codes: codes,
  consent_expired_codes: codes,
};

const text = (key: Key) =>
  fc.oneof({ weight: 12, arbitrary: likely[key] }, { weight: 1, arbitrary: anyText });

const texts = fc.record({
  base_url: text("base_url"),
  jwt_issuer: text("jwt_issuer"),
  jwt_audience: text("jwt_audience"),
  jwt_max_lifetime_seconds: text("jwt_max_lifetime_seconds"),
  rate_limited_codes: text("rate_limited_codes"),
  consent_expired_codes: text("consent_expired_codes"),
});

function expectCodes(list: readonly string[], fact: string): void {
  expect(list.length).toBeGreaterThan(0);
  for (const item of list) expect(item).toMatch(/^[A-Z][A-Z0-9_]*$/);
  expect(new Set(list).size).toBe(list.length);
  expect(list.join(" ")).toBe(fact);
}

describe("Invariant: for every text in the six facts, options with the forms of the table or a typed error", () => {
  it("never throws; the lifetime is an integer from 1 to 3600, and an error has the id of one of the six", () => {
    const seen = { options: 0, unknown: 0, invalid: 0 };
    fc.assert(
      fc.property(texts, (values) => {
        const result = aggregatorOptions(factsWith(values), CONFIG);
        if (result.ok) {
          seen.options += 1;
          const o = result.value;
          expect(new URL(o.baseUrl).protocol).toBe("https:");
          expect(new URL(o.baseUrl).origin).toBe(o.baseUrl);
          expect(values.base_url.split(/\s/)[0]).toBe(o.baseUrl);
          for (const claim of [o.jwtIssuer, o.jwtAudience]) expect(claim).toMatch(/^\S+$/);
          expect(o.jwtIssuer).toBe(values.jwt_issuer);
          expect(o.jwtAudience).toBe(values.jwt_audience);
          expect(Number.isInteger(o.jwtLifetimeSeconds)).toBe(true);
          expect(o.jwtLifetimeSeconds).toBeGreaterThanOrEqual(1);
          expect(o.jwtLifetimeSeconds).toBeLessThanOrEqual(3600);
          expectCodes(o.rateLimitedCodes, values.rate_limited_codes);
          expectCodes(o.consentExpiredCodes, values.consent_expired_codes);
        } else {
          const { kind, id } = result.error;
          expect(result.error).toStrictEqual({ kind, id });
          const key = KEYS.find((k) => factId(k) === id);
          if (key === undefined) throw new Error("the id is not one of the six facts");
          expect(kind).toBe(values[key] === "unknown" ? "fact-unknown" : "fact-invalid");
          seen[kind === "fact-unknown" ? "unknown" : "invalid"] += 1;
        }
      }),
      { seed: 73_001, numRuns: 1_000 },
    );
    // Each kind of result has occurred, so none of the checks above was skipped.
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});
