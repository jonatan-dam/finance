// T028 config: raw-string rule for adapters.enable_banking.redirect_url
// (src/config/SPEC.md § Acceptance criteria › Redirect URL (T028), criteria R1–R9; § Validation rules;
// § Synthetic examples). Every case starts from fixtures/config/valid.json with one change. "Rejected"
// means ok: false with an invalid-schema issue at adapters.enable_banking.redirect_url.
// R10 (the T011 E5, T020 U1–U9 and T011 property tests pass unchanged) is covered by those files.
// All hosts are *.example, localhost or loopback addresses; every value is invented.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const REDIRECT_URL = "adapters.enable_banking.redirect_url";

/** parseConfig on the valid fixture after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

/** parseConfig on the valid fixture with redirect_url set to `value`. */
function parseWithRedirectUrl(value: Json): ConfigResult<InstanceConfig> {
  return parseEdited((c) => setAt(c, REDIRECT_URL, value));
}

function expectReturnedUnchanged(url: string): void {
  const config = valueOf(parseWithRedirectUrl(url));
  expect(config.adapters.enable_banking?.redirect_url).toBe(url);
}

function expectRejected(value: Json): void {
  expectIssueAt(parseWithRedirectUrl(value), "invalid-schema", REDIRECT_URL);
}

/** Asserts that the result has exactly one issue: invalid-schema at redirect_url. */
function expectOnlyRedirectUrlIssue(result: ConfigResult<unknown>): void {
  expect(issuesOf(result).map((i) => [i.kind, i.path])).toEqual([["invalid-schema", REDIRECT_URL]]);
}

describe("R1: redirect_url accepts https URLs and http://localhost URLs, returned exactly as written", () => {
  const accepted = [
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
  ];
  for (const url of accepted) {
    it(`accepts ${JSON.stringify(url)} and returns it unchanged`, () => {
      expectReturnedUnchanged(url);
    });
  }
});

describe("R2: a query string is accepted and returned exactly as written", () => {
  const accepted = [
    "https://app.example/cb?x=1",
    "https://app.example/cb?", // empty query (SPEC synthetic example)
    "https://app.example?x=1", // right after the host
    "http://localhost?x=1",
    "http://localhost:8080?x=1",
    "https://app.example/cb?x=1?y=2",
    "https://app.example/cb?u=a%40b", // SPEC synthetic example
    "https://app.example/cb?u=https://b.example/x",
  ];
  for (const url of accepted) {
    it(`accepts ${JSON.stringify(url)} and returns it unchanged`, () => {
      expectReturnedUnchanged(url);
    });
  }
});

describe("R3: whitespace or a control character anywhere is rejected", () => {
  const base = "https://app.example/cb?x=1";
  const rejected: [string, string][] = [
    ["a leading space", ` ${base}`],
    ["a trailing space", `${base} `],
    ["a space inside the path", "https://app.example/c b?x=1"],
    ["a space inside the query", "https://app.example/cb?x= 1"],
    ["a tab inside the path", "https://app.example/c\tb?x=1"],
    ["a tab inside the query", "https://app.example/cb?x=\t1"],
    ["a trailing \\n", `${base}\n`],
    ["a trailing \\r\\n", `${base}\r\n`],
    ["U+0000 inside the path", "https://app.example/c\u0000b?x=1"],
    ["U+007F inside the query", "https://app.example/cb?x=\u007f1"],
    ["U+0085 at the end", `${base}\u0085`],
    ["U+00A0 (no-break space) at the end", `${base}\u00a0`],
    ["U+2028 at the end", `${base}\u2028`],
  ];
  for (const [what, url] of rejected) {
    it(`rejects ${what}: ${JSON.stringify(url)}`, () => {
      expectRejected(url);
    });
  }
});

describe("R4: a #, @ or backslash anywhere is rejected, the query included", () => {
  const rejected = [
    "https://app.example/cb#", // empty fragment
    "https://app.example/cb?x=1#top",
    "https://@app.example/cb", // empty user info
    "https://:pw@app.example/cb",
    "https://app.example/a@b",
    "https://app.example/cb?u=a@b", // SPEC synthetic example
    "https://u?@app.example/cb",
    "http://localhost@app.example/cb",
    "http://localhost:8080@app.example/cb",
    "https://app.example\\cb", // one backslash
    "https://app.example/cb?x=a\\b", // one backslash
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)}`, () => {
      expectRejected(url);
    });
  }
});

describe("R5: a wrong prefix is rejected", () => {
  const rejected = [
    "HTTPS://app.example/cb",
    "Https://app.example/cb",
    "https:app.example/cb", // no "//" (SPEC synthetic example)
    "https:/app.example/cb",
    "https:///app.example/cb",
    "https:\\\\app.example/cb", // two backslashes
    "//app.example/cb",
    "app.example/cb",
    "https://",
    "https://?x=1",
    "wss://app.example/cb",
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)}`, () => {
      expectRejected(url);
    });
  }
});

describe("R6: plain http to any host but localhost, written exactly so, is rejected", () => {
  const rejected = [
    "http://127.0.0.1:8080/cb",
    "http://[::1]:8080/cb",
    "http://localhost.:8080/cb",
    "http://localhost.example/cb",
    "http://localhostx/cb",
    "http://LOCALHOST:8080/cb",
    "http://app.example/cb?u=http://localhost",
  ];
  for (const url of rejected) {
    it(`rejects ${JSON.stringify(url)}`, () => {
      expectRejected(url);
    });
  }
});

describe("R7: a missing value, a non-string, or a value that breaks several rules gives exactly one issue", () => {
  it("a config without redirect_url → exactly one issue, at redirect_url", () => {
    expectOnlyRedirectUrlIssue(parseEdited((c) => deleteAt(c, REDIRECT_URL)));
  });

  const values: Json[] = [
    42,
    null,
    true,
    ["https://app.example/cb"],
    {},
    " HTTP://u@app.example\\cb#", // several rules at once; one backslash
  ];
  for (const value of values) {
    it(`${JSON.stringify(value)} → exactly one issue, at redirect_url`, () => {
      expectOnlyRedirectUrlIssue(parseWithRedirectUrl(value));
    });
  }
});

describe("R8: no issue message or formatConfigIssues line contains a value from a rejected redirect_url", () => {
  const cases: [string, string][] = [
    ["https://zz-distinct-user-zz@app.example/cb", "zz-distinct-user-zz"],
    ["https://app.example/cb?u=zz-distinct-query-zz@", "zz-distinct-query-zz"],
    ["https:zz-distinct-host-zz.example", "zz-distinct-host-zz"],
  ];
  for (const [url, distinct] of cases) {
    it(`${JSON.stringify(url)} is rejected and ${JSON.stringify(distinct)} is not echoed`, () => {
      const result = parseWithRedirectUrl(url);
      expectIssueAt(result, "invalid-schema", REDIRECT_URL);
      // `distinct` is part of `url`, so text without `distinct` does not contain `url` either.
      for (const issue of issuesOf(result)) expect(issue.message).not.toContain(distinct);
      if (result.ok) throw new Error("unreachable");
      expect(formatConfigIssues(result.error)).not.toContain(distinct);
    });
  }
});

describe("R9: the rule does not depend on whether a bank uses the route", () => {
  /** Removes the fixture's only EB bank and its account, and moves the loan that pointed at it. */
  function removeEbBank(c: JsonObject): void {
    (c.banks as Json[]).splice(1, 1);
    (c.accounts as Json[]).splice(1, 1);
    setAt(c, "loans[1].detection.from_account", "acc-001");
  }

  it('no EB bank and redirect_url " https://app.example/cb" → exactly one issue, at redirect_url', () => {
    expectOnlyRedirectUrlIssue(
      parseEdited((c) => {
        removeEbBank(c);
        setAt(c, REDIRECT_URL, " https://app.example/cb");
      }),
    );
  });
});
