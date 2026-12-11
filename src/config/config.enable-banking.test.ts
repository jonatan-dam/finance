// T011 config: the Enable Banking options `adapters.enable_banking`, `banks[].aspsp` and
// `profiles.<id>.balance_type` (src/config/SPEC.md § Validation rules and § Acceptance criteria ›
// Enable Banking options (T011), criteria E1–E11; E12 is in config.enable-banking-types.test.ts).
//
// The shared fixture fixtures/config/valid.json has an sb1 bank `banks[0]` (bank-a, profile null) and an
// EB bank `banks[1]` (bank-b, profile `profile-b`, account acc-002). `profile-b` carries `balance_type`;
// `profile-c` is named by no bank. "EB bank" means a bank with `adapter: "enable-banking"`.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectIssueAt as expectIssueAtPath,
  expectIssueWithin as expectIssueWithinPath,
  issuesOf,
  validConfig,
  valueOf,
} from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  getAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type {
  AdaptersConfig,
  BankConfig,
  BankProfile,
  ConfigIssue,
  ConfigResult,
  InstanceConfig,
} from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const EB = "adapters.enable_banking";

const EB_FIELDS = [
  "redirect_url",
  "max_retries",
  "retry_backoff_ms",
  "max_pages",
  "request_timeout_ms",
] as const;

/** The fixture's `adapters.enable_banking` section (SPEC § Synthetic examples, Enable Banking example). */
const FIXTURE_EB: JsonObject = {
  redirect_url: "https://app.example/consent/callback",
  max_retries: 2,
  retry_backoff_ms: 1000,
  max_pages: 50,
  request_timeout_ms: 10000,
};

/**
 * The returned `adapters` section. The SPEC types it as `InstanceConfig.adapters: AdaptersConfig`; the
 * cast only lets this file type-check before the implementation adds that field to `InstanceConfig`.
 */
const adaptersOf = (config: InstanceConfig): AdaptersConfig =>
  (config as InstanceConfig & { readonly adapters: AdaptersConfig }).adapters;

const bankOf = (config: InstanceConfig, index: number): BankConfig => {
  const bank = config.banks[index];
  if (bank === undefined)
    throw new Error(`test: no banks[${String(index)}] in the returned config`);
  return bank;
};

const profileOf = (config: InstanceConfig, id: string): BankProfile => {
  const profile = config.profiles[id];
  if (profile === undefined) throw new Error(`test: no profile ${id} in the returned config`);
  return profile;
};

/**
 * The unedited fixture carries every T011 field and must load. Each rejection test checks this first,
 * so that a rejection cannot come from refusing the new fields wholesale (e.g. as unknown keys).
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

/** Asserts that the fixture loads, and that `result` has an issue of `kind` at or below `path`. */
function expectIssueWithin(
  result: ConfigResult<InstanceConfig>,
  kind: ConfigIssue["kind"],
  path: string,
): void {
  expectFixtureLoads();
  expectIssueWithinPath(result, kind, path);
}

/** Parses the synthetic valid config after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

const parseWith = (path: string, value: Json) => parseEdited((c) => setAt(c, path, value));

/**
 * Removes the EB bank (banks[1]) along with its account (accounts[1], acc-002). The second loan's
 * detection pointed at acc-002, so it is moved to acc-001; the result has no EB bank and is otherwise
 * the valid fixture.
 */
function removeEbBank(c: JsonObject): void {
  (c.banks as Json[]).splice(1, 1);
  (c.accounts as Json[]).splice(1, 1);
  setAt(c, "loans[1].detection.from_account", "acc-001");
}

/** A second EB bank, appended as banks[2]; it names `profile`. */
function addEbBank(c: JsonObject, profile: string): void {
  (c.banks as Json[]).push({
    id: "bank-c",
    adapter: "enable-banking",
    institution: "Example Bank C",
    profile,
    credentials_ref: "secret:bank-c",
    aspsp: { name: "Example Bank C", country: "SE" },
  });
}

/** Values every new integer field rejects (SPEC E4). */
const REJECTED_INTEGERS: [string, Json][] = [
  ["-1", -1],
  ["a fraction (2.5)", 2.5],
  ['a string ("5")', "5"],
  ["null", null],
  ["an unsafe integer (2**53)", 2 ** 53],
];

describe("E1: config/example.json and fixtures/config/valid.json load with the T011 fields unchanged", () => {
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
    it(`${name} carries adapters.enable_banking with all five fields, an EB bank with aspsp and balance_type on its profile; it loads with ok: true and holds them unchanged`, () => {
      const f = file();
      const section = (f.adapters as JsonObject | undefined)?.enable_banking as
        | JsonObject
        | undefined;
      expect(section, `${name} has no adapters.enable_banking`).toBeDefined();
      expect(Object.keys(section ?? {}).sort()).toEqual([...EB_FIELDS].sort());
      const ebBanks = (f.banks as JsonObject[]).filter((b) => b.adapter === "enable-banking");
      expect(ebBanks.length, `${name} has no EB bank`).toBeGreaterThan(0);
      for (const bank of ebBanks) {
        const id = JSON.stringify(bank.id);
        expect(bank.aspsp, `bank ${id} has no aspsp`).toBeDefined();
        expect(typeof bank.profile, `bank ${id} profile`).toBe("string");
        const profile = (f.profiles as JsonObject)[bank.profile as string] as JsonObject;
        expect(typeof profile.balance_type, `profile of bank ${id}: balance_type`).toBe("string");
      }

      const config = valueOf(load());
      expect(f.adapters, `${name} has no adapters`).toBeDefined();
      expect(adaptersOf(config)).toEqual(f.adapters);
      (f.banks as JsonObject[]).forEach((given, i) => {
        expect(bankOf(config, i).aspsp, `banks[${String(i)}].aspsp`).toEqual(given.aspsp);
      });
      let balanceTypes = 0;
      for (const [id, p] of Object.entries(f.profiles as JsonObject)) {
        const given = (p as JsonObject).balance_type;
        expect(profileOf(config, id).balance_type, `profiles.${id}.balance_type`).toBe(given);
        if (given !== undefined) balanceTypes += 1;
      }
      expect(balanceTypes, "profiles with balance_type").toBeGreaterThan(0);
    });
  }

  it("SPEC Enable Banking example: the example adapters section, bank and profile p1 with ITAV load with ok: true", () => {
    const config = valueOf(
      parseEdited((c) => {
        const p1 = { ...(getAt(c, "profiles.profile-b") as JsonObject), balance_type: "ITAV" };
        setAt(c, "profiles.p1", p1);
        setAt(c, "banks[1]", {
          id: "bank-b",
          adapter: "enable-banking",
          institution: "Example Card Bank",
          profile: "p1",
          credentials_ref: "secret:enable-banking-app",
          aspsp: { name: "Example Bank", country: "NO" },
        });
        setAt(c, "adapters", { enable_banking: { ...FIXTURE_EB } });
      }),
    );
    expect(adaptersOf(config)).toEqual({ enable_banking: FIXTURE_EB });
    expect(bankOf(config, 1).aspsp).toEqual({ name: "Example Bank", country: "NO" });
    expect(profileOf(config, "p1").balance_type).toBe("ITAV");
  });
});

describe("E2: adapters.enable_banking is required exactly when an EB bank exists", () => {
  it("SPEC example: an EB bank and no adapters key → invalid-schema at adapters.enable_banking", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "adapters")),
      "invalid-schema",
      EB,
    );
  });

  it("an EB bank and adapters: {} → invalid-schema at adapters.enable_banking", () => {
    expectIssueAt(parseWith("adapters", {}), "invalid-schema", EB);
  });

  it("the fixture without its EB bank (and its account) still loads as it is", () => {
    valueOf(parseEdited(removeEbBank));
  });

  it("SPEC example: no EB bank and no adapters key → ok: true, and the returned adapters is {}", () => {
    const config = valueOf(
      parseEdited((c) => {
        removeEbBank(c);
        deleteAt(c, "adapters");
      }),
    );
    expect(Object.keys(config)).toContain("adapters");
    expect(adaptersOf(config)).toEqual({});
  });

  it("no EB bank and adapters: {} → ok: true, and the returned adapters is {}", () => {
    const config = valueOf(
      parseEdited((c) => {
        removeEbBank(c);
        setAt(c, "adapters", {});
      }),
    );
    expect(adaptersOf(config)).toEqual({});
  });

  it("no EB bank and a full adapters.enable_banking → ok: true, returned unchanged", () => {
    const section = {
      redirect_url: "https://app.example/cb?x=1",
      max_retries: 0,
      retry_backoff_ms: 250,
      max_pages: 1,
      request_timeout_ms: 30000,
    };
    const config = valueOf(
      parseEdited((c) => {
        removeEbBank(c);
        setAt(c, EB, section);
      }),
    );
    expect(adaptersOf(config)).toEqual({ enable_banking: section });
  });

  it("no EB bank and an invalid adapters.enable_banking → still validated (invalid-schema at its field)", () => {
    expectIssueAt(
      parseEdited((c) => {
        removeEbBank(c);
        setAt(c, `${EB}.max_pages`, 0);
      }),
      "invalid-schema",
      `${EB}.max_pages`,
    );
  });
});

describe("E3: the five fields are required; unknown keys in adapters, enable_banking and aspsp are rejected", () => {
  for (const field of EB_FIELDS) {
    it(`a config without adapters.enable_banking.${field} → invalid-schema at that path`, () => {
      expectIssueAt(
        parseEdited((c) => deleteAt(c, `${EB}.${field}`)),
        "invalid-schema",
        `${EB}.${field}`,
      );
    });
  }

  const unknownKeys: [string, string][] = [
    ["adapters", "extra"],
    ["adapters", "sb1"],
    ["adapters", "_comment"],
    [EB, "extra"],
    [EB, "max_retry"],
    [EB, "_comment"],
    ["banks[1].aspsp", "extra"],
    ["banks[1].aspsp", "id"],
    ["banks[1].aspsp", "_comment"],
  ];
  for (const [parent, key] of unknownKeys) {
    it(`unknown key ${parent}.${key} → invalid-schema at ${parent}.${key}`, () => {
      expectIssueAt(parseWith(`${parent}.${key}`, 1), "invalid-schema", `${parent}.${key}`);
    });
  }
});

describe("E4: the four integers of adapters.enable_banking", () => {
  it("max_retries accepts 0 (SPEC example)", () => {
    const config = valueOf(parseWith(`${EB}.max_retries`, 0));
    expect(adaptersOf(config).enable_banking?.max_retries).toBe(0);
  });

  it("retry_backoff_ms accepts 0", () => {
    const config = valueOf(parseWith(`${EB}.retry_backoff_ms`, 0));
    expect(adaptersOf(config).enable_banking?.retry_backoff_ms).toBe(0);
  });

  it("max_pages accepts 1", () => {
    const config = valueOf(parseWith(`${EB}.max_pages`, 1));
    expect(adaptersOf(config).enable_banking?.max_pages).toBe(1);
  });

  it("request_timeout_ms accepts 1", () => {
    const config = valueOf(parseWith(`${EB}.request_timeout_ms`, 1));
    expect(adaptersOf(config).enable_banking?.request_timeout_ms).toBe(1);
  });

  it("SPEC example: max_pages: 0 → invalid-schema at adapters.enable_banking.max_pages", () => {
    expectIssueAt(parseWith(`${EB}.max_pages`, 0), "invalid-schema", `${EB}.max_pages`);
  });

  it("request_timeout_ms: 0 → invalid-schema at adapters.enable_banking.request_timeout_ms", () => {
    expectIssueAt(
      parseWith(`${EB}.request_timeout_ms`, 0),
      "invalid-schema",
      `${EB}.request_timeout_ms`,
    );
  });

  const integers = ["max_retries", "retry_backoff_ms", "max_pages", "request_timeout_ms"] as const;
  for (const field of integers) {
    for (const [what, value] of REJECTED_INTEGERS) {
      it(`${field}: ${what} → invalid-schema at adapters.enable_banking.${field}`, () => {
        expectIssueAt(parseWith(`${EB}.${field}`, value), "invalid-schema", `${EB}.${field}`);
      });
    }

    it(`${field} accepts 1000000 (no upper bound) and returns it unchanged`, () => {
      const config = valueOf(parseWith(`${EB}.${field}`, 1_000_000));
      expect(adaptersOf(config).enable_banking?.[field]).toBe(1_000_000);
    });
  }

  it("all four at once at Number.MAX_SAFE_INTEGER load unchanged", () => {
    const section = { ...FIXTURE_EB };
    for (const field of integers) section[field] = Number.MAX_SAFE_INTEGER;
    const config = valueOf(parseWith(EB, section));
    expect(adaptersOf(config).enable_banking).toEqual(section);
  });
});

describe("E5: redirect_url is an absolute https URL (http only for localhost), no fragment, no user info", () => {
  const accepted = [
    "https://app.example/consent/callback",
    "https://app.example/cb?x=1",
    "http://localhost:8080/cb",
  ];
  for (const url of accepted) {
    it(`accepts ${JSON.stringify(url)} and returns it unchanged`, () => {
      const config = valueOf(parseWith(`${EB}.redirect_url`, url));
      expect(adaptersOf(config).enable_banking?.redirect_url).toBe(url);
    });
  }

  const rejected: [string, Json][] = [
    ["http with a host other than localhost (SPEC example)", "http://app.example/cb"],
    ["a relative URL", "/consent/callback"],
    ["an empty string", ""],
    ["an ftp URL", "ftp://app.example/cb"],
    ["a fragment (SPEC example)", "https://app.example/cb#top"],
    ["a user name and password", "https://user:pw@app.example/cb"],
    ["a user name", "https://user@app.example/cb"],
    ["a number", 42],
    ["null", null],
  ];
  for (const [what, value] of rejected) {
    it(`rejects ${what} (${JSON.stringify(value)}) at adapters.enable_banking.redirect_url`, () => {
      expectIssueAt(parseWith(`${EB}.redirect_url`, value), "invalid-schema", `${EB}.redirect_url`);
    });
  }
});

describe("E6: banks[i].aspsp is required exactly for EB banks; name non-empty, country two upper-case letters", () => {
  it("SPEC example: the EB bank banks[1] without aspsp → invalid-schema at banks[1].aspsp", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "banks[1].aspsp")),
      "invalid-schema",
      "banks[1].aspsp",
    );
  });

  it('SPEC example: the sb1 bank banks[0] with aspsp {"name": "Example Bank", "country": "NO"} → invalid-schema at banks[0].aspsp', () => {
    expectIssueAt(
      parseWith("banks[0].aspsp", { name: "Example Bank", country: "NO" }),
      "invalid-schema",
      "banks[0].aspsp",
    );
  });

  it("aspsp that is not an object → invalid-schema at or below banks[1].aspsp", () => {
    for (const value of ["Example Bank", null, 1, []] as Json[]) {
      expectIssueWithin(parseWith("banks[1].aspsp", value), "invalid-schema", "banks[1].aspsp");
    }
  });

  it("aspsp without name, or without country → invalid-schema at or below banks[1].aspsp", () => {
    for (const field of ["name", "country"]) {
      expectIssueWithin(
        parseEdited((c) => deleteAt(c, `banks[1].aspsp.${field}`)),
        "invalid-schema",
        "banks[1].aspsp",
      );
    }
  });

  const badNames: [string, Json][] = [
    ['""', ""],
    ["null", null],
    ["a number", 42],
  ];
  for (const [what, value] of badNames) {
    it(`aspsp.name as ${what} → invalid-schema at banks[1].aspsp.name`, () => {
      expectIssueAt(
        parseWith("banks[1].aspsp.name", value),
        "invalid-schema",
        "banks[1].aspsp.name",
      );
    });
  }

  const badCountries: [string, Json][] = [
    ['"no" (SPEC example)', "no"],
    ['"NOR"', "NOR"],
    ['"N"', "N"],
    ['""', ""],
    ["47", 47],
  ];
  for (const [what, value] of badCountries) {
    it(`aspsp.country as ${what} → invalid-schema at banks[1].aspsp.country`, () => {
      expectIssueAt(
        parseWith("banks[1].aspsp.country", value),
        "invalid-schema",
        "banks[1].aspsp.country",
      );
    });
  }

  for (const country of ["NO", "SE", "ZZ"]) {
    it(`aspsp.country ${JSON.stringify(country)} is accepted (format only) and returned unchanged`, () => {
      const config = valueOf(parseWith("banks[1].aspsp.country", country));
      expect(bankOf(config, 1).aspsp).toEqual({ name: "Example Bank B", country });
    });
  }

  it("the sb1 bank's returned config has no aspsp key", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expect(Object.keys(bankOf(config, 0))).not.toContain("aspsp");
  });
});

describe("E7: an EB bank must name a profile", () => {
  it("SPEC example: the EB bank with profile: null → invalid-schema at banks[1].profile", () => {
    expectIssueAt(parseWith("banks[1].profile", null), "invalid-schema", "banks[1].profile");
  });

  it("an sb1 bank with profile: null still loads", () => {
    const config = valueOf(parseWith("banks[0].profile", null));
    expect(bankOf(config, 0).profile).toBeNull();
  });

  it("an EB bank naming a missing profile still returns invalid-reference at banks[1].profile", () => {
    expectIssueAt(
      parseWith("banks[1].profile", "profile-missing"),
      "invalid-reference",
      "banks[1].profile",
    );
  });
});

describe("E8: profiles.<id>.balance_type is required on a profile an EB bank names, optional otherwise", () => {
  it("SPEC example: balance_type removed from profile-b, which the EB bank names → invalid-schema at profiles.profile-b.balance_type", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "profiles.profile-b.balance_type")),
      "invalid-schema",
      "profiles.profile-b.balance_type",
    );
  });

  it("the issue is reported exactly once when two EB banks name the profile", () => {
    const result = parseEdited((c) => {
      addEbBank(c, "profile-b");
      deleteAt(c, "profiles.profile-b.balance_type");
    });
    expectIssueAt(result, "invalid-schema", "profiles.profile-b.balance_type");
    const atPath = issuesOf(result).filter((i) => i.path === "profiles.profile-b.balance_type");
    expect(atPath).toHaveLength(1);
  });

  it("two EB banks naming one profile with balance_type load", () => {
    const config = valueOf(
      parseEdited((c) => {
        addEbBank(c, "profile-b");
      }),
    );
    expect(bankOf(config, 2).profile).toBe("profile-b");
    expect(profileOf(config, "profile-b").balance_type).toBe("ITAV");
  });

  it("an EB bank naming profile-c, which has no balance_type → invalid-schema at profiles.profile-c.balance_type", () => {
    expectIssueAt(
      parseEdited((c) => {
        addEbBank(c, "profile-c");
      }),
      "invalid-schema",
      "profiles.profile-c.balance_type",
    );
  });

  const notNamedByEb: [string, (c: JsonObject) => void][] = [
    ["named by no bank", () => undefined],
    ["named only by an sb1 bank", (c) => setAt(c, "banks[0].profile", "profile-c")],
  ];
  for (const [how, setup] of notNamedByEb) {
    it(`SPEC example: a profile ${how} loads without balance_type, and the returned profile has no balance_type key`, () => {
      const config = valueOf(parseEdited(setup));
      expect(Object.keys(profileOf(config, "profile-c"))).not.toContain("balance_type");
    });

    it(`a profile ${how} loads with balance_type, returned unchanged`, () => {
      const config = valueOf(
        parseEdited((c) => {
          setup(c);
          setAt(c, "profiles.profile-c.balance_type", "CLBD");
        }),
      );
      expect(profileOf(config, "profile-c").balance_type).toBe("CLBD");
    });
  }

  it("profile-b with only sb1 banks naming it (the EB bank removed) loads without balance_type", () => {
    const config = valueOf(
      parseEdited((c) => {
        removeEbBank(c);
        setAt(c, "banks[0].profile", "profile-b");
        deleteAt(c, "profiles.profile-b.balance_type");
      }),
    );
    expect(Object.keys(profileOf(config, "profile-b"))).not.toContain("balance_type");
  });

  it('"ITAV" is accepted and returned unchanged', () => {
    const config = valueOf(parseWith("profiles.profile-b.balance_type", "ITAV"));
    expect(profileOf(config, "profile-b").balance_type).toBe("ITAV");
  });

  const bad: [string, Json][] = [
    ['""', ""],
    ["null", null],
    ["a number", 42],
    ["a list", ["ITAV"]],
  ];
  for (const profile of ["profile-b", "profile-c"]) {
    for (const [what, value] of bad) {
      it(`balance_type as ${what} → invalid-schema at profiles.${profile}.balance_type`, () => {
        expectIssueAt(
          parseWith(`profiles.${profile}.balance_type`, value),
          "invalid-schema",
          `profiles.${profile}.balance_type`,
        );
      });
    }
  }
});

describe("E9: the new problems are reported together", () => {
  const brokenThree = (c: JsonObject) => {
    deleteAt(c, "banks[1].aspsp");
    setAt(c, `${EB}.max_pages`, 0);
    setAt(c, "profiles.profile-c.balance_type", "");
  };
  const paths = ["banks[1].aspsp", `${EB}.max_pages`, "profiles.profile-c.balance_type"];

  it('an EB bank without aspsp, max_pages: 0 and balance_type: "" → at least three issues, each at its path', () => {
    const result = parseEdited(brokenThree);
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(3);
    for (const path of paths) expectIssueAt(result, "invalid-schema", path);
  });

  it("the same three plus an older-field problem (version: 2) → all four reported", () => {
    const result = parseEdited((c) => {
      brokenThree(c);
      setAt(c, "version", 2);
    });
    expect(issuesOf(result).length).toBeGreaterThanOrEqual(4);
    for (const path of [...paths, "version"]) expectIssueAt(result, "invalid-schema", path);
  });
});

describe("E10: no issue message contains a value from the new fields", () => {
  it("distinctive invalid values in every new field never appear in a message", () => {
    expectFixtureLoads();
    const c = validConfig();
    const invalid: [string, Json][] = [
      [`${EB}.redirect_url`, "http://zz-distinct-host-zz.example/cb"],
      [`${EB}.max_retries`, 987654.5],
      [`${EB}.retry_backoff_ms`, "Backoff-Wq7pA"],
      [`${EB}.max_pages`, -7351129],
      [`${EB}.request_timeout_ms`, 8264391.5],
      [`${EB}.Key-Wq7pB`, "Unknown-Wq7pC"], // an unknown key inside adapters.enable_banking
      ["banks[1].aspsp.country", "zzq"],
      ["banks[0].aspsp", { name: "ZZ-DISTINCT-BANK-ZZ", country: "NO" }], // aspsp on an sb1 bank
      ["profiles.profile-c.balance_type", 5550123],
    ];
    for (const [path, value] of invalid) setAt(c, path, value);
    // Valid distinctive values must not leak into a message about another field either.
    setAt(c, "banks[1].aspsp.name", "Aspsp-Wq7pD");
    setAt(c, "profiles.profile-b.balance_type", "Bal-Wq7pE");

    const issues = issuesOf(parseConfig(c, FILE));
    expect(issues.length).toBeGreaterThanOrEqual(invalid.length);
    const values = [
      "zz-distinct-host-zz",
      "987654.5",
      "987654",
      "Backoff-Wq7pA",
      "7351129",
      "8264391",
      "Unknown-Wq7pC",
      "zzq",
      "ZZ-DISTINCT-BANK-ZZ",
      "5550123",
      "Aspsp-Wq7pD",
      "Bal-Wq7pE",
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
    ["redirect_url", `${EB}.redirect_url`, "http://zz-distinct-host-zz.example/cb", "zz-distinct"],
    ["aspsp.country", "banks[1].aspsp.country", "zzq", "zzq"],
    ["max_retries", `${EB}.max_retries`, 987654.5, "987654"],
  ];
  for (const [what, path, value, needle] of single) {
    it(`${what}: ${JSON.stringify(value)} is reported at its path without its value`, () => {
      const result = parseWith(path, value);
      expectIssueAt(result, "invalid-schema", path);
      for (const issue of issuesOf(result))
        expect(issue.message.toLowerCase()).not.toContain(needle);
    });
  }

  it('an sb1 bank with aspsp.name "ZZ-DISTINCT-BANK-ZZ" is reported at banks[0].aspsp without the name', () => {
    const result = parseWith("banks[0].aspsp", { name: "ZZ-DISTINCT-BANK-ZZ", country: "NO" });
    expectIssueAt(result, "invalid-schema", "banks[0].aspsp");
    for (const issue of issuesOf(result)) expect(issue.message).not.toContain("ZZ-DISTINCT");
  });
});

describe("E11: the returned adapters, adapters.enable_banking and each aspsp are frozen", () => {
  const expectFrozen = (value: unknown, label: string, field: string) => {
    expect(value, label).toBeDefined();
    expect(Object.isFrozen(value), label).toBe(true);
    expect(() => {
      (value as Record<string, unknown>)[field] = "changed";
    }, label).toThrow(TypeError);
  };

  it("adapters and adapters.enable_banking are frozen; assigning to a field throws (strict mode)", () => {
    const adapters = adaptersOf(valueOf(parseConfig(validConfig(), FILE)));
    expectFrozen(adapters, "adapters", "enable_banking");
    expectFrozen(adapters.enable_banking, "adapters.enable_banking", "max_pages");
  });

  it("the adapters {} returned for a config without adapters is frozen", () => {
    const config = valueOf(
      parseEdited((c) => {
        removeEbBank(c);
        deleteAt(c, "adapters");
      }),
    );
    expectFrozen(adaptersOf(config), "adapters", "enable_banking");
  });

  it("each aspsp is frozen (two EB banks)", () => {
    const config = valueOf(
      parseEdited((c) => {
        addEbBank(c, "profile-b");
      }),
    );
    for (const index of [1, 2]) {
      expectFrozen(bankOf(config, index).aspsp, `banks[${String(index)}].aspsp`, "country");
    }
  });
});
