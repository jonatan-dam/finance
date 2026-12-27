// T020 config: property-test invariants for actual.server_url and key names in issue paths
// (src/config/SPEC.md § Invariants › Property-test invariants (T020)). Generated strings and keys only;
// the rest of each config is the synthetic valid fixture. Hosts are *.example or localhost.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SERVER_URL = "actual.server_url";
const PLACEHOLDER = "<unprintable key>";
const PLAIN_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
const ACTUAL_FIELDS = new Set([
  "server_url",
  "budget_ref",
  "api_key_ref",
  "max_deletes_per_account",
  "work_dir",
  "encryption_password_ref",
  "step_timeout_ms",
  "__proto__",
]);

/** Valid server_url values from criterion U1. */
const VALID_URLS = [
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
] as const;

function withServerUrl(s: string): ConfigResult<InstanceConfig> {
  return parseConfig(setAt(validConfig(), SERVER_URL, s), FILE);
}

function withActualKey(key: string): ConfigResult<InstanceConfig> {
  const c = validConfig();
  (c.actual as JsonObject)[key] = "synthetic-value";
  return parseConfig(c, FILE);
}

/** SPEC: JavaScript's \s, or a character in U+0000–U+001F or U+007F–U+009F. */
function hasWhitespaceOrControl(s: string): boolean {
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (/\s/u.test(ch) || code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

function hasAllowedPrefix(s: string): boolean {
  if (s.startsWith("https://")) return s.length > 8 && s[8] !== "/";
  if (s.startsWith("http://localhost")) {
    const next = s[16];
    return next === undefined || next === ":" || next === "/";
  }
  return false;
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
      "http://localhost",
      "http://",
      "HTTPS://",
      "Http://localhost",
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
        "actual",
        ".example",
        "localhost",
        "x",
        ".",
        "-",
        ":",
        "5006",
        "/",
        "budget",
        "%20",
        "?",
        "#",
        "@",
        "\\",
        " ",
        "\t",
        "\n",
        "\r",
        "\u0000",
        "\u007f",
        "\u0085",
        "\u00a0",
        "\u2028",
        "[::1]",
        "A",
      ),
      { maxLength: 8 },
    ),
  )
  .map(([prefix, parts]) => prefix + parts.join(""));

/** Any string set as server_url: URL-like strings, valid URLs and arbitrary text. */
const anyServerUrl: fc.Arbitrary<string> = fc.oneof(
  urlLike,
  fc.constantFrom(...VALID_URLS),
  fc.string({ unit: "binary", maxLength: 40 }),
  fc.string({ maxLength: 40 }),
);

describe("property (T020): an accepted server_url meets every raw-string rule and is returned exactly", () => {
  it("ok → no whitespace or control character, no ? # @ \\, an allowed prefix, new URL succeeds, returned as s; not ok → exactly one issue, at actual.server_url", () => {
    fc.assert(
      fc.property(anyServerUrl, (s) => {
        const result = withServerUrl(s);
        if (result.ok) {
          expect(
            hasWhitespaceOrControl(s),
            `accepted with whitespace or control: ${JSON.stringify(s)}`,
          ).toBe(false);
          expect(/[?#@\\]/.test(s), `accepted with ? # @ or \\: ${JSON.stringify(s)}`).toBe(false);
          expect(hasAllowedPrefix(s), `accepted with a wrong prefix: ${JSON.stringify(s)}`).toBe(
            true,
          );
          expect(parsesAsUrl(s), `accepted but new URL fails: ${JSON.stringify(s)}`).toBe(true);
          expect(result.value.actual.server_url).toBe(s);
        } else {
          const issues = result.error.issues;
          expect(
            issues.map((i) => [i.kind, i.path]),
            `rejected ${JSON.stringify(s)}`,
          ).toEqual([["invalid-schema", SERVER_URL]]);
        }
      }),
    );
  });
});

describe("property (T020): inserting a forbidden character anywhere in a valid server_url makes it invalid", () => {
  const forbidden = ["?", "#", "@", "\\", " ", "\t", "\n", "\u0000", "\u00a0"];
  it("for ? # @ \\, a space, a tab, \\n, U+0000 or U+00A0 at any position", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VALID_URLS),
        fc.constantFrom(...forbidden),
        fc.nat(),
        (url, ch, n) => {
          const at = n % (url.length + 1);
          const s = url.slice(0, at) + ch + url.slice(at);
          expectIssueAt(withServerUrl(s), "invalid-schema", SERVER_URL);
        },
      ),
    );
  });
});

describe("property (T020): upper-casing a letter of the scheme, or of localhost in http://localhost, makes it invalid", () => {
  it("for any one such letter of any valid server_url", () => {
    fc.assert(
      fc.property(fc.constantFrom(...VALID_URLS), fc.nat(), (url, n) => {
        const schemeLength = url.indexOf(":");
        const letters: number[] = [];
        for (let i = 0; i < schemeLength; i++) letters.push(i);
        if (url.startsWith("http://localhost")) for (let i = 7; i < 16; i++) letters.push(i);
        const at = letters[n % letters.length] ?? 0;
        const s = url.slice(0, at) + url.charAt(at).toUpperCase() + url.slice(at + 1);
        expectIssueAt(withServerUrl(s), "invalid-schema", SERVER_URL);
      }),
    );
  });
});

describe("property (T020): an unknown key in actual is shown as it is only when plain", () => {
  // Messages for an unprintable key do not depend on the key (SPEC), so the messages produced for a
  // fixed unprintable key are the fixed messages a generated key may happen to be a substring of.
  const fixedTexts = (() => {
    const result = withActualKey("zz fixed reference key zz");
    return [PLACEHOLDER, "actual", ...issuesOf(result).map((i) => i.message)];
  })();

  const anyKey: fc.Arbitrary<string> = fc
    .oneof(
      fc.stringMatching(PLAIN_KEY),
      fc.string({ maxLength: 70 }),
      fc.string({ unit: "binary", maxLength: 70 }),
      fc.string({
        unit: fc.constantFrom("a", "Z", "0", "_", ".", "-"),
        minLength: 60,
        maxLength: 70,
      }),
      fc.constantFrom("bad key", "nøkkel", "a:b", "a/b", 'a"b', "", PLACEHOLDER, "x\ny: forged: z"),
    )
    .filter((k) => !ACTUAL_FIELDS.has(k));

  it("issue at actual.<k> when k matches ^[A-Za-z0-9_.-]{1,64}$, else at actual.<unprintable key> with k in no path or message", () => {
    fc.assert(
      fc.property(anyKey, (k) => {
        const result = withActualKey(k);
        if (PLAIN_KEY.test(k)) {
          expectIssueAt(result, "invalid-schema", `actual.${k}`);
          return;
        }
        expectIssueAt(result, "invalid-schema", `actual.${PLACEHOLDER}`);
        if (k.length < 4 || fixedTexts.some((t) => t.includes(k))) return;
        for (const issue of issuesOf(result)) {
          expect(issue.path, `path echoes the key ${JSON.stringify(k)}`).not.toContain(k);
          expect(issue.message, `message echoes the key ${JSON.stringify(k)}`).not.toContain(k);
        }
      }),
    );
  });
});

describe("property (T020): formatConfigIssues has exactly one line per issue, whatever the key names", () => {
  const objectPaths = ["", "actual", "banks[0]", "adapters.enable_banking", "profiles.profile-c"];
  const extraKey = fc
    .tuple(
      fc.constantFrom(...objectPaths),
      fc.oneof(
        fc.string({ maxLength: 30 }),
        fc.string({ unit: "binary", maxLength: 30 }),
        fc.constantFrom("x\nf.json: forged: line", "a\r\nb", "c\rd", "e\u2028f", "g\u0085h"),
      ),
    )
    .filter(([, key]) => key !== "__proto__");

  it("for one to three unknown keys anywhere in a valid config", () => {
    fc.assert(
      fc.property(fc.array(extraKey, { minLength: 1, maxLength: 3 }), (extras) => {
        const c = validConfig();
        for (const [objectPath, key] of extras) {
          const target = (objectPath === "" ? c : getAt(c, objectPath)) as JsonObject;
          // A generated key may collide with a real field; replacing that field's value still
          // leaves the config with at least one issue in most cases, and the line count must hold.
          target[key] = "synthetic-value";
        }
        const result = parseConfig(c, FILE);
        if (result.ok) return;
        const text = formatConfigIssues(result.error);
        expect(text.replace(/\n$/, "").split("\n")).toHaveLength(result.error.issues.length);
      }),
    );
  });
});
