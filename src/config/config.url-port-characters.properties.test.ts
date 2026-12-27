// T030 config: property-test invariants for the port and characters of actual.server_url and
// adapters.enable_banking.redirect_url (src/config/SPEC.md § Invariants › Property-test invariants
// (T030)). Only the URL strings are generated; the rest of each config is the synthetic valid fixture.
// Hosts are *.example, localhost or [::1].
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

// Characters that are invisible or look like ASCII, written by code point.
const FIRST_NON_ASCII = String.fromCodePoint(0x0080);
const SOFT_HYPHEN = String.fromCodePoint(0x00ad);
const CYRILLIC_A = String.fromCodePoint(0x0430);
const ZERO_WIDTH_SPACE = String.fromCodePoint(0x200b);
const KELVIN_SIGN = String.fromCodePoint(0x212a);
const FULL_STOP = String.fromCodePoint(0x3002); // ideographic full stop
const WIDE_ZERO = String.fromCodePoint(0xff10); // full-width digit

/** Accepted in both fields: criteria N1 and N4–N7. */
const VALID_IN_BOTH = [
  "https://app.example:1",
  "https://app.example:80",
  "https://app.example:443",
  "https://app.example:8443/cb",
  "https://app.example:65535",
  "http://localhost:1",
  "http://localhost:65535/cb",
  "https://[::1]",
  "https://[::1]:8443/cb",
  "https://app.example/a:0",
  "https://app.example/cb:",
  "http://localhost/a:0",
  "https://xn--nkkel-vua.example",
  "https://xn--nkkel-vua.example:8443/cb",
  "https://app.example/b%C3%B8",
  "https://app.example/a%20b",
] as const;

/** Accepted as server_url: criterion U1, and N1 and N4–N7. */
const VALID_SERVER_URLS = [
  "https://actual.example",
  "https://actual.example/",
  "https://actual.example:5006",
  "https://actual.example:5006/budget",
  "https://actual.example/budget/",
  "https://actual.example/a%20b",
  "https://Actual.Example",
  "https://localhost:5006",
  "http://localhost",
  "http://localhost/",
  "http://localhost:5006",
  "http://localhost:5006/budget",
  ...VALID_IN_BOTH,
] as const;

/** Accepted as redirect_url: criteria R1 and R2, and N1 and N4–N7 with the redirect-only values. */
const VALID_REDIRECT_URLS = [
  "https://app.example",
  "https://app.example/",
  "https://app.example/consent/callback",
  "https://app.example:8443/cb",
  "https://App.Example/cb",
  "https://app.example/a%20b",
  "https://localhost:8080/cb",
  "http://localhost",
  "http://localhost/",
  "http://localhost:8080",
  "http://localhost:8080/cb",
  "https://app.example/cb?x=1",
  "https://app.example/cb?",
  "https://app.example?x=1",
  "http://localhost?x=1",
  "http://localhost:8080?x=1",
  "https://app.example/cb?x=1?y=2",
  "https://app.example/cb?u=a%40b",
  "https://app.example/cb?u=https://b.example/x",
  ...VALID_IN_BOTH,
  "https://app.example/cb?x=:0",
  "https://app.example?x=a:0",
  "https://app.example/cb?u=https://b.example:0",
  "https://app.example/cb?x=%C3%B8",
  "https://app.example?x=%C3%B8",
] as const;

const FIELDS = [
  { path: "actual.server_url", validUrl: fc.constantFrom(...VALID_SERVER_URLS) },
  {
    path: "adapters.enable_banking.redirect_url",
    validUrl: fc.constantFrom(...VALID_REDIRECT_URLS),
  },
] as const;

function parseWith(path: string, s: string): ConfigResult<InstanceConfig> {
  return parseConfig(setAt(validConfig(), path, s), FILE);
}

/** SPEC: the authority is the text after `//` up to the first `/` or `?`, or to the end. */
function authorityRange(s: string): { start: number; end: number } {
  const start = s.indexOf("//") + 2;
  const length = s.slice(start).search(/[/?]/);
  return { start, end: length === -1 ? s.length : start + length };
}

function authorityOf(s: string): string {
  const { start, end } = authorityRange(s);
  return s.slice(start, end);
}

/** SPEC: the host is the authority up to its first `:`, or the whole `[...]` part. */
function textAfterHost(authority: string): string {
  if (authority.startsWith("[")) return authority.slice(authority.indexOf("]") + 1);
  const colon = authority.indexOf(":");
  return colon === -1 ? "" : authority.slice(colon);
}

/** SPEC: nothing, or `:` followed by a decimal 1–65535 without a leading zero. */
function isNoPortOrValidPort(text: string): boolean {
  return text === "" || (/^:[1-9][0-9]{0,4}$/.test(text) && Number(text.slice(1)) <= 65535);
}

/** URLs built from parts, each of which may break a T030 rule. */
const urlFromParts: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(
      ...[
        "https://app.example",
        "https://[::1]",
        "http://localhost",
        "https://xn--nkkel-vua.example",
      ],
      ...["https://nøkkel.example", `https://app${FULL_STOP}example`, "https://%61pp.example"],
    ),
    fc.oneof(
      fc.constantFrom(
        "",
        "",
        ":",
        ":0",
        ":00",
        ":0443",
        ":65535",
        ":65536",
        ":+1",
        `:${WIDE_ZERO}`,
      ),
      fc.nat({ max: 99_999 }).map((p) => `:${String(p)}`),
    ),
    fc.constantFrom("", "", "/", "/cb", "/a:0", "/b%C3%B8", "/bø", `/a${ZERO_WIDTH_SPACE}b`),
    fc.constantFrom("", "", "", "?x=1", "?x=:0", "?x=ø"),
  )
  .map((parts) => parts.join(""));

/** A good prefix followed by pieces in any order. */
const urlFromPieces: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom("https://", "https://app.example", "http://localhost"),
    fc.array(
      fc.constantFrom(
        ...["app", ".example", ".", "-", ":", "0", "443", "65535", "65536", "[::1]"],
        ...["/", "cb", "?", "x=1", "%", "%61", "%2E", "%C3%B8", "ø", FULL_STOP, SOFT_HYPHEN],
      ),
      { maxLength: 6 },
    ),
  )
  .map(([prefix, pieces]) => prefix + pieces.join(""));

/** Any one character above U+007F, with the ones a URL parser rewrites or drops well represented. */
const nonAsciiChar: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    "ø",
    FIRST_NON_ASCII,
    SOFT_HYPHEN,
    CYRILLIC_A,
    ZERO_WIDTH_SPACE,
    KELVIN_SIGN,
    FULL_STOP,
    WIDE_ZERO,
  ),
  fc
    .integer({ min: 0x80, max: 0x10ffff })
    .filter((code) => code < 0xd800 || code > 0xdfff) // not a lone surrogate
    .map((code) => String.fromCodePoint(code)),
);

for (const { path, validUrl } of FIELDS) {
  describe(`property (T030): an accepted ${path} is ASCII, with no % in the authority and a valid port or none`, () => {
    it("ok → every character in U+0021–U+007E, no % in the authority, and nothing or a port 1–65535 after the host", () => {
      const anyString = fc.oneof(
        { weight: 4, arbitrary: urlFromParts },
        { weight: 4, arbitrary: urlFromPieces },
        { weight: 1, arbitrary: validUrl },
        { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 40 }) },
      );
      fc.assert(
        fc.property(anyString, (s) => {
          if (!parseWith(path, s).ok) return;
          const shown = JSON.stringify(s);
          const authority = authorityOf(s);
          expect(/^[!-~]*$/.test(s), `accepted with another character: ${shown}`).toBe(true);
          expect(authority.includes("%"), `accepted with % in the authority: ${shown}`).toBe(false);
          expect(
            isNoPortOrValidPort(textAfterHost(authority)),
            `accepted with a bad port: ${shown}`,
          ).toBe(true);
        }),
      );
    });
  });

  describe(`property (T030): a non-ASCII character anywhere in a valid ${path} makes it invalid`, () => {
    it("for any one character above U+007F at any position", () => {
      fc.assert(
        fc.property(validUrl, nonAsciiChar, fc.nat(), (url, ch, n) => {
          const at = n % (url.length + 1);
          const s = url.slice(0, at) + ch + url.slice(at);
          expectIssueAt(parseWith(path, s), "invalid-schema", path);
        }),
      );
    });
  });

  describe(`property (T030): a % in the authority of a valid ${path} makes it invalid`, () => {
    it("for a % inserted at any position from directly after // to the end of the authority", () => {
      fc.assert(
        fc.property(validUrl, fc.nat(), (url, n) => {
          const { start, end } = authorityRange(url);
          const at = start + (n % (end - start + 1));
          const s = `${url.slice(0, at)}%${url.slice(at)}`;
          expectIssueAt(parseWith(path, s), "invalid-schema", path);
        }),
      );
    });

    // Same rule ("the authority has no %"), with a % that a URL parser decodes instead of refusing.
    it("for any one character of the authority replaced by its percent-encoded form", () => {
      fc.assert(
        fc.property(validUrl, fc.nat(), (url, n) => {
          const { start, end } = authorityRange(url);
          const at = start + (n % (end - start));
          const encoded = `%${url.charCodeAt(at).toString(16).toUpperCase().padStart(2, "0")}`;
          const s = url.slice(0, at) + encoded + url.slice(at + 1);
          expectIssueAt(parseWith(path, s), "invalid-schema", path);
        }),
      );
    });
  });

  describe(`property (T030): the port of ${path} is valid exactly when it is 1–65535 without a leading zero`, () => {
    const base = fc.constantFrom("https://app.example", "http://localhost", "https://[::1]");
    const urlPath = fc.constantFrom("", "/cb");
    const port = fc.oneof(
      fc.constantFrom(0, 1, 65_535, 65_536, 99_999),
      fc.integer({ min: 0, max: 99_999 }),
    );

    it("for any port from 0 to 99999, with or without a path", () => {
      fc.assert(
        fc.property(base, port, urlPath, (b, p, rest) => {
          const s = `${b}:${String(p)}${rest}`;
          const result = parseWith(path, s);
          expect(result.ok, s).toBe(p >= 1 && p <= 65_535);
          if (!result.ok) expectIssueAt(result, "invalid-schema", path);
        }),
      );
    });

    it("never with one or more zeros before the digits", () => {
      fc.assert(
        fc.property(base, port, urlPath, fc.integer({ min: 1, max: 5 }), (b, p, rest, zeros) => {
          const s = `${b}:${"0".repeat(zeros)}${String(p)}${rest}`;
          expectIssueAt(parseWith(path, s), "invalid-schema", path);
        }),
      );
    });
  });
}
