// T106 config: the number of days without an import (src/config/SPEC.md § Acceptance criteria › Import age,
// MA2–MA8; MA1 is about the approved tests, MA9 is in config.import-age-types.test.ts and MA10 in
// config.import-age.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, whose `alerts` has no `import_max_age_days` and whose
// `consent_warn_days` is [14, 3], and which has no `ingest.fetch`. Every value is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { ConfigResult, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const AGE = "alerts.import_max_age_days";
const WARN = "alerts.consent_warn_days";

/** Parses the fixture after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

/** Parses the fixture with `alerts.import_max_age_days` set to `value`. */
const parseWithAge = (value: Json) => parseEdited((c) => setAt(c, AGE, value));

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** "Rejected at" of the criteria: exactly one issue, `invalid-schema`, at `path`. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  expect(kindsAndPaths(result)).toEqual([{ kind: "invalid-schema", path }]);
}

/** JSON text of a value; JSON.stringify alone would write -0 as 0. */
const label = (value: Json) => (Object.is(value, -0) ? "-0" : JSON.stringify(value));

describe("MA2: config/example.json carries the field and loads with it", () => {
  it("the example has import_max_age_days 5", () => {
    const raw = readJson("config/example.json") as JsonObject;
    expect(raw._synthetic).toBe(true);
    expect(raw.alerts).toMatchObject({ import_max_age_days: 5 });
  });

  it("the example loads with ok: true, and the returned alerts has import_max_age_days 5", () => {
    const { alerts } = valueOf(loadConfig(repoPath("config/example.json")));
    expect(alerts.import_max_age_days).toBe(5);
  });
});

describe("MA3: an absent field gives 3", () => {
  it("the fixture has no import_max_age_days and loads; the returned alerts has the key with the value 3", () => {
    const input = validConfig();
    expect("import_max_age_days" in (input.alerts as JsonObject)).toBe(false);
    const { alerts } = valueOf(parseConfig(input, FILE));
    expect("import_max_age_days" in alerts).toBe(true);
    expect(alerts.import_max_age_days).toBe(3);
  });

  it("with 3 in the input, the whole returned config deep-equals the one without the field", () => {
    const absent = valueOf(parseConfig(validConfig(), FILE));
    expect(valueOf(parseWithAge(3))).toStrictEqual(absent);
  });
});

describe("MA4: the field accepts the integers from 1 to 3650", () => {
  for (const value of [1, 2, 5, 3649, 3650]) {
    it(`accepts ${label(value)}, returns it unchanged and changes nothing else`, () => {
      const without = valueOf(parseConfig(validConfig(), FILE));
      const config = valueOf(parseWithAge(value));
      expect(config.alerts.import_max_age_days).toBe(value);
      expect(config).toStrictEqual({
        ...without,
        alerts: { ...without.alerts, import_max_age_days: value },
      });
    });
  }
});

describe("MA5: the field rejects everything else", () => {
  for (const value of [
    0,
    -0,
    -1,
    3651,
    0.5,
    1.5,
    3650.5,
    9007199254740992,
    "5",
    "",
    null,
    true,
    false,
    [],
    [5],
    {},
  ] satisfies Json[]) {
    it(`rejects ${label(value)} at ${AGE}`, () => {
      expectRejectedAt(parseWithAge(value), AGE);
    });
  }
});

describe("MA6: keys", () => {
  it("the misspelled key alerts.import_max_age_day is rejected, at that key only", () => {
    expectRejectedAt(
      parseEdited((c) => setAt(c, "alerts.import_max_age_day", 5)),
      "alerts.import_max_age_day",
    );
  });

  it(`with import_max_age_days set, ${WARN} stays required`, () => {
    const result = parseEdited((c) => {
      setAt(c, AGE, 5);
      deleteAt(c, WARN);
    });
    expectRejectedAt(result, WARN);
  });
});

describe("MA7: no cross-field check", () => {
  for (const value of [1, 3, 14, 3650]) {
    it(`${label(value)} loads with consent_warn_days [14, 3]`, () => {
      const { alerts } = valueOf(
        parseEdited((c) => {
          setAt(c, AGE, value);
          setAt(c, WARN, [14, 3]);
        }),
      );
      expect(alerts.import_max_age_days).toBe(value);
      expect(alerts.consent_warn_days).toEqual([14, 3]);
    });
  }

  for (const value of [1, 3650]) {
    it(`${label(value)} loads with ingest.fetch of 10, 90 and 30 days`, () => {
      const fetch = { overlap_days: 10, first_fetch_days: 90, raw_retention_days: 30 };
      const { alerts, ingest } = valueOf(
        parseEdited((c) => {
          setAt(c, AGE, value);
          setAt(c, "ingest.fetch", { ...fetch });
        }),
      );
      expect(alerts.import_max_age_days).toBe(value);
      expect(ingest.fetch).toEqual(fetch);
    });
  }

  it('1 loads with sync.times ["06:00"] and sync.max_fetches_per_day 1', () => {
    const { alerts, sync } = valueOf(
      parseEdited((c) => {
        setAt(c, AGE, 1);
        setAt(c, "sync.times", ["06:00"]);
        setAt(c, "sync.max_fetches_per_day", 1);
      }),
    );
    expect(alerts.import_max_age_days).toBe(1);
    expect(sync.times).toEqual(["06:00"]);
    expect(sync.max_fetches_per_day).toBe(1);
  });
});

describe("MA8: all problems are reported together, and no message contains a value", () => {
  for (const value of [987654.5, "zz-distinct-age-zz"]) {
    const parseBad = () =>
      parseEdited((c) => {
        setAt(c, "version", 2);
        setAt(c, AGE, value);
      });

    it(`version 2 with ${label(value)} gives exactly two issues, at version and at ${AGE}`, () => {
      expect(kindsAndPaths(parseBad())).toEqual([
        { kind: "invalid-schema", path: AGE },
        { kind: "invalid-schema", path: "version" },
      ]);
    });

    it(`no issue message and no formatConfigIssues line contains ${label(value)}`, () => {
      const issues = issuesOf(parseBad());
      // The value must have reached its own rule; otherwise this test would show nothing.
      expect(issues.map(({ path }) => path)).toContain(AGE);
      const texts = [
        ...issues.map(({ message }) => message),
        ...formatConfigIssues({ issues }).split("\n"),
      ];
      for (const text of texts) expect(text).not.toContain(String(value));
    });
  }
});
