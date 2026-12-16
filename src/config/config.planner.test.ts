// T014 config: the planner options `planner` and `planner_web` (src/config/SPEC.md § Validation rules
// and § Acceptance criteria › Planner options (T014), criteria PL1–PL13; PL14 is in
// config.planner-types.test.ts, the property invariants in config.planner.properties.test.ts).
//
// The shared fixture fixtures/config/valid.json carries the SPEC's planner example:
// `planner: {savings: {kind: "percent", percent: "10"}, past_spending_months: 6}` and a `planner_web`
// with all five fields (`allowed_hosts: ["planner.example"]`). "Page config" means a config with
// `planner_web` present. IPv4 values use the documentation range 192.0.2.0/24 only.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectIssueAt as expectIssueAtPath,
  issuesOf,
  validConfig,
  valueOf,
} from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { Rate } from "../core/index.js";
import { parsePercent, rateEquals } from "../core/index.js";
import type {
  ConfigIssue,
  ConfigResult,
  InstanceConfig,
  PlannerConfig,
  PlannerWebConfig,
} from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const SAVINGS = "planner.savings";
const WEB = "planner_web";
const HOSTS = "planner_web.allowed_hosts";

const WEB_FIELDS = [
  "port",
  "allowed_hosts",
  "session_idle_minutes",
  "cookie_secure",
  "baseline_path_ref",
] as const;

/** The SPEC's synthetic baseline reference (§ Synthetic examples, Planner example). */
const BASELINE_REF = "secret:planner-baseline-path";

/** Defaults the SPEC states for the optional fields (§ Validation rules, Planner options). */
const DEFAULT_PAST_SPENDING_MONTHS = 6;
const DEFAULT_WEB = {
  port: 8790,
  allowed_hosts: [],
  session_idle_minutes: 30,
  cookie_secure: false,
};

/** core `parsePercent` of a string the test knows to be valid. */
function percent(s: string): Rate {
  const r = parsePercent(s);
  if (!r.ok) throw new Error(`test bug: parsePercent("${s}") failed`);
  return r.value;
}

const plannerOf = (config: InstanceConfig): PlannerConfig => {
  if (config.planner === undefined) throw new Error("test: no planner in the returned config");
  return config.planner;
};

const plannerWebOf = (config: InstanceConfig): PlannerWebConfig => {
  if (config.planner_web === undefined)
    throw new Error("test: no planner_web in the returned config");
  return config.planner_web;
};

/** The returned savings percent; fails when the returned savings is not of kind "percent". */
const savingsPercentOf = (config: InstanceConfig): Rate => {
  const savings = plannerOf(config).savings;
  if (savings.kind !== "percent") throw new Error(`test: savings kind is ${savings.kind}`);
  return savings.percent;
};

/**
 * The unedited fixture carries every T014 field and must load. Each rejection test checks this first,
 * so that a rejection cannot come from refusing the new sections wholesale (e.g. as unknown keys).
 */
function expectFixtureLoads(): void {
  valueOf(parseConfig(validConfig(), FILE));
}

/** Asserts that the fixture loads, and that `result` has an issue of `kind` at exactly `path`. */
function expectIssueAt(
  result: ConfigResult<InstanceConfig>,
  kind: ConfigIssue["kind"],
  path: string,
): void {
  expectFixtureLoads();
  expectIssueAtPath(result, kind, path);
}

/** Parses the synthetic valid config after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

const parseWith = (path: string, value: Json) => parseEdited((c) => setAt(c, path, value));

/** The fixture with `planner.savings` replaced by `savings`. */
const parseSavings = (savings: Json) => parseWith(SAVINGS, savings);

/** The fixture with `planner_web.allowed_hosts` replaced by `hosts`. */
const parseHosts = (hosts: Json) => parseWith(HOSTS, hosts);

describe("PL1: config/example.json and fixtures/config/valid.json load with the T014 fields unchanged", () => {
  const sources: [string, () => JsonObject, () => ConfigResult<InstanceConfig>][] = [
    [
      "config/example.json",
      () => readJson("config/example.json") as JsonObject,
      () => loadConfig(repoPath("config/example.json")),
    ],
    [
      "fixtures/config/valid.json",
      () => readJson("fixtures/config/valid.json") as JsonObject,
      () => loadConfig(repoPath("fixtures/config/valid.json")),
    ],
  ];

  for (const [name, file, load] of sources) {
    it(`${name} carries planner with savings and past_spending_months, and planner_web with all five fields; it loads with ok: true and holds them unchanged`, () => {
      const f = file();
      const planner = f.planner as JsonObject | undefined;
      expect(planner, `${name} has no planner`).toBeDefined();
      expect(Object.keys(planner ?? {}).sort()).toEqual(["past_spending_months", "savings"]);
      const web = f.planner_web as JsonObject | undefined;
      expect(web, `${name} has no planner_web`).toBeDefined();
      // T032 adds the optional access_link_file to config/example.json (LF3, config.access-link-file.test.ts).
      const t014Keys = Object.keys(web ?? {}).filter((key) => key !== "access_link_file");
      expect(t014Keys.sort()).toEqual([...WEB_FIELDS].sort());

      const config = valueOf(load());
      const given = (planner ?? {}).savings as JsonObject;
      const returned = plannerOf(config);
      expect(returned.past_spending_months).toBe((planner ?? {}).past_spending_months);
      expect(returned.savings.kind).toBe(given.kind);
      if (returned.savings.kind === "amount") {
        expect(returned.savings).toEqual(given);
      } else {
        expect(Object.keys(returned.savings).sort()).toEqual(["kind", "percent"]);
        expect(typeof given.percent).toBe("string");
        expect(rateEquals(returned.savings.percent, percent(given.percent as string))).toBe(true);
      }
      expect(plannerWebOf(config)).toEqual(web);
    });
  }

  it("SPEC Planner example: the example planner (percent 10) and planner_web load with ok: true", () => {
    const web = {
      port: 8790,
      allowed_hosts: ["planner.example"],
      session_idle_minutes: 30,
      cookie_secure: false,
      baseline_path_ref: BASELINE_REF,
    };
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "planner", {
          savings: { kind: "percent", percent: "10" },
          past_spending_months: 6,
        });
        setAt(c, WEB, web);
      }),
    );
    expect(plannerOf(config).past_spending_months).toBe(6);
    expect(rateEquals(savingsPercentOf(config), percent("10"))).toBe(true);
    expect(plannerWebOf(config)).toEqual(web);
  });

  it('SPEC Planner example, amount form: savings {"kind": "amount", "monthly_ore": 400000} loads', () => {
    const config = valueOf(parseSavings({ kind: "amount", monthly_ore: 400000 }));
    expect(plannerOf(config).savings).toEqual({ kind: "amount", monthly_ore: 400000 });
  });
});

describe("PL2: planner and planner_web are optional; planner is required in a page config", () => {
  it("SPEC example: no planner and no planner_web → ok: true, and the returned config has neither key", () => {
    expectFixtureLoads(); // the same config with both sections loads too
    const config = valueOf(
      parseEdited((c) => {
        deleteAt(c, "planner");
        deleteAt(c, WEB);
      }),
    );
    expect(Object.keys(config)).not.toContain("planner");
    expect(Object.keys(config)).not.toContain("planner_web");
  });

  it("planner without planner_web → ok: true; the returned config has planner and no planner_web key", () => {
    const config = valueOf(parseEdited((c) => deleteAt(c, WEB)));
    expect(plannerOf(config).past_spending_months).toBe(6);
    expect(Object.keys(config)).not.toContain("planner_web");
  });

  it("SPEC example: planner_web present, no planner → invalid-schema at planner", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "planner")),
      "invalid-schema",
      "planner",
    );
  });
});

describe("PL3: planner.savings has kind amount (with monthly_ore) or percent (with percent)", () => {
  it('SPEC example: savings {"kind": "amount", "monthly_ore": 400000} loads and is returned unchanged', () => {
    const config = valueOf(parseSavings({ kind: "amount", monthly_ore: 400000 }));
    expect(plannerOf(config).savings).toEqual({ kind: "amount", monthly_ore: 400000 });
  });

  it('savings {"kind": "percent", "percent": "10"} loads; the returned percent equals parsePercent("10")', () => {
    const config = valueOf(parseSavings({ kind: "percent", percent: "10" }));
    expect(Object.keys(plannerOf(config).savings).sort()).toEqual(["kind", "percent"]);
    expect(rateEquals(savingsPercentOf(config), percent("10"))).toBe(true);
  });

  it('SPEC example: savings {"kind": "amount"} (no monthly_ore) → invalid-schema at planner.savings.monthly_ore', () => {
    expectIssueAt(parseSavings({ kind: "amount" }), "invalid-schema", `${SAVINGS}.monthly_ore`);
  });

  it('SPEC example: savings {"kind": "percent", "percent": "10", "monthly_ore": 0} → invalid-schema at planner.savings.monthly_ore', () => {
    expectIssueAt(
      parseSavings({ kind: "percent", percent: "10", monthly_ore: 0 }),
      "invalid-schema",
      `${SAVINGS}.monthly_ore`,
    );
  });

  it('savings {"kind": "percent"} (no percent) → invalid-schema at planner.savings.percent', () => {
    expectIssueAt(parseSavings({ kind: "percent" }), "invalid-schema", `${SAVINGS}.percent`);
  });

  it('savings {"kind": "amount", "monthly_ore": 400000, "percent": "10"} → invalid-schema at planner.savings.percent', () => {
    expectIssueAt(
      parseSavings({ kind: "amount", monthly_ore: 400000, percent: "10" }),
      "invalid-schema",
      `${SAVINGS}.percent`,
    );
  });

  const missingKind: [string, JsonObject][] = [
    ["with a percent", { percent: "10" }],
    ["with a monthly_ore", { monthly_ore: 400000 }],
  ];
  for (const [what, savings] of missingKind) {
    it(`savings without kind (${what}) → invalid-schema at planner.savings.kind`, () => {
      expectIssueAt(parseSavings(savings), "invalid-schema", `${SAVINGS}.kind`);
    });
  }

  const badKinds: [string, Json][] = [
    ['"fixed"', "fixed"],
    ["null", null],
    ["1", 1],
  ];
  for (const [what, kind] of badKinds) {
    it(`savings.kind ${what} → invalid-schema at planner.savings.kind`, () => {
      expectIssueAt(parseSavings({ kind, percent: "10" }), "invalid-schema", `${SAVINGS}.kind`);
    });
  }

  it("planner without savings → invalid-schema at planner.savings", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, SAVINGS)),
      "invalid-schema",
      SAVINGS,
    );
  });

  const notObjects: [string, Json][] = [
    ['a string ("10")', "10"],
    ["a number (10)", 10],
    ["null", null],
    ["a list", [{ kind: "percent", percent: "10" }]],
  ];
  for (const [what, value] of notObjects) {
    it(`savings that is not an object (${what}) → invalid-schema at planner.savings`, () => {
      expectIssueAt(parseSavings(value), "invalid-schema", SAVINGS);
    });
  }
});

describe("PL4: planner.savings.monthly_ore is Money ≥ 0 with no upper bound", () => {
  for (const amount of [0, 1_000_000_000]) {
    it(`accepts ${String(amount)} and returns it unchanged`, () => {
      const config = valueOf(parseSavings({ kind: "amount", monthly_ore: amount }));
      expect(plannerOf(config).savings).toEqual({ kind: "amount", monthly_ore: amount });
    });
  }

  const rejected: [string, Json][] = [
    ["-1", -1],
    ["a fraction (2.5)", 2.5],
    ['a string ("5")', "5"],
    ["null", null],
    ["an unsafe integer (2**53)", 2 ** 53],
  ];
  for (const [what, value] of rejected) {
    it(`rejects ${what} at planner.savings.monthly_ore`, () => {
      expectIssueAt(
        parseSavings({ kind: "amount", monthly_ore: value }),
        "invalid-schema",
        `${SAVINGS}.monthly_ore`,
      );
    });
  }
});

describe("PL5: planner.savings.percent is a decimal percent string between 0 and 100 inclusive", () => {
  for (const s of ["0", "10", "12.5", "100"]) {
    it(`accepts ${JSON.stringify(s)}; the returned percent equals parsePercent(${JSON.stringify(s)})`, () => {
      const config = valueOf(parseSavings({ kind: "percent", percent: s }));
      expect(rateEquals(savingsPercentOf(config), percent(s))).toBe(true);
    });
  }

  const rejected: [string, Json][] = [
    ['"100.01" (above 100, SPEC example)', "100.01"],
    ['"150"', "150"],
    ['"-1" (negative)', "-1"],
    ["an empty string", ""],
    ['"abc"', "abc"],
    ["a JSON number (10)", 10],
    ["null", null],
  ];
  for (const [what, value] of rejected) {
    it(`rejects ${what} at planner.savings.percent`, () => {
      expectIssueAt(
        parseSavings({ kind: "percent", percent: value }),
        "invalid-schema",
        `${SAVINGS}.percent`,
      );
    });
  }
});

describe("PL6: planner.past_spending_months is a safe integer ≥ 1, default 6", () => {
  it("SPEC example: without past_spending_months the returned value is 6", () => {
    const config = valueOf(parseEdited((c) => deleteAt(c, "planner.past_spending_months")));
    expect(plannerOf(config).past_spending_months).toBe(DEFAULT_PAST_SPENDING_MONTHS);
  });

  for (const months of [1, 100_000]) {
    it(`accepts ${String(months)} and returns it unchanged`, () => {
      const config = valueOf(parseWith("planner.past_spending_months", months));
      expect(plannerOf(config).past_spending_months).toBe(months);
    });
  }

  const rejected: [string, Json][] = [
    ["0", 0],
    ["-1", -1],
    ["a fraction (2.5)", 2.5],
    ['a string ("6")', "6"],
    ["null", null],
    ["an unsafe integer (2**53)", 2 ** 53],
  ];
  for (const [what, value] of rejected) {
    it(`rejects ${what} at planner.past_spending_months`, () => {
      expectIssueAt(
        parseWith("planner.past_spending_months", value),
        "invalid-schema",
        "planner.past_spending_months",
      );
    });
  }
});

describe("PL7: planner_web.baseline_path_ref is a required SecretRef; the other fields have defaults", () => {
  it("SPEC example: planner_web with only baseline_path_ref loads with port 8790, allowed_hosts [], session_idle_minutes 30 and cookie_secure false", () => {
    const config = valueOf(parseWith(WEB, { baseline_path_ref: BASELINE_REF }));
    expect(plannerWebOf(config)).toEqual({ ...DEFAULT_WEB, baseline_path_ref: BASELINE_REF });
  });

  it("planner_web without baseline_path_ref → invalid-schema at planner_web.baseline_path_ref", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, `${WEB}.baseline_path_ref`)),
      "invalid-schema",
      `${WEB}.baseline_path_ref`,
    );
  });

  const rejected: [string, Json][] = [
    ["an inline token", "abc123token"],
    ["secret: with an empty name", "secret:"],
    ["secret: with an upper-case name", "secret:Upper"],
    ["a number", 42],
    ["null", null],
  ];
  for (const [what, value] of rejected) {
    it(`rejects ${what} (${JSON.stringify(value)}) at planner_web.baseline_path_ref`, () => {
      expectIssueAt(
        parseWith(`${WEB}.baseline_path_ref`, value),
        "invalid-schema",
        `${WEB}.baseline_path_ref`,
      );
    });
  }
});

describe("PL8: port 1024–65535, session_idle_minutes 1–1440, cookie_secure a boolean", () => {
  const cases: {
    field: "port" | "session_idle_minutes" | "cookie_secure";
    accepted: Json[];
    rejected: [string, Json][];
  }[] = [
    {
      field: "port",
      accepted: [1024, 8790, 65535],
      rejected: [
        ["1023", 1023],
        ["0 (only startServer in tests accepts it)", 0],
        ["65536", 65536],
        ["-1", -1],
        ["a fraction (8790.5)", 8790.5],
        ['a string ("8790")', "8790"],
        ["null", null],
        ["80 (SPEC example)", 80],
      ],
    },
    {
      field: "session_idle_minutes",
      accepted: [1, 1440],
      rejected: [
        ["0", 0],
        ["1441 (SPEC example)", 1441],
        ["a fraction (2.5)", 2.5],
        ['a string ("30")', "30"],
        ["null", null],
      ],
    },
    {
      field: "cookie_secure",
      accepted: [true, false],
      rejected: [
        ['a string ("true")', "true"],
        ["1", 1],
        ["null", null],
      ],
    },
  ];

  for (const { field, accepted, rejected } of cases) {
    for (const value of accepted) {
      it(`${field} accepts ${JSON.stringify(value)} and returns it unchanged`, () => {
        const config = valueOf(parseWith(`${WEB}.${field}`, value));
        expect(plannerWebOf(config)[field]).toBe(value);
      });
    }
    for (const [what, value] of rejected) {
      it(`${field} rejects ${what} at planner_web.${field}`, () => {
        expectIssueAt(parseWith(`${WEB}.${field}`, value), "invalid-schema", `${WEB}.${field}`);
      });
    }
  }
});

describe("PL9: allowed_hosts is a list of unique lower-case host or host:port entries (DNS name or IPv4)", () => {
  const accepted: string[][] = [
    [],
    ["planner.example"],
    ["planner.example:8443"],
    ["localhost"],
    ["192.0.2.10"],
    ["192.0.2.10:8790"],
    ["a-b.example", "c.example"],
    ["planner.example", "planner.example:8790"],
  ];
  for (const hosts of accepted) {
    it(`accepts ${JSON.stringify(hosts)} and returns it unchanged`, () => {
      const config = valueOf(parseHosts(hosts));
      expect(plannerWebOf(config).allowed_hosts).toEqual(hosts);
    });
  }

  // Boundaries stated in § Validation rules: a label of 63 characters, a name of 253 characters and
  // the ports 1 and 65535 are inside the grammar.
  const label63 = `${"a".repeat(63)}.example`;
  const name253 = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(61)].join(".");
  const name254 = ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(62)].join(".");
  const boundaryAccepted: [string, string][] = [
    ["a label of 63 characters", label63],
    ["a name of 253 characters", name253],
    ["port 1", "planner.example:1"],
    ["port 65535", "planner.example:65535"],
    ["the lowest documentation address", "192.0.2.0"],
    ["the highest documentation address", "192.0.2.255"],
  ];
  for (const [what, host] of boundaryAccepted) {
    it(`accepts ${what} and returns it unchanged`, () => {
      expect(name253).toHaveLength(253); // test self-check
      const config = valueOf(parseHosts(["planner.example", host]));
      expect(plannerWebOf(config).allowed_hosts).toEqual(["planner.example", host]);
    });
  }

  const rejected: [string, Json][] = [
    ["an empty string", ""],
    ["upper case", "Planner.example"],
    ["a scheme", "https://planner.example"],
    ["a trailing slash", "planner.example/"],
    ["a path", "planner.example/path"],
    ["a query", "planner.example?x=1"],
    ["a fragment", "planner.example#x"],
    ["user info", "user@planner.example"],
    ["leading whitespace", " planner.example"],
    ["an empty port", "planner.example:"],
    ["port 0", "planner.example:0"],
    ["port 65536", "planner.example:65536"],
    ["a port with a leading zero", "planner.example:080"],
    ["an IPv6 literal", "[::1]"],
    ["an IPv6 literal with a port", "[fd00::1]:8790"],
    ["a label starting with -", "-bad.example"],
    ["a label ending with -", "bad-.example"],
    ["an empty label", "a..example"],
    ["a trailing dot", "planner.example."],
    ["a label of 64 characters", `${"a".repeat(64)}.example`],
    ["a name of 254 characters", name254],
    ["an IPv4 part above 255", "192.0.2.256"],
    ["an IPv4 part with a leading zero", "192.0.2.010"],
    ["three all-digit parts", "192.0.2"],
    ["a number", 42],
    ["null", null],
  ];
  for (const [what, entry] of rejected) {
    it(`rejects ${what} (${JSON.stringify(entry)}) at index 1 after a valid entry → planner_web.allowed_hosts[1]`, () => {
      expect(name254).toHaveLength(254); // test self-check
      expectIssueAt(parseHosts(["planner.example", entry]), "invalid-schema", `${HOSTS}[1]`);
    });
  }

  it('SPEC example: ["planner.example", "Planner.example"] → invalid-schema at planner_web.allowed_hosts[1]', () => {
    expectIssueAt(
      parseHosts(["planner.example", "Planner.example"]),
      "invalid-schema",
      `${HOSTS}[1]`,
    );
  });

  it('SPEC example: a repeat ["planner.example", "planner.example"] → invalid-schema at planner_web.allowed_hosts[1]', () => {
    expectIssueAt(
      parseHosts(["planner.example", "planner.example"]),
      "invalid-schema",
      `${HOSTS}[1]`,
    );
  });

  it('SPEC example: ["https://planner.example"] → invalid-schema at planner_web.allowed_hosts[0]', () => {
    expectIssueAt(parseHosts(["https://planner.example"]), "invalid-schema", `${HOSTS}[0]`);
  });

  it('allowed_hosts: "planner.example" (not a list) → invalid-schema at planner_web.allowed_hosts', () => {
    expectIssueAt(parseHosts("planner.example"), "invalid-schema", HOSTS);
  });
});

describe("PL10: an unknown key inside planner, planner.savings or planner_web is rejected at its path", () => {
  const unknownKeys: [string, string][] = [
    ["planner", "extra"],
    ["planner", "past_spending_month"],
    ["planner", "_comment"],
    [SAVINGS, "extra"],
    [SAVINGS, "amount"],
    [SAVINGS, "_comment"],
    [WEB, "extra"],
    [WEB, "host"],
    [WEB, "_comment"],
  ];
  for (const [parent, key] of unknownKeys) {
    it(`unknown key ${parent}.${key} → invalid-schema at ${parent}.${key}`, () => {
      expectIssueAt(parseWith(`${parent}.${key}`, 1), "invalid-schema", `${parent}.${key}`);
    });
  }
});

describe("PL11: the new problems are reported together", () => {
  const breakThree = (c: JsonObject) => {
    setAt(c, "planner.past_spending_months", 0);
    setAt(c, `${WEB}.port`, 80);
    setAt(c, HOSTS, ["Bad.Example"]);
  };
  const paths = ["planner.past_spending_months", `${WEB}.port`, `${HOSTS}[0]`];

  it('past_spending_months: 0, port: 80 and allowed_hosts: ["Bad.Example"] → at least three issues, each at its path', () => {
    const result = parseEdited(breakThree);
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(3);
    for (const path of paths) expectIssueAt(result, "invalid-schema", path);
  });

  it("the same three plus an older-field problem (version: 2) → all four reported", () => {
    const result = parseEdited((c) => {
      breakThree(c);
      setAt(c, "version", 2);
    });
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(4);
    for (const path of [...paths, "version"]) expectIssueAt(result, "invalid-schema", path);
  });
});

describe("PL12: no issue message contains a value from the new fields", () => {
  it("distinctive invalid values in every new field never appear in a message", () => {
    expectFixtureLoads();
    const c = validConfig();
    const invalid: [string, Json][] = [
      [`${WEB}.baseline_path_ref`, "zz-distinct-token-zz"],
      [HOSTS, ["ZZ-DISTINCT-HOST-ZZ"]],
      [`${SAVINGS}.percent`, "987.5"],
      [`${SAVINGS}.monthly_ore`, 5550123], // forbidden next to kind "percent"
      ["planner.past_spending_months", 987654.5],
      [`${WEB}.port`, 7351129],
      [`${WEB}.session_idle_minutes`, 8264391.5],
      [`${WEB}.cookie_secure`, "Cookie-Wq7pA"],
      [`${WEB}.Key-Wq7pB`, "Unknown-Wq7pC"], // an unknown key inside planner_web
    ];
    for (const [path, value] of invalid) setAt(c, path, value);

    const issues = issuesOf(parseConfig(c, FILE));
    expect(issues.length).toBeGreaterThanOrEqual(invalid.length);
    const values = [
      "zz-distinct-token-zz",
      "ZZ-DISTINCT-HOST-ZZ",
      "987.5",
      "5550123",
      "987654.5",
      "987654",
      "7351129",
      "8264391",
      "Cookie-Wq7pA",
      "Unknown-Wq7pC",
      "Wq7p",
    ];
    for (const issue of issues) {
      for (const value of values) {
        expect(
          issue.message.toLowerCase(),
          `message at "${issue.path}" echoes an input value`,
        ).not.toContain(value.toLowerCase());
      }
    }
  });

  const single: [string, string, Json, string][] = [
    ["baseline_path_ref", `${WEB}.baseline_path_ref`, "zz-distinct-token-zz", "zz-distinct"],
    ["allowed_hosts entry", HOSTS, ["ZZ-DISTINCT-HOST-ZZ"], "zz-distinct"],
    ["savings.percent", `${SAVINGS}.percent`, "987.5", "987"],
    ["past_spending_months", "planner.past_spending_months", 987654.5, "987654"],
  ];
  for (const [what, path, value, needle] of single) {
    it(`${what}: ${JSON.stringify(value)} is rejected without its value in any message`, () => {
      const result = parseWith(path, value);
      expectIssueAt(result, "invalid-schema", Array.isArray(value) ? `${path}[0]` : path);
      for (const issue of issuesOf(result))
        expect(issue.message.toLowerCase()).not.toContain(needle);
    });
  }
});

describe("PL13: the returned planner, planner.savings, planner_web and planner_web.allowed_hosts are frozen", () => {
  const expectFrozen = (value: unknown, label: string, assign: (v: never) => void) => {
    expect(value, label).toBeDefined();
    expect(Object.isFrozen(value), label).toBe(true);
    expect(() => {
      assign(value as never);
    }, label).toThrow(TypeError);
  };
  const setField = (field: string) => (v: Record<string, unknown>) => {
    v[field] = "changed";
  };
  const push = (v: unknown[]) => {
    v.push("changed.example");
  };

  it("planner, planner.savings, planner_web and allowed_hosts are frozen; assigning or pushing throws (strict mode)", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expectFrozen(config.planner, "planner", setField("past_spending_months"));
    expectFrozen(config.planner?.savings, "planner.savings", setField("kind"));
    expectFrozen(config.planner_web, "planner_web", setField("port"));
    expectFrozen(config.planner_web?.allowed_hosts, "planner_web.allowed_hosts", push);
  });

  it("the amount form of planner.savings is frozen", () => {
    const config = valueOf(parseSavings({ kind: "amount", monthly_ore: 400000 }));
    expectFrozen(config.planner?.savings, "planner.savings", setField("monthly_ore"));
  });

  it("a planner_web with defaults filled in, and its default allowed_hosts [], are frozen", () => {
    const config = valueOf(parseWith(WEB, { baseline_path_ref: BASELINE_REF }));
    expectFrozen(config.planner_web, "planner_web", setField("cookie_secure"));
    expectFrozen(config.planner_web?.allowed_hosts, "planner_web.allowed_hosts", push);
  });
});
