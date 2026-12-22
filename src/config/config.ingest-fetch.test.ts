// T066 config: the ingest fetch options (src/config/SPEC.md § Acceptance criteria › Ingest fetch options,
// FS2–FS8; FS1 is in config.ingest-types.test.ts and config.ingest-matching.test.ts, FS9 in
// config.ingest-fetch-types.test.ts, FS10 in config.ingest-fetch.properties.test.ts).
//
// Every case starts from fixtures/config/valid.json, which has two sync.times,
// ingest.pending_stale_after_days 10, no sync.max_fetches_per_day and no ingest.fetch.
// Every value is synthetic.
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
import type { ConfigResult, IngestFetchConfig, InstanceConfig } from "./index.js";
import { formatConfigIssues, loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** `F` of the criteria. */
const F = {
  overlap_days: 10,
  first_fetch_days: 90,
  raw_retention_days: 30,
} as const satisfies IngestFetchConfig;

const FIELDS = ["overlap_days", "first_fetch_days", "raw_retention_days"] as const;
type Field = (typeof FIELDS)[number];

const MAX_FETCHES = "sync.max_fetches_per_day";
const FETCH = "ingest.fetch";
const fieldPath = (field: Field) => `${FETCH}.${field}`;

const MAX_SAFE = 9007199254740991;
const UNSAFE = 9007199254740992;

type Edit = readonly [path: string, value: Json];

/** Parses the fixture with each [path, value] set in order. */
function parseWith(...edits: Edit[]): ConfigResult<InstanceConfig> {
  const c = validConfig();
  for (const [path, value] of edits) setAt(c, path, value);
  return parseConfig(c, FILE);
}

/** `F` with some fields changed. */
const fetchWith = (changes: { readonly [K in Field]?: Json }): JsonObject => ({ ...F, ...changes });

/** `F` without one field. */
const fetchWithout = (field: Field): JsonObject =>
  Object.fromEntries(Object.entries(F).filter(([key]) => key !== field));

/** Kind and path of every issue, sorted by path. */
const kindsAndPaths = (result: ConfigResult<InstanceConfig>) =>
  issuesOf(result)
    .map(({ kind, path }) => ({ kind, path }))
    .sort((a, b) => a.path.localeCompare(b.path));

/** Rejected with `invalid-schema` at `path`; the rest of the config is valid, so nowhere else. */
function expectRejectedAt(result: ConfigResult<InstanceConfig>, path: string): void {
  for (const issue of kindsAndPaths(result))
    expect(issue).toEqual({ kind: "invalid-schema", path });
}

const label = (value: Json) => JSON.stringify(value);

describe("FS2: config/example.json carries the new fields and loads with them", () => {
  const example = () => readJson("config/example.json") as JsonObject;

  it("has ingest.fetch equal to F and sync.max_fetches_per_day 4, not below its number of sync.times", () => {
    const raw = example();
    expect(raw._synthetic).toBe(true);
    expect((raw.ingest as JsonObject).fetch).toEqual(F);
    expect((raw.sync as JsonObject).max_fetches_per_day).toBe(4);
    expect((getAt(raw, "sync.times") as Json[]).length).toBeLessThanOrEqual(4);
  });

  it("loads with ok: true, and the returned config holds these values unchanged", () => {
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(config.ingest.fetch).toEqual(F);
    expect(config.sync.max_fetches_per_day).toBe(4);
  });
});

describe("FS3: each new part is optional, and an absent part stays absent", () => {
  it("the fixture has neither part, loads, and returns neither key", () => {
    const input = validConfig();
    expect("max_fetches_per_day" in (input.sync as JsonObject)).toBe(false);
    expect("fetch" in (input.ingest as JsonObject)).toBe(false);
    const config = valueOf(parseConfig(input, FILE));
    expect("max_fetches_per_day" in config.sync).toBe(false);
    expect("fetch" in config.ingest).toBe(false);
  });

  it("sync.max_fetches_per_day alone loads; the returned ingest has no fetch key", () => {
    const config = valueOf(parseWith([MAX_FETCHES, 2]));
    expect(config.sync.max_fetches_per_day).toBe(2);
    expect("fetch" in config.ingest).toBe(false);
  });

  it("ingest.fetch alone loads; the returned sync has no max_fetches_per_day key", () => {
    const config = valueOf(parseWith([FETCH, { ...F }]));
    expect(config.ingest.fetch).toEqual(F);
    expect("max_fetches_per_day" in config.sync).toBe(false);
  });

  it("both together load, and both are returned", () => {
    const config = valueOf(parseWith([MAX_FETCHES, 2], [FETCH, { ...F }]));
    expect(config.sync.max_fetches_per_day).toBe(2);
    expect(config.ingest.fetch).toEqual(F);
  });
});

describe("FS4: sync.max_fetches_per_day is a safe integer ≥ 1", () => {
  for (const value of [1, 2, MAX_SAFE]) {
    it(`accepts ${label(value)} and returns it unchanged`, () => {
      expect(valueOf(parseWith([MAX_FETCHES, value])).sync.max_fetches_per_day).toBe(value);
    });
  }

  for (const value of [0, -1, 1.5, "2", null, true, [2], UNSAFE] satisfies Json[]) {
    it(`rejects ${label(value)} at sync.max_fetches_per_day`, () => {
      expectRejectedAt(parseWith([MAX_FETCHES, value]), MAX_FETCHES);
    });
  }
});

describe("FS5: ingest.fetch as a whole", () => {
  it("F loads, and the returned ingest.fetch deep-equals it", () => {
    expect(valueOf(parseWith([FETCH, { ...F }])).ingest.fetch).toEqual(F);
  });

  for (const value of [null, [], "x", 1, true] satisfies Json[]) {
    it(`rejects ${label(value)} at ingest.fetch`, () => {
      expectRejectedAt(parseWith([FETCH, value]), FETCH);
    });
  }

  it("{} gives exactly three issues, one at each field path", () => {
    expect(kindsAndPaths(parseWith([FETCH, {}]))).toEqual([
      { kind: "invalid-schema", path: "ingest.fetch.first_fetch_days" },
      { kind: "invalid-schema", path: "ingest.fetch.overlap_days" },
      { kind: "invalid-schema", path: "ingest.fetch.raw_retention_days" },
    ]);
  });

  for (const field of FIELDS) {
    it(`F without ${field} gives exactly one issue, at ingest.fetch.${field}`, () => {
      expect(kindsAndPaths(parseWith([FETCH, fetchWithout(field)]))).toEqual([
        { kind: "invalid-schema", path: fieldPath(field) },
      ]);
    });
  }

  it("F with an extra key note is rejected at ingest.fetch.note", () => {
    expectRejectedAt(parseWith([FETCH, { ...F, note: "synthetic" }]), "ingest.fetch.note");
  });
});

describe("FS6: bounds of the three day counts", () => {
  const ACCEPTED: Record<Field, number[]> = {
    overlap_days: [0, 1, 3650],
    first_fetch_days: [1, 2, 3650],
    raw_retention_days: [1, 2, 3650],
  };
  const REJECTED_BY_ALL: Json[] = [-1, 3651, 1.5, "10", null, true, UNSAFE];
  const REJECTED: Record<Field, Json[]> = {
    overlap_days: REJECTED_BY_ALL,
    first_fetch_days: [0, ...REJECTED_BY_ALL],
    raw_retention_days: [0, ...REJECTED_BY_ALL],
  };

  for (const field of FIELDS) {
    for (const value of ACCEPTED[field]) {
      it(`${field} accepts ${label(value)}, and ingest.fetch is returned unchanged`, () => {
        const config = valueOf(parseWith([FETCH, fetchWith({ [field]: value })]));
        expect(config.ingest.fetch).toEqual({ ...F, [field]: value });
      });
    }

    for (const value of REJECTED[field]) {
      it(`${field} rejects ${label(value)} at ingest.fetch.${field}`, () => {
        expectRejectedAt(parseWith([FETCH, fetchWith({ [field]: value })]), fieldPath(field));
      });
    }
  }
});

describe("FS7: no cross-field check", () => {
  it("four sync.times with max_fetches_per_day 1 loads", () => {
    const times = ["06:00", "11:00", "16:00", "21:00"];
    const { sync } = valueOf(parseWith(["sync.times", times], [MAX_FETCHES, 1]));
    expect(sync.times).toEqual(times);
    expect(sync.max_fetches_per_day).toBe(1);
  });

  it("max_fetches_per_day 1000 loads", () => {
    expect(valueOf(parseWith([MAX_FETCHES, 1000])).sync.max_fetches_per_day).toBe(1000);
  });

  it("overlap_days 0 with pending_stale_after_days 10 loads", () => {
    const { ingest } = valueOf(parseWith([FETCH, fetchWith({ overlap_days: 0 })]));
    expect(ingest.fetch?.overlap_days).toBe(0);
    expect(ingest.pending_stale_after_days).toBe(10);
  });

  it("overlap_days 3650 with first_fetch_days 1 loads", () => {
    const fetch = fetchWith({ overlap_days: 3650, first_fetch_days: 1 });
    expect(valueOf(parseWith([FETCH, fetch])).ingest.fetch).toEqual(fetch);
  });

  it("raw_retention_days 1 with overlap_days 3650 loads", () => {
    const fetch = fetchWith({ raw_retention_days: 1, overlap_days: 3650 });
    expect(valueOf(parseWith([FETCH, fetch])).ingest.fetch).toEqual(fetch);
  });
});

describe("FS8: all problems are reported together, and no message contains a value", () => {
  const BAD = {
    max_fetches_per_day: 987654.5,
    overlap_days: 987653.5,
    first_fetch_days: 987652.5,
    raw_retention_days: "zz-distinct-days-zz",
  } as const;
  const parseBad = () => {
    const { max_fetches_per_day, ...fetch } = BAD;
    return parseWith([MAX_FETCHES, max_fetches_per_day], [FETCH, fetch]);
  };

  it("gives invalid-schema issues at all four paths and nowhere else", () => {
    const found = kindsAndPaths(parseBad());
    expect(found.every((i) => i.kind === "invalid-schema")).toBe(true);
    expect(new Set(found.map((i) => i.path))).toEqual(
      new Set([MAX_FETCHES, ...FIELDS.map(fieldPath)]),
    );
  });

  it("no issue message and no formatConfigIssues line contains any of the values", () => {
    const issues = issuesOf(parseBad());
    // Each value must have reached its own rule; otherwise this test would show nothing.
    for (const path of [MAX_FETCHES, ...FIELDS.map(fieldPath)])
      expect(issues.map((i) => i.path)).toContain(path);
    const texts = [...issues.map((i) => i.message), ...formatConfigIssues({ issues }).split("\n")];
    for (const value of Object.values(BAD))
      for (const text of texts) expect(text).not.toContain(String(value));
  });
});
