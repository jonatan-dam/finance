// T091 config: the transfer matching options (src/config/SPEC.md § Acceptance criteria › Transfer matching
// options, RC2–RC7; RC1 is about the approved tests, which stay as they are, RC8 is in
// config.transfer-matching-types.test.ts and RC9 in config.transfer-matching.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, which has no `reconcile` key. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig, ReconcileConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** `T` of the criteria. */
const T = { transfer_match_days: 3 } as const satisfies ReconcileConfig;

const SECTION = "reconcile";
const DAYS = "reconcile.transfer_match_days";

type Edit = readonly [path: string, value: Json];

/** Parses the fixture with each [path, value] set in order. */
function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) setAt(c, path, value);
  return parseConfig(c, FILE);
}

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path }]);
}

const label = (value: Json) => JSON.stringify(value);

describe("RC2: config/example.json carries the section and loads with it", () => {
  it("the example has reconcile equal to T", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(raw.reconcile).toStrictEqual(T);
  });

  it("the example loads with ok: true, and the returned reconcile deep-equals T", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.reconcile).toStrictEqual(T);
  });
});

describe("RC3: the section is optional, and an absent section stays absent", () => {
  it("without the section the fixture loads, and the returned config has no reconcile key", () => {
    const input = validConfig();
    expect("reconcile" in input).toBe(false);
    const config = valueOf(parseConfig(input, FILE));
    expect("reconcile" in config).toBe(false);
  });

  it("with T added it loads, reconcile deep-equals T, and every other key is the same as without it", () => {
    const before = valueOf(parseConfig(validConfig(), FILE));
    const after = valueOf(parseWith([SECTION, { ...T }]));
    expect(after.reconcile).toStrictEqual(T);
    expect(after).toStrictEqual({ ...before, reconcile: T });
  });
});

describe("RC4: transfer_match_days is an integer from 0 to 31", () => {
  for (const value of [0, 1, 3, 30, 31]) {
    it(`accepts ${label(value)} and returns it unchanged`, () => {
      const config = valueOf(parseWith([SECTION, { transfer_match_days: value }]));
      expect(config.reconcile).toStrictEqual({ transfer_match_days: value });
    });
  }

  for (const value of [
    -1,
    32,
    1.5,
    30.5,
    9007199254740992,
    "3",
    "",
    null,
    true,
    [3],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${DAYS}`, () => {
      expectRejectedAt(parseWith([SECTION, { transfer_match_days: value }]), DAYS);
    });
  }
});

describe("RC5: reconcile is an object with exactly its one key", () => {
  for (const value of [null, [], "x", 3, true] satisfies Json[]) {
    it(`rejects ${label(value)} at ${SECTION}`, () => {
      expectRejectedAt(parseWith([SECTION, value]), SECTION);
    });
  }

  it(`{} is rejected at ${DAYS}: no default is filled in`, () => {
    expectRejectedAt(parseWith([SECTION, {}]), DAYS);
  });

  it("T with an extra key note is rejected at reconcile.note", () => {
    expectRejectedAt(parseWith([SECTION, { ...T, note: "synthetic" }]), "reconcile.note");
  });

  it("a misspelled key gives exactly two issues, at the unknown key and at the missing one", () => {
    expect(kindsAndPaths(parseWith([SECTION, { transfer_match_day: 3 }]))).toEqual([
      { kind: "invalid-schema", path: "reconcile.transfer_match_day" },
      { kind: "invalid-schema", path: DAYS },
    ]);
  });
});

describe("RC6: no cross-field check", () => {
  it("T loads with one account left, after accounts[1] and loans[1] are removed", () => {
    const input = validConfig();
    const config = valueOf(
      parseWith(
        ["accounts", [getAt(input, "accounts[0]")]],
        ["loans", [getAt(input, "loans[0]")]],
        [SECTION, { ...T }],
      ),
    );
    expect(config.accounts.map(({ id }) => id)).toEqual(["acc-001"]);
    expect(config.loans.map(({ id }) => id)).toEqual(["loan-x"]);
    expect(config.reconcile).toStrictEqual(T);
  });

  for (const [days, window] of [
    [31, 0],
    [0, 100],
  ] as const) {
    it(`transfer_match_days ${String(days)} loads with ingest.pending_match_window_days ${String(window)}`, () => {
      const config = valueOf(
        parseWith(
          [SECTION, { transfer_match_days: days }],
          ["ingest.pending_match_window_days", window],
        ),
      );
      expect(config.reconcile).toStrictEqual({ transfer_match_days: days });
      expect(config.ingest.pending_match_window_days).toBe(window);
    });
  }

  it("T loads together with a balance_check on profile-b", () => {
    const check = { includes_pending: false, sign: "owed_negative" };
    const config = valueOf(
      parseWith([SECTION, { ...T }], ["profiles.profile-b.balance_check", check]),
    );
    expect(config.reconcile).toStrictEqual(T);
    expect(config.profiles["profile-b"]?.balance_check).toEqual(check);
  });
});

describe("RC7: all problems are reported together, and no message contains a value", () => {
  for (const value of [987654.5, "zz-distinct-days-zz"]) {
    const parseBad = () => parseWith(["version", 2], [SECTION, { transfer_match_days: value }]);

    it(`version 2 with ${label(value)} gives exactly two issues, at version and at ${DAYS}`, () => {
      expect(kindsAndPaths(parseBad())).toEqual([
        { kind: "invalid-schema", path: DAYS },
        { kind: "invalid-schema", path: "version" },
      ]);
    });

    it(`no issue message and no formatConfigIssues line contains ${label(value)}`, () => {
      const issues = issuesOf(parseBad());
      // The value must have reached its own rule; otherwise this test would show nothing.
      expect(issues.map(({ path }) => path)).toContain(DAYS);
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) expect(text).not.toContain(String(value));
    });
  }
});
