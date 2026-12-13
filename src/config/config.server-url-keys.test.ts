// T020 config: actual.server_url, actual.api_key_ref and key names in issue paths
// (src/config/SPEC.md § Acceptance criteria › Server URL and keys (T020), criteria U1–U9, A1–A2, K1–K4;
// § Validation rules; § Synthetic examples). Every case starts from fixtures/config/valid.json with one
// change. "Rejected" means ok: false with an invalid-schema issue at actual.server_url.
// All hosts are *.example or localhost; every key and value is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, getAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
import type { ConfigIssue, ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SERVER_URL = "actual.server_url";
const PLACEHOLDER = "<unprintable key>";

/** parseConfig on the valid fixture after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

/** parseConfig on the valid fixture with `path` set to `value`. */
function parseWith(path: string, value: Json): ConfigResult<InstanceConfig> {
  return parseEdited((c) => setAt(c, path, value));
}

/** parseConfig on the valid fixture with one extra key `key` added to the object at `objectPath`. */
function parseWithExtraKey(objectPath: string, key: string): ConfigResult<InstanceConfig> {
  return parseEdited((c) => {
    const target = (objectPath === "" ? c : getAt(c, objectPath)) as JsonObject;
    target[key] = "synthetic-value";
  });
}

/** The lines of formatConfigIssues for a rejected result (one trailing newline allowed). */
function formattedLines(result: ConfigResult<unknown>): string[] {
  if (result.ok) throw new Error("expected the config to be rejected, but it was accepted");
  return formatConfigIssues(result.error).replace(/\n$/, "").split("\n");
}

/** Asserts that no issue message and no formatConfigIssues line contains `text`. */
function expectNotEchoed(result: ConfigResult<unknown>, text: string): void {
  for (const issue of issuesOf(result)) {
    expect(
      issue.message,
      `message at "${issue.path}" echoes ${JSON.stringify(text)}`,
    ).not.toContain(text);
  }
  for (const line of formattedLines(result)) {
    expect(line, `formatConfigIssues line echoes ${JSON.stringify(text)}`).not.toContain(text);
  }
}

function summary(issues: readonly ConfigIssue[]): string {
  return JSON.stringify(issues.map((i) => [i.kind, i.path]));
}

describe("U1: actual.server_url accepts https URLs and http://localhost URLs, returned exactly as written", () => {
  const accepted = [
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
    // SPEC synthetic example (T020): returned unchanged, trailing "/" kept.
    "https://actual.example:5006/budget/",
  ];
  for (const url of accepted) {
    it(`accepts ${JSON.stringify(url)} and returns it unchanged`, () => {
      const config = valueOf(parseWith(SERVER_URL, url));
      expect(config.actual.server_url).toBe(url);
    });
  }
});

describe("U2: a query, fragment or user info, even an empty one, is rejected", () => {
  const rejected = [
    "https://actual.example/?", // empty query
    "https://actual.example?x=1",
    "https://actual.example/#", // empty fragment (SPEC synthetic example)
    "https://actual.example/#top",
    "https://u@actual.example",
    "https://u:pw@actual.example",
    "https://:pw@actual.example",
    "https://@actual.example", // empty user info (SPEC synthetic example)
    "https://actual.example/a@b", // "@" in the path
    "http://localhost:5006/?x=1",
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)} at actual.server_url`, () => {
      expectIssueAt(parseWith(SERVER_URL, url), "invalid-schema", SERVER_URL);
    });
  }
});

describe("U3: whitespace or a control character anywhere is rejected", () => {
  const base = "https://actual.example/budget";
  const rejected: [string, string][] = [
    ["a leading space (SPEC synthetic example)", ` ${base}`],
    ["a trailing space", `${base} `],
    ["a space inside the path", "https://actual.example/bud get"],
    ["a tab inside the path", "https://actual.example/bud\tget"],
    ["a trailing \\n", `${base}\n`],
    ["a trailing \\r\\n", `${base}\r\n`],
    ["U+0000 inside the path", "https://actual.example/bud\u0000get"],
    ["U+007F inside the path", "https://actual.example/bud\u007fget"],
    ["U+00A0 (no-break space) at the end", `${base}\u00a0`],
    ["U+2028 at the end", `${base}\u2028`],
  ];
  for (const [what, url] of rejected) {
    it(`rejects ${what}: ${JSON.stringify(url)}`, () => {
      expectIssueAt(parseWith(SERVER_URL, url), "invalid-schema", SERVER_URL);
    });
  }
});

describe("U4: a wrong prefix is rejected", () => {
  const rejected = [
    "HTTPS://actual.example",
    "Https://actual.example",
    "https:actual.example", // no "//" (SPEC synthetic example)
    "https:/actual.example",
    "https:///actual.example",
    "https://actual.example\\budget", // one backslash
    "https:\\\\actual.example", // two backslashes
    "//actual.example",
    "actual.example",
    "/relative/path",
    "",
    "ftp://actual.example",
    "wss://actual.example",
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)} at actual.server_url`, () => {
      expectIssueAt(parseWith(SERVER_URL, url), "invalid-schema", SERVER_URL);
    });
  }
});

describe("U5: plain http to any host but localhost, written exactly so, is rejected", () => {
  const rejected = [
    "http://actual.example",
    "http://actual.example:5006",
    "http://127.0.0.1:5006", // SPEC synthetic example
    "http://[::1]:5006",
    "http://localhost.:5006",
    "http://localhost.example",
    "http://localhostx:5006",
    "http://LOCALHOST:5006", // SPEC synthetic example
    "http://Localhost",
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)} at actual.server_url`, () => {
      expectIssueAt(parseWith(SERVER_URL, url), "invalid-schema", SERVER_URL);
    });
  }
});

describe("U6: a missing actual.server_url, or a value that is not a string, is rejected", () => {
  it("rejects a config without actual.server_url", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, SERVER_URL)),
      "invalid-schema",
      SERVER_URL,
    );
  });

  const nonStrings: Json[] = [42, null, true, ["https://actual.example"], {}];
  for (const value of nonStrings) {
    it(`rejects ${JSON.stringify(value)} at actual.server_url`, () => {
      expectIssueAt(parseWith(SERVER_URL, value), "invalid-schema", SERVER_URL);
    });
  }
});

describe("U7: a value that breaks several rules at once gives exactly one issue in total", () => {
  it('" HTTP://u@actual.example/?#" → exactly one invalid-schema issue, at actual.server_url', () => {
    const issues = issuesOf(parseWith(SERVER_URL, " HTTP://u@actual.example/?#"));
    expect(issues.length, `issues: ${summary(issues)}`).toBe(1);
    expect(issues[0]?.kind).toBe("invalid-schema");
    expect(issues[0]?.path).toBe(SERVER_URL);
  });
});

describe("U8: no issue message or formatConfigIssues line contains a value from a rejected server_url", () => {
  const cases: [string, string][] = [
    ["https://zz-distinct-user-zz@actual.example", "zz-distinct-user-zz"],
    ["https://actual.example/?zz-distinct-query-zz", "zz-distinct-query-zz"],
    ["http://zz-distinct-host-zz.example", "zz-distinct-host-zz"],
  ];
  for (const [url, distinct] of cases) {
    it(`${JSON.stringify(url)} is rejected and neither it nor ${JSON.stringify(distinct)} is echoed`, () => {
      const result = parseWith(SERVER_URL, url);
      expectIssueAt(result, "invalid-schema", SERVER_URL);
      expectNotEchoed(result, url);
      expectNotEchoed(result, distinct);
    });
  }
});

describe("U9: adapters.enable_banking.redirect_url keeps its T011 rule", () => {
  it('"https://app.example/cb?x=1" (a query) is still accepted and returned unchanged', () => {
    const url = "https://app.example/cb?x=1";
    const config = valueOf(parseWith("adapters.enable_banking.redirect_url", url));
    expect(config.adapters.enable_banking?.redirect_url).toBe(url);
  });
});

describe("A1: actual.api_key_ref and actual.budget_ref are required SecretRefs", () => {
  it("a missing actual.api_key_ref → invalid-schema at actual.api_key_ref", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "actual.api_key_ref")),
      "invalid-schema",
      "actual.api_key_ref",
    );
  });

  it("a missing actual.budget_ref → invalid-schema at actual.budget_ref", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "actual.budget_ref")),
      "invalid-schema",
      "actual.budget_ref",
    );
  });

  const rejected: Json[] = [
    "abc123token",
    "secret:",
    "secret:Upper",
    "secret:under_score",
    "",
    42,
    null,
  ];
  for (const value of rejected) {
    it(`rejects api_key_ref ${JSON.stringify(value)} at actual.api_key_ref`, () => {
      expectIssueAt(parseWith("actual.api_key_ref", value), "invalid-schema", "actual.api_key_ref");
    });
  }

  it('accepts "secret:actual-api-key" and returns it unchanged', () => {
    const config = valueOf(parseWith("actual.api_key_ref", "secret:actual-api-key"));
    expect(config.actual.api_key_ref).toBe("secret:actual-api-key");
  });
});

describe("A2: no rule between api_key_ref and budget_ref; a bad api_key_ref is not echoed", () => {
  it('both set to "secret:actual-shared" load with ok: true (SPEC synthetic example)', () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "actual.api_key_ref", "secret:actual-shared");
        setAt(c, "actual.budget_ref", "secret:actual-shared");
      }),
    );
    expect(config.actual.api_key_ref).toBe("secret:actual-shared");
    expect(config.actual.budget_ref).toBe("secret:actual-shared");
  });

  it('api_key_ref "zz-distinct-apikey-zz" is rejected and appears in no message or formatted line', () => {
    const result = parseWith("actual.api_key_ref", "zz-distinct-apikey-zz");
    expectIssueAt(result, "invalid-schema", "actual.api_key_ref");
    expectNotEchoed(result, "zz-distinct-apikey-zz");
  });
});

describe("K1: an unknown plain key inside actual is shown as it is", () => {
  it('the key "zz_extra-key.1" → invalid-schema at actual.zz_extra-key.1 (SPEC synthetic example)', () => {
    expectIssueAt(
      parseWithExtraKey("actual", "zz_extra-key.1"),
      "invalid-schema",
      "actual.zz_extra-key.1",
    );
  });

  it("a key of exactly 64 a characters → invalid-schema at actual.<those 64 characters>", () => {
    const key = "a".repeat(64);
    expectIssueAt(parseWithExtraKey("actual", key), "invalid-schema", `actual.${key}`);
  });
});

describe("K2: an unknown key that is not plain is shown as <unprintable key>, and its text appears nowhere", () => {
  const keys: [string, string][] = [
    ["65 a characters", "a".repeat(65)],
    ["a space (SPEC synthetic example)", "bad key"],
    ["a newline and a forged line (SPEC synthetic example)", "x\nf.json: forged: line"],
    ["the empty key", ""],
    ["a non-ASCII letter", "nøkkel"],
    ["a colon", "a:b"],
    ["a slash", "a/b"],
    ["a double quote", 'a"b'],
    ["the placeholder text itself", PLACEHOLDER],
  ];
  for (const [what, key] of keys) {
    it(`${what} (${JSON.stringify(key)}) → invalid-schema at actual.<unprintable key>`, () => {
      const result = parseWithExtraKey("actual", key);
      expectIssueAt(result, "invalid-schema", `actual.${PLACEHOLDER}`);
      // The empty key is a substring of every string, and the placeholder key's text is the
      // placeholder, so the "text appears nowhere" check applies to the other keys only.
      if (key === "" || key === PLACEHOLDER) return;
      for (const issue of issuesOf(result)) {
        expect(issue.path, `path echoes the key ${JSON.stringify(key)}`).not.toContain(key);
        expect(issue.message, `message at "${issue.path}" echoes the key`).not.toContain(key);
      }
    });
  }

  it("two such keys in one object give at least one issue at actual.<unprintable key>", () => {
    const result = parseEdited((c) => {
      const actual = c.actual as JsonObject;
      actual["bad key"] = "synthetic-value";
      actual["nøkkel"] = "synthetic-value";
    });
    expectIssueAt(result, "invalid-schema", `actual.${PLACEHOLDER}`);
  });
});

describe("K3: the placeholder is used at every level", () => {
  const levels: [string, string][] = [
    ["", PLACEHOLDER],
    ["banks[0]", `banks[0].${PLACEHOLDER}`],
    ["adapters.enable_banking", `adapters.enable_banking.${PLACEHOLDER}`],
  ];
  for (const [objectPath, expected] of levels) {
    it(`the unknown key "bad key" ${objectPath === "" ? "at the top level" : `inside ${objectPath}`} → invalid-schema at ${expected}`, () => {
      const result = parseWithExtraKey(objectPath, "bad key");
      expectIssueAt(result, "invalid-schema", expected);
      for (const issue of issuesOf(result)) expect(issue.path).not.toContain("bad key");
    });
  }

  it('a profiles entry under the key "Bad Key" gives an issue at profiles.<unprintable key>, and no path contains the key', () => {
    const result = parseEdited((c) => {
      const profiles = c.profiles as JsonObject;
      profiles["Bad Key"] = structuredClone(profiles["profile-c"] as JsonObject);
    });
    const issues = issuesOf(result);
    expect(
      issues.some((i) => i.path === `profiles.${PLACEHOLDER}`),
      `expected an issue at "profiles.${PLACEHOLDER}", got: ${summary(issues)}`,
    ).toBe(true);
    for (const issue of issues) expect(issue.path).not.toContain("Bad Key");
  });
});

describe("K4: a key cannot forge a line in formatConfigIssues", () => {
  it('only problem: the unknown key "x\\nf.json: forged: line" in actual → one line per issue, no "forged"', () => {
    const result = parseWithExtraKey("actual", "x\nf.json: forged: line");
    const issues = issuesOf(result);
    if (result.ok) throw new Error("unreachable");
    const text = formatConfigIssues(result.error);
    expect(formattedLines(result)).toHaveLength(issues.length);
    expect(text).not.toContain("forged");
  });
});
