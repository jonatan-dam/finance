// T028 config: property-test invariants for adapters.enable_banking.redirect_url
// (src/config/SPEC.md § Invariants › Property-test invariants (T028)). Only the URL strings are
// generated; the rest of each config is the synthetic valid fixture. Hosts are *.example or localhost.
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
const SERVER_URL = "actual.server_url";
const REDIRECT_URL = "adapters.enable_banking.redirect_url";
const LOCAL_HTTP = "http://localhost";

/** Valid values without a query (criterion R1); these are valid as server_url too. */
const VALID_WITHOUT_QUERY = [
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
] as const;

/** Valid values with a query (criterion R2). */
const VALID_WITH_QUERY = [
  "https://app.example/cb?x=1",
  "https://app.example/cb?",
  "https://app.example?x=1",
  "http://localhost?x=1",
  "http://localhost:8080?x=1",
  "https://app.example/cb?x=1?y=2",
  "https://app.example/cb?u=a%40b",
  "https://app.example/cb?u=https://b.example/x",
] as const;

const validUrl = fc.constantFrom(...VALID_WITHOUT_QUERY, ...VALID_WITH_QUERY);

function withRedirectUrl(s: string): ConfigResult<InstanceConfig> {
  return parseConfig(setAt(validConfig(), REDIRECT_URL, s), FILE);
}

function withServerUrl(s: string): ConfigResult<InstanceConfig> {
  return parseConfig(setAt(validConfig(), SERVER_URL, s), FILE);
}

/** SPEC: JavaScript's \s, or a character in U+0000–U+001F or U+007F–U+009F. */
function hasWhitespaceOrControl(s: string): boolean {
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (/\s/u.test(ch) || code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** SPEC: `https://` and a character other than `/`, or `http://localhost` and the end, `:`, `/` or `?`. */
function hasAllowedPrefix(s: string): boolean {
  if (s.startsWith("https://")) return s.length > 8 && s[8] !== "/";
  if (!s.startsWith(LOCAL_HTTP)) return false;
  const next = s[LOCAL_HTTP.length];
  return next === undefined || next === ":" || next === "/" || next === "?";
}

function parsesAsUrl(s: string): boolean {
  try {
    new URL(s);
    return true;
  } catch {
    return false;
  }
}

/** URL-like strings: a prefix (good or bad) followed by pieces that include every forbidden character. */
const urlLike: fc.Arbitrary<string> = fc
  .tuple(
    fc.constantFrom(
      "https://",
      "https://app.example",
      "http://localhost",
      "http://",
      "HTTPS://",
      "http://LOCALHOST",
      "https:",
      "https:/",
      "https:///",
      "//",
      "",
      " https://",
      "ftp://",
    ),
    fc.array(
      fc.constantFrom(
        ...["app", ".example", "localhost", "x=1", ".", "-", ":", "8080", "/", "cb", "%40", "A"],
        ...["?", "?", "#", "@", "\\", " ", "\t", "\n", "\r", "\u0000", "\u007f", "\u0085"],
        ...["\u00a0", "\u2028", "[::1]"],
      ),
      { maxLength: 6 },
    ),
  )
  .map(([prefix, parts]) => prefix + parts.join(""));

/** Any string: URL-like strings, valid URLs and arbitrary text. */
const anyUrlString: fc.Arbitrary<string> = fc.oneof(
  urlLike,
  validUrl,
  fc.string({ unit: "binary", maxLength: 40 }),
  fc.string({ maxLength: 40 }),
);

describe("property (T028): an accepted redirect_url meets every raw-string rule and is returned exactly", () => {
  it("ok → no whitespace or control character, no # @ \\, an allowed prefix, new URL succeeds, returned as s; not ok → exactly one issue, at redirect_url", () => {
    fc.assert(
      fc.property(anyUrlString, (s) => {
        const result = withRedirectUrl(s);
        const shown = JSON.stringify(s);
        if (result.ok) {
          expect(hasWhitespaceOrControl(s), `accepted with whitespace or control: ${shown}`).toBe(
            false,
          );
          expect(/[#@\\]/.test(s), `accepted with # @ or \\: ${shown}`).toBe(false);
          expect(hasAllowedPrefix(s), `accepted with a wrong prefix: ${shown}`).toBe(true);
          expect(parsesAsUrl(s), `accepted but new URL fails: ${shown}`).toBe(true);
          expect(result.value.adapters.enable_banking?.redirect_url).toBe(s);
        } else {
          expect(
            result.error.issues.map((i) => [i.kind, i.path]),
            `rejected ${shown}`,
          ).toEqual([["invalid-schema", REDIRECT_URL]]);
        }
      }),
    );
  });
});

describe("property (T028): inserting a forbidden character anywhere in a valid redirect_url makes it invalid", () => {
  const forbidden = ["#", "@", "\\", " ", "\t", "\n", "\u0000", "\u00a0"];
  it("for # @ \\, a space, a tab, \\n, U+0000 or U+00A0 at any position", () => {
    fc.assert(
      fc.property(validUrl, fc.constantFrom(...forbidden), fc.nat(), (url, ch, n) => {
        const at = n % (url.length + 1);
        const s = url.slice(0, at) + ch + url.slice(at);
        expectIssueAt(withRedirectUrl(s), "invalid-schema", REDIRECT_URL);
      }),
    );
  });
});

describe("property (T028): upper-casing a letter of the scheme, or of localhost in http://localhost, makes it invalid", () => {
  it("for any one such letter of any valid redirect_url", () => {
    fc.assert(
      fc.property(validUrl, fc.nat(), (url, n) => {
        const letters = Array.from({ length: url.indexOf(":") }, (_, i) => i);
        if (url.startsWith(LOCAL_HTTP)) {
          for (let i = "http://".length; i < LOCAL_HTTP.length; i++) letters.push(i);
        }
        const at = letters[n % letters.length] ?? 0;
        const s = url.slice(0, at) + url.charAt(at).toUpperCase() + url.slice(at + 1);
        expectIssueAt(withRedirectUrl(s), "invalid-schema", REDIRECT_URL);
      }),
    );
  });
});

describe("property (T028): redirect_url and actual.server_url differ only in the query", () => {
  it("a string valid as server_url is valid as redirect_url; one without ? that is valid as redirect_url is valid as server_url", () => {
    fc.assert(
      fc.property(anyUrlString, (s) => {
        const asServer = withServerUrl(s).ok;
        const asRedirect = withRedirectUrl(s).ok;
        const shown = JSON.stringify(s);
        if (asServer) expect(asRedirect, `only server_url accepts ${shown}`).toBe(true);
        if (asRedirect && !s.includes("?")) {
          expect(asServer, `only redirect_url accepts ${shown}`).toBe(true);
        }
      }),
    );
  });
});
