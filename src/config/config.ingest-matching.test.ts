// T010 config: the `ingest` section and the profile matching fields
// (src/config/SPEC.md § Validation rules and § Acceptance criteria › Ingest matching options (T010),
// criteria M1–M11; M12 is in config.ingest-types.test.ts).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, issuesOf, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deleteAt,
  type Json,
  type JsonObject,
  readJson,
  repoPath,
  setAt,
} from "../../tests/helpers/json.js";
import type { BankProfile, ConfigResult, IngestConfig, InstanceConfig } from "./index.js";
import { loadConfig, parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

const INGEST_FIELDS = [
  "pending_match_window_days",
  "pending_amount_tolerance_ore",
  "pending_stale_after_days",
] as const;

/**
 * The returned `ingest` section. The SPEC types it as `InstanceConfig.ingest: IngestConfig`; the cast
 * only lets this file type-check before the implementation adds that field to `InstanceConfig`.
 */
const ingestOf = (config: InstanceConfig): IngestConfig =>
  (config as InstanceConfig & { readonly ingest: IngestConfig }).ingest;

const profileOf = (config: InstanceConfig, id: string): BankProfile => {
  const profile = config.profiles[id];
  if (profile === undefined) throw new Error(`test: no profile ${id} in the returned config`);
  return profile;
};

/** Parses the synthetic valid config after `edit`. */
function parseEdited(edit: (c: JsonObject) => void): ConfigResult<InstanceConfig> {
  const c = validConfig();
  edit(c);
  return parseConfig(c, FILE);
}

const parseWith = (path: string, value: Json) => parseEdited((c) => setAt(c, path, value));

/** Values every new integer field rejects (SPEC M3, M5). */
const REJECTED_EVERYWHERE: [string, Json][] = [
  ["-1", -1],
  ["a fraction (2.5)", 2.5],
  ['a string ("5")', "5"],
  ["null", null],
  ["an unsafe integer (2**53)", 2 ** 53],
];

describe("fixture: the synthetic valid config carries the T010 fields and loads", () => {
  it("fixtures/config/valid.json loads with ok: true", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    expect(ingestOf(config)).toEqual({
      pending_match_window_days: 5,
      pending_amount_tolerance_ore: 5000,
      pending_stale_after_days: 10,
    });
  });
});

describe("M1: config/example.json carries the T010 fields and loads with them unchanged", () => {
  const example = () => readJson("config/example.json") as JsonObject;
  const exampleProfiles = () => Object.entries(example().profiles as JsonObject);

  it("has an ingest section with all three fields", () => {
    const ingest = example().ingest as JsonObject | undefined;
    expect(ingest, "config/example.json has no ingest section").toBeDefined();
    // T066 adds the optional `fetch`; no other extra key is expected.
    const keys = Object.keys(ingest ?? {}).filter((key) => key !== "fetch");
    expect(keys.sort()).toEqual([...INGEST_FIELDS].sort());
  });

  it("has a profile with pending_match", () => {
    expect(exampleProfiles().some(([, p]) => (p as JsonObject).pending_match !== undefined)).toBe(
      true,
    );
  });

  it("has a profile with pending_has_stable_id: true and a stable_id_field", () => {
    expect(
      exampleProfiles().some(
        ([, p]) =>
          (p as JsonObject).pending_has_stable_id === true &&
          typeof (p as JsonObject).stable_id_field === "string",
      ),
    ).toBe(true);
  });

  it("loads with ok: true, and the returned config holds the ingest, pending_match and stable_id_field values unchanged", () => {
    const file = example();
    const config = valueOf(loadConfig(repoPath("config/example.json")));
    expect(file.ingest, "config/example.json has no ingest section").toBeDefined();
    expect(ingestOf(config)).toEqual(file.ingest);
    let overrides = 0;
    let stableIds = 0;
    for (const [id, p] of Object.entries(file.profiles as JsonObject)) {
      const given = p as JsonObject;
      const loaded = profileOf(config, id);
      expect(loaded.pending_match, `profiles.${id}.pending_match`).toEqual(given.pending_match);
      expect(loaded.stable_id_field, `profiles.${id}.stable_id_field`).toBe(given.stable_id_field);
      if (given.pending_match !== undefined) overrides += 1;
      if (given.stable_id_field !== undefined) stableIds += 1;
    }
    expect(overrides, "profiles with pending_match").toBeGreaterThan(0);
    expect(stableIds, "profiles with stable_id_field").toBeGreaterThan(0);
  });
});

describe("M2: ingest and its three fields are required", () => {
  it("a config without ingest → invalid-schema at ingest", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "ingest")),
      "invalid-schema",
      "ingest",
    );
  });

  for (const field of INGEST_FIELDS) {
    it(`a config without ingest.${field} → invalid-schema at ingest.${field}`, () => {
      expectIssueAt(
        parseEdited((c) => deleteAt(c, `ingest.${field}`)),
        "invalid-schema",
        `ingest.${field}`,
      );
    });
  }
});

describe("M3: ingest field values", () => {
  it("ingest.pending_match_window_days accepts 0", () => {
    const config = valueOf(parseWith("ingest.pending_match_window_days", 0));
    expect(ingestOf(config).pending_match_window_days).toBe(0);
  });

  it("ingest.pending_amount_tolerance_ore accepts 0", () => {
    const config = valueOf(parseWith("ingest.pending_amount_tolerance_ore", 0));
    expect(ingestOf(config).pending_amount_tolerance_ore).toBe(0);
  });

  it("ingest.pending_stale_after_days accepts 1", () => {
    const config = valueOf(parseWith("ingest.pending_stale_after_days", 1));
    expect(ingestOf(config).pending_stale_after_days).toBe(1);
  });

  it("SPEC example: ingest.pending_stale_after_days: 0 → invalid-schema at ingest.pending_stale_after_days", () => {
    expectIssueAt(
      parseWith("ingest.pending_stale_after_days", 0),
      "invalid-schema",
      "ingest.pending_stale_after_days",
    );
  });

  it("SPEC example: ingest.pending_amount_tolerance_ore: 50.5 → invalid-schema at ingest.pending_amount_tolerance_ore", () => {
    expectIssueAt(
      parseWith("ingest.pending_amount_tolerance_ore", 50.5),
      "invalid-schema",
      "ingest.pending_amount_tolerance_ore",
    );
  });

  for (const field of INGEST_FIELDS) {
    for (const [what, value] of REJECTED_EVERYWHERE) {
      it(`ingest.${field}: ${what} → invalid-schema at ingest.${field}`, () => {
        expectIssueAt(parseWith(`ingest.${field}`, value), "invalid-schema", `ingest.${field}`);
      });
    }
  }
});

describe("M4: unknown keys inside ingest and pending_match are rejected at the key's path", () => {
  for (const key of ["extra", "pending_match_window", "_comment"]) {
    it(`ingest.${key} → invalid-schema at ingest.${key}`, () => {
      expectIssueAt(parseWith(`ingest.${key}`, 1), "invalid-schema", `ingest.${key}`);
    });
  }

  for (const key of ["extra", "pending_match_window_days", "_comment"]) {
    it(`profiles.profile-b.pending_match.${key} → invalid-schema at that path`, () => {
      expectIssueAt(
        parseWith(`profiles.profile-b.pending_match.${key}`, 1),
        "invalid-schema",
        `profiles.profile-b.pending_match.${key}`,
      );
    });
  }
});

describe("M5: profiles.<id>.pending_match is optional, non-empty, and follows the M3 rules", () => {
  it("a profile without pending_match loads, and the returned profile has no pending_match key", () => {
    const config = valueOf(parseEdited((c) => deleteAt(c, "profiles.profile-b.pending_match")));
    expect(Object.keys(profileOf(config, "profile-b"))).not.toContain("pending_match");
  });

  it("a profile with only window_days loads, and the returned override holds only that field", () => {
    const config = valueOf(parseWith("profiles.profile-b.pending_match", { window_days: 3 }));
    const override = profileOf(config, "profile-b").pending_match;
    expect(override).toEqual({ window_days: 3 });
    expect(Object.keys(override ?? {})).toEqual(["window_days"]);
  });

  it("a profile with only amount_tolerance_ore loads, and the returned override holds only that field", () => {
    const config = valueOf(
      parseWith("profiles.profile-b.pending_match", { amount_tolerance_ore: 2000 }),
    );
    const override = profileOf(config, "profile-b").pending_match;
    expect(override).toEqual({ amount_tolerance_ore: 2000 });
    expect(Object.keys(override ?? {})).toEqual(["amount_tolerance_ore"]);
  });

  it("a profile with both fields loads", () => {
    const config = valueOf(
      parseWith("profiles.profile-b.pending_match", { window_days: 2, amount_tolerance_ore: 1000 }),
    );
    expect(profileOf(config, "profile-b").pending_match).toEqual({
      window_days: 2,
      amount_tolerance_ore: 1000,
    });
  });

  it("SPEC example: pending_match: {} → invalid-schema at profiles.profile-b.pending_match (while {window_days: 0} there loads)", () => {
    valueOf(parseWith("profiles.profile-b.pending_match", { window_days: 0 }));
    expectIssueAt(
      parseWith("profiles.profile-b.pending_match", {}),
      "invalid-schema",
      "profiles.profile-b.pending_match",
    );
  });

  it("SPEC example: pending_match: {window_days: 0} loads", () => {
    const config = valueOf(parseWith("profiles.profile-b.pending_match", { window_days: 0 }));
    expect(profileOf(config, "profile-b").pending_match).toEqual({ window_days: 0 });
  });

  it("pending_match: {amount_tolerance_ore: 0} loads", () => {
    const config = valueOf(
      parseWith("profiles.profile-b.pending_match", { amount_tolerance_ore: 0 }),
    );
    expect(profileOf(config, "profile-b").pending_match).toEqual({ amount_tolerance_ore: 0 });
  });

  for (const field of ["window_days", "amount_tolerance_ore"]) {
    for (const [what, value] of REJECTED_EVERYWHERE) {
      it(`pending_match.${field}: ${what} → invalid-schema at profiles.profile-b.pending_match.${field}`, () => {
        expectIssueAt(
          parseWith("profiles.profile-b.pending_match", { [field]: value }),
          "invalid-schema",
          `profiles.profile-b.pending_match.${field}`,
        );
      });
    }
  }
});

describe("M6: stable_id_field is required exactly when pending_has_stable_id is true", () => {
  it("SPEC example: pending_has_stable_id: true without stable_id_field → invalid-schema at profiles.<id>.stable_id_field", () => {
    expectIssueAt(
      parseEdited((c) => setAt(c, "profiles.profile-b.pending_has_stable_id", true)),
      "invalid-schema",
      "profiles.profile-b.stable_id_field",
    );
  });

  it("the same for the fixture's stable-id profile with its stable_id_field removed", () => {
    expectIssueAt(
      parseEdited((c) => deleteAt(c, "profiles.profile-c.stable_id_field")),
      "invalid-schema",
      "profiles.profile-c.stable_id_field",
    );
  });

  it('SPEC example: pending_has_stable_id: false with stable_id_field: "entry_reference" → invalid-schema at profiles.<id>.stable_id_field (while the same field under true loads)', () => {
    valueOf(
      parseEdited((c) => {
        setAt(c, "profiles.profile-b.pending_has_stable_id", true);
        setAt(c, "profiles.profile-b.stable_id_field", "entry_reference");
      }),
    );
    expectIssueAt(
      parseWith("profiles.profile-b.stable_id_field", "entry_reference"),
      "invalid-schema",
      "profiles.profile-b.stable_id_field",
    );
  });

  it('true with stable_id_field: "entry_reference" loads, and the returned profile carries the value', () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "profiles.profile-b.pending_has_stable_id", true);
        setAt(c, "profiles.profile-b.stable_id_field", "entry_reference");
      }),
    );
    const profile = profileOf(config, "profile-b");
    expect(profile.pending_has_stable_id).toBe(true);
    expect(profile.stable_id_field).toBe("entry_reference");
  });

  it("false without stable_id_field loads, and the returned profile has no stable_id_field key", () => {
    const config = valueOf(parseConfig(validConfig(), FILE));
    const profile = profileOf(config, "profile-b");
    expect(profile.pending_has_stable_id).toBe(false);
    expect(Object.keys(profile)).not.toContain("stable_id_field");
  });
});

describe("M7: stable_id_field must be a non-empty string", () => {
  const bad: [string, Json][] = [
    ['""', ""],
    ["null", null],
    ["a number", 42],
    ["a list", ["entry_reference"]],
  ];
  for (const [what, value] of bad) {
    it(`stable_id_field as ${what} (pending_has_stable_id: true) → invalid-schema at profiles.profile-c.stable_id_field (while "booking_ref" there loads)`, () => {
      const contrast = valueOf(parseWith("profiles.profile-c.stable_id_field", "booking_ref"));
      expect(profileOf(contrast, "profile-c").stable_id_field).toBe("booking_ref");
      expectIssueAt(
        parseWith("profiles.profile-c.stable_id_field", value),
        "invalid-schema",
        "profiles.profile-c.stable_id_field",
      );
    });
  }
});

describe("M8: no cross-field check and no upper bound below the safe-integer limit", () => {
  it("SPEC example: pending_stale_after_days: 1 with pending_match_window_days: 30 loads", () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "ingest.pending_stale_after_days", 1);
        setAt(c, "ingest.pending_match_window_days", 30);
      }),
    );
    expect(ingestOf(config).pending_stale_after_days).toBe(1);
    expect(ingestOf(config).pending_match_window_days).toBe(30);
  });

  it("pending_stale_after_days: 1 with a profile override window_days: 30 loads", () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "ingest.pending_stale_after_days", 1);
        setAt(c, "profiles.profile-b.pending_match", { window_days: 30 });
      }),
    );
    expect(profileOf(config, "profile-b").pending_match).toEqual({ window_days: 30 });
  });

  const large: [string, number, number][] = [
    ["100000 days, 1000000000 øre", 100_000, 1_000_000_000],
    ["Number.MAX_SAFE_INTEGER everywhere", Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  ];
  for (const [what, days, ore] of large) {
    it(`large safe integers load unchanged (${what})`, () => {
      const config = valueOf(
        parseEdited((c) => {
          setAt(c, "ingest", {
            pending_match_window_days: days,
            pending_amount_tolerance_ore: ore,
            pending_stale_after_days: days,
          });
          setAt(c, "profiles.profile-b.pending_match", {
            window_days: days,
            amount_tolerance_ore: ore,
          });
        }),
      );
      expect(ingestOf(config)).toEqual({
        pending_match_window_days: days,
        pending_amount_tolerance_ore: ore,
        pending_stale_after_days: days,
      });
      expect(profileOf(config, "profile-b").pending_match).toEqual({
        window_days: days,
        amount_tolerance_ore: ore,
      });
    });
  }
});

describe("M9: problems in the new fields are reported together with the others", () => {
  const brokenThree = (c: JsonObject) => {
    deleteAt(c, "ingest.pending_stale_after_days");
    setAt(c, "profiles.profile-b.pending_match", {});
    deleteAt(c, "profiles.profile-c.stable_id_field");
  };
  const paths = [
    "ingest.pending_stale_after_days",
    "profiles.profile-b.pending_match",
    "profiles.profile-c.stable_id_field",
  ];

  it("missing ingest.pending_stale_after_days, pending_match: {} and a missing stable_id_field → at least three issues, each at its path", () => {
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

describe("M10: no issue message contains a value from the new fields", () => {
  it("distinctive invalid values in every new field never appear in a message", () => {
    const c = validConfig();
    const invalid: [string, Json][] = [
      ["profiles.profile-b.stable_id_field", "zz-distinct-field-zz"], // under pending_has_stable_id: false
      ["ingest.pending_stale_after_days", 987654.5],
      ["ingest.pending_match_window_days", "Win-Qy4kA"],
      ["ingest.pending_amount_tolerance_ore", -7351129],
      ["ingest.Key-Qy4kB", "Unknown-Qy4kC"], // an unknown key inside ingest
      ["profiles.profile-b.pending_match.window_days", 8264391.5],
      ["profiles.profile-b.pending_match.amount_tolerance_ore", "Tol-Qy4kD"],
    ];
    for (const [path, value] of invalid) setAt(c, path, value);
    // A valid distinctive value must not leak into a message about another field either.
    setAt(c, "profiles.profile-c.stable_id_field", "Stable-Qy4kE");

    const issues = issuesOf(parseConfig(c, FILE));
    expect(issues.length).toBeGreaterThanOrEqual(invalid.length);
    const values = [
      "zz-distinct-field-zz",
      "987654.5",
      "987654",
      "Win-Qy4kA",
      "7351129",
      "Unknown-Qy4kC",
      "8264391",
      "Tol-Qy4kD",
      "Stable-Qy4kE",
      "Qy4k",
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

  it("a stable_id_field under pending_has_stable_id: false is reported at its path without its value (the same value under true loads)", () => {
    valueOf(
      parseEdited((c) => {
        setAt(c, "profiles.profile-b.pending_has_stable_id", true);
        setAt(c, "profiles.profile-b.stable_id_field", "zz-distinct-field-zz");
      }),
    );
    const result = parseWith("profiles.profile-b.stable_id_field", "zz-distinct-field-zz");
    expectIssueAt(result, "invalid-schema", "profiles.profile-b.stable_id_field");
    for (const issue of issuesOf(result)) expect(issue.message).not.toContain("zz-distinct");
  });

  it("pending_stale_after_days: 987654.5 is reported at its path without its value", () => {
    const result = parseWith("ingest.pending_stale_after_days", 987654.5);
    expectIssueAt(result, "invalid-schema", "ingest.pending_stale_after_days");
    for (const issue of issuesOf(result)) expect(issue.message).not.toContain("987654");
  });
});

describe("M11: the returned ingest object and each returned pending_match object are frozen", () => {
  it("ingest is frozen; assigning to a field throws (strict mode)", () => {
    const ingest = ingestOf(valueOf(parseConfig(validConfig(), FILE)));
    expect(ingest).toBeDefined();
    expect(Object.isFrozen(ingest)).toBe(true);
    expect(() => {
      (ingest as { pending_stale_after_days: number }).pending_stale_after_days = 1;
    }).toThrow(TypeError);
  });

  it("each pending_match is frozen; assigning to a field throws (strict mode)", () => {
    const config = valueOf(
      parseEdited((c) => {
        setAt(c, "profiles.profile-c.pending_match", { amount_tolerance_ore: 0 });
      }),
    );
    for (const id of ["profile-b", "profile-c"]) {
      const override = profileOf(config, id).pending_match;
      expect(override, `profiles.${id}.pending_match`).toBeDefined();
      expect(Object.isFrozen(override), `profiles.${id}.pending_match`).toBe(true);
      expect(() => {
        (override as { window_days: number }).window_days = 99;
      }).toThrow(TypeError);
    }
  });
});
