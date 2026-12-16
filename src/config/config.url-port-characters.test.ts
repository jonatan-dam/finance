// T030 config: shared port and character rules for actual.server_url and
// adapters.enable_banking.redirect_url (src/config/SPEC.md § Acceptance criteria › URL port and
// characters (T030), criteria N1–N11; § Validation rules; § Synthetic examples). Every case starts from
// fixtures/config/valid.json with one field changed. "Rejected" means ok: false with exactly one issue,
// invalid-schema, at the changed field. "Accepted" means ok: true with the value returned as written.
// The second half of N11 (the approved T002, T011, T020 and T028 tests pass unchanged) is covered by
// those files. All hosts are *.example, localhost or [::1]; every value is invented.
// Characters that are invisible or look like ASCII are written by code point, as char(0x...).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, readJson, setAt } from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

interface UrlField {
  readonly path: string;
  readonly read: (config: InstanceConfig) => string | undefined;
}

const SERVER_URL: UrlField = {
  path: "actual.server_url",
  read: (c) => c.actual.server_url,
};
const REDIRECT_URL: UrlField = {
  path: "adapters.enable_banking.redirect_url",
  read: (c) => c.adapters.enable_banking?.redirect_url,
};
const BOTH_FIELDS = [SERVER_URL, REDIRECT_URL] as const;
/** For values with a `?`, which actual.server_url rejects anyway. */
const REDIRECT_ONLY = [REDIRECT_URL] as const;

/** The one character with this code point (U+XXXX in the SPEC). */
function char(codePoint: number): string {
  return String.fromCodePoint(codePoint);
}

/** parseConfig on the valid fixture with `field` set to `url`. */
function parseWith(field: UrlField, url: string): ConfigResult<InstanceConfig> {
  return parseConfig(setAt(validConfig(), field.path, url), FILE);
}

/** `url` for a test title: quoted, with every non-ASCII character written as <U+XXXX>. */
function shown(url: string): string {
  const text = Array.from(url, (ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code <= 0x7f ? ch : `<U+${code.toString(16).toUpperCase().padStart(4, "0")}>`;
  });
  return `"${text.join("")}"`;
}

/** Asserts that the result has exactly one issue in total: invalid-schema at `field`. */
function expectOnlyIssueAt(result: ConfigResult<unknown>, field: UrlField): void {
  expect(issuesOf(result).map((i) => [i.kind, i.path])).toEqual([["invalid-schema", field.path]]);
}

function itAccepts(fields: readonly UrlField[], urls: readonly string[]): void {
  for (const field of fields) {
    for (const url of urls) {
      it(`${field.path} accepts ${shown(url)} and returns it unchanged`, () => {
        expect(field.read(valueOf(parseWith(field, url)))).toBe(url);
      });
    }
  }
}

function itRejects(fields: readonly UrlField[], urls: readonly string[]): void {
  for (const field of fields) {
    for (const url of urls) {
      it(`${field.path} rejects ${shown(url)} with exactly one issue`, () => {
        expectOnlyIssueAt(parseWith(field, url), field);
      });
    }
  }
}

// Rejected strings per criterion; N9 checks the message of every one of them.

const N2_BOTH = [
  "https://app.example:0",
  "https://app.example:00",
  "https://app.example:0/cb",
  "http://localhost:0",
  "http://localhost:0/cb",
  "https://[::1]:0",
];
const N2_REDIRECT_ONLY = ["https://app.example:0?x=1"];

const N3_BOTH = [
  "https://app.example:", // empty port
  "https://app.example:/cb",
  "http://localhost:",
  "http://localhost:/",
  "https://app.example:0443", // leading zero
  "https://app.example:08443/cb",
  "http://localhost:08080",
  "https://app.example:65536", // one above the highest port
  "https://app.example:99999",
  "https://app.example:+1",
  "https://app.example:-1",
  "https://app.example:8a",
  "https://app.example:0x50",
];
const N3_REDIRECT_ONLY = [
  "https://app.example:?x=1",
  "http://localhost:?x=1",
  "https://app.example:0443?x=1",
];

const N5_BOTH = [
  "https://nøkkel.example",
  `https://app${char(0x3002)}example`, // ideographic full stop
  `https://app${char(0x00ad)}.example`, // soft hyphen
  `https://${char(0x0430)}pp.example`, // Cyrillic letter that looks like "a"
  `https://${char(0x212a)}.example`, // Kelvin sign
  `https://app.example:${char(0xff18)}${char(0xff10)}`, // full-width digits 8 and 0
];

const N6_BOTH = [
  "https://app.example/bø",
  `https://app.example/a${char(0x200b)}b`, // zero-width space
  `https://app.example/${char(0x1f600)}`, // one character outside the Basic Multilingual Plane
];
const N6_REDIRECT_ONLY = ["https://app.example/cb?x=ø"];

const N7_BOTH = [
  "https://%61pp.example", // %61 is "a"
  "https://%61pp.example:8443",
  "https://n%C3%B8kkel.example", // %C3%B8 is "ø"
  "https://app%2Eexample/cb", // %2E is "."
  "https://app.example%2Fcb", // %2F is "/"
  "http://localhost%2E",
];
const N7_REDIRECT_ONLY = ["https://%61pp.example?x=1"];

/** Breaks several rules at once: `%` and non-ASCII in the host, port zero, non-ASCII in the path. */
const N8_SEVERAL_RULES = "https://n%C3%B8kkel.ø.example:0/ø";

describe("N1: a port of 1–65535 and no port are accepted, returned exactly as written", () => {
  itAccepts(BOTH_FIELDS, [
    "https://app.example:1",
    "https://app.example:80",
    "https://app.example:443", // the default port of https, written out
    "https://app.example:8443/cb",
    "https://app.example:65535",
    "http://localhost:1",
    "http://localhost:65535/cb",
    "https://[::1]",
    "https://[::1]:8443/cb",
  ]);
});

describe("N2: port zero is rejected", () => {
  itRejects(BOTH_FIELDS, N2_BOTH);
  itRejects(REDIRECT_ONLY, N2_REDIRECT_ONLY);
});

describe("N3: an empty port, a leading zero and anything else but a decimal 1–65535 is rejected", () => {
  itRejects(BOTH_FIELDS, N3_BOTH);
  itRejects(REDIRECT_ONLY, N3_REDIRECT_ONLY);
});

describe("N4: a colon outside the authority is not a port and is accepted", () => {
  itAccepts(BOTH_FIELDS, [
    "https://app.example/a:0",
    "https://app.example/cb:",
    "http://localhost/a:0",
  ]);
  itAccepts(REDIRECT_ONLY, [
    "https://app.example/cb?x=:0",
    "https://app.example?x=a:0",
    "https://app.example/cb?u=https://b.example:0",
  ]);
});

describe("N5: a non-ASCII character in the host or port is rejected", () => {
  itRejects(BOTH_FIELDS, N5_BOTH);
});

describe("N5: the ASCII (xn--) form of a host name is accepted", () => {
  itAccepts(BOTH_FIELDS, [
    "https://xn--nkkel-vua.example",
    "https://xn--nkkel-vua.example:8443/cb",
  ]);
});

describe("N6: a non-ASCII character in the path or query is rejected", () => {
  itRejects(BOTH_FIELDS, N6_BOTH);
  itRejects(REDIRECT_ONLY, N6_REDIRECT_ONLY);
});

describe("N6: a percent-encoded character in the path or query is accepted", () => {
  itAccepts(BOTH_FIELDS, ["https://app.example/b%C3%B8"]);
  itAccepts(REDIRECT_ONLY, ["https://app.example/cb?x=%C3%B8", "https://app.example?x=%C3%B8"]);
});

describe("N7: a % in the authority is rejected", () => {
  itRejects(BOTH_FIELDS, N7_BOTH);
  itRejects(REDIRECT_ONLY, N7_REDIRECT_ONLY);
});

describe("N7: a % in the path is accepted", () => {
  itAccepts(BOTH_FIELDS, ["https://app.example/a%20b"]);
});

describe("N8: a value that breaks several of these rules at once gives exactly one issue in total", () => {
  itRejects(BOTH_FIELDS, [N8_SEVERAL_RULES]);
});

describe("N9: one fixed message per field, naming ASCII and port, with no value from the URL", () => {
  const rejectedInBoth = [
    ...N2_BOTH,
    ...N3_BOTH,
    ...N5_BOTH,
    ...N6_BOTH,
    ...N7_BOTH,
    N8_SEVERAL_RULES,
  ];
  const rejectedInRedirectOnly = [
    ...N2_REDIRECT_ONLY,
    ...N3_REDIRECT_ONLY,
    ...N6_REDIRECT_ONLY,
    ...N7_REDIRECT_ONLY,
  ];
  const rejectedByField: [UrlField, string[]][] = [
    [SERVER_URL, rejectedInBoth],
    [REDIRECT_URL, [...rejectedInBoth, ...rejectedInRedirectOnly]],
  ];
  for (const [field, urls] of rejectedByField) {
    it(`${field.path}: every rejected string in N2–N8 gives the same message, with the words ASCII and port`, () => {
      const messages = new Set(
        urls.flatMap((url) => issuesOf(parseWith(field, url)).map((i) => i.message)),
      );
      expect([...messages]).toHaveLength(1);
      const [message] = messages;
      expect(message).toMatch(/\bASCII\b/);
      expect(message).toMatch(/\bport\b/);
    });
  }

  const distinctive: [string, string][] = [
    ["https://zz-distinct-host-zz.example:0", "zz-distinct-host-zz"],
    ["https://zz-distinct-host-zz.ø.example", "zz-distinct-host-zz"],
    ["https://%61.zz-distinct-host-zz.example", "zz-distinct-host-zz"],
    ["https://app.example/zz-distinct-path-zz/ø", "zz-distinct-path-zz"],
  ];
  for (const field of BOTH_FIELDS) {
    for (const [url, distinct] of distinctive) {
      it(`${field.path}: ${shown(url)} is rejected and "${distinct}" is not echoed`, () => {
        const result = parseWith(field, url);
        expectOnlyIssueAt(result, field);
        // `distinct` is part of `url`, so text without `distinct` does not contain `url` either.
        for (const issue of issuesOf(result)) expect(issue.message).not.toContain(distinct);
        if (result.ok) throw new Error("unreachable");
        expect(formatConfigIssues(result.error)).not.toContain(distinct);
      });
    }
  }
});

describe("N10: the rule does not depend on whether a bank uses the route", () => {
  /** Removes the fixture's only EB bank and its account, and moves the loan that pointed at it. */
  function withoutEbBank(): JsonObject {
    const c = validConfig();
    (c.banks as Json[]).splice(1, 1);
    (c.accounts as Json[]).splice(1, 1);
    return setAt(c, "loans[1].detection.from_account", "acc-001");
  }

  it("the config without an EB bank loads before redirect_url is changed", () => {
    valueOf(parseConfig(withoutEbBank(), FILE));
  });

  it('no EB bank and redirect_url "https://app.example:0/cb" → exactly one issue, at redirect_url', () => {
    const c = setAt(withoutEbBank(), REDIRECT_URL.path, "https://app.example:0/cb");
    expectOnlyIssueAt(parseConfig(c, FILE), REDIRECT_URL);
  });
});

describe("N11: the committed example and the valid fixture still load", () => {
  for (const file of ["config/example.json", "fixtures/config/valid.json"]) {
    it(`${file} → ok: true`, () => {
      valueOf(parseConfig(readJson(file), FILE));
    });
  }
});

describe("SPEC synthetic examples (T030)", () => {
  itRejects(
    [SERVER_URL],
    [
      "https://actual.example:0", // port zero
      "https://actual.example:", // empty port
      "https://%61ctual.example", // "%" in the host
    ],
  );
  itAccepts([SERVER_URL], ["https://actual.example:443"]);
  // The other T030 rows of the table are the same strings as in N2, N5 and N6.
});
