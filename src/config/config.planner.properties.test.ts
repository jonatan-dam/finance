// T014 config: property-test invariants for the planner options
// (src/config/SPEC.md § Invariants › Property-test invariants (T014)).
//
// The T002 generator in config.properties.test.ts runs on the shared fixture, which now carries
// `planner` and `planner_web`; the generators here vary those two sections.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { deleteAt, type Json, type JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { Rate } from "../core/index.js";
import { compareRates, parsePercent, rateEquals } from "../core/index.js";
import type { InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

/** Defaults the SPEC states for the optional fields (§ Validation rules, Planner options). */
const DEFAULTS = {
  planner: { past_spending_months: 6 },
  planner_web: { port: 8790, allowed_hosts: [], session_idle_minutes: 30, cookie_secure: false },
} as const;

function percent(s: string): Rate {
  const r = parsePercent(s);
  if (!r.ok) throw new Error(`test bug: parsePercent("${s}") failed`);
  return r.value;
}
const ZERO_PERCENT = percent("0");
const HUNDRED_PERCENT = percent("100");

// ---- The host grammar of § Validation rules, as a test oracle ----

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4_PART = /^(0|[1-9][0-9]{0,2})$/;
const PORT = /^[1-9][0-9]{0,4}$/;

/** True when `entry` is `host` or `host:port` by the SPEC grammar (DNS name or IPv4, port 1–65535). */
function isHostEntry(entry: string): boolean {
  const colon = entry.indexOf(":");
  const host = colon === -1 ? entry : entry.slice(0, colon);
  if (colon !== -1) {
    const port = entry.slice(colon + 1);
    if (!PORT.test(port) || Number(port) > 65535) return false;
  }
  if (host.length === 0 || host.length > 253) return false;
  const labels = host.split(".");
  if (!labels.every((l) => LABEL.test(l))) return false;
  if (labels.every((l) => /^[0-9]+$/.test(l))) {
    return labels.length === 4 && labels.every((l) => IPV4_PART.test(l) && Number(l) <= 255);
  }
  return true;
}

// ---- Generators of valid values ----

const safeFrom = (min: number) => fc.integer({ min, max: Number.MAX_SAFE_INTEGER });

/** A percent string between 0 and 100 inclusive, in the decimal syntax of core `parsePercent`. */
const percentStringArb = fc.oneof(
  fc.stringMatching(/^(0|[1-9][0-9]?)(\.[0-9]{1,4})?$/),
  fc.constantFrom("0", "100", "100.0", "99.9999", "0.0001"),
);

const savingsArb: fc.Arbitrary<JsonObject> = fc.oneof(
  safeFrom(0).map((monthly_ore): JsonObject => ({ kind: "amount", monthly_ore })),
  percentStringArb.map((p): JsonObject => ({ kind: "percent", percent: p })),
);

const labelArb = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,8}[a-z0-9])?$/);
/** A DNS name whose last label starts with a letter, so it is never all digits. */
const dnsNameArb = fc
  .tuple(
    fc.array(labelArb, { maxLength: 3 }),
    fc.stringMatching(/^[a-z]([a-z0-9-]{0,8}[a-z0-9])?$/),
  )
  .map(([labels, last]) => [...labels, last].join("."));
/** IPv4 addresses from the documentation range 192.0.2.0/24 only. */
const ipv4Arb = fc.integer({ min: 0, max: 255 }).map((n) => `192.0.2.${String(n)}`);
const hostEntryArb = fc
  .tuple(
    fc.oneof(dnsNameArb, ipv4Arb),
    fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined }),
  )
  .map(([host, port]) => (port === undefined ? host : `${host}:${String(port)}`));
const allowedHostsArb = fc.uniqueArray(hostEntryArb, { maxLength: 4 });

const secretRefArb = fc.stringMatching(/^secret:[a-z0-9][a-z0-9-]{0,15}$/);

/** A valid planner section; `past_spending_months` may be absent. */
const plannerArb: fc.Arbitrary<JsonObject> = fc.record(
  { savings: savingsArb, past_spending_months: safeFrom(1) },
  { requiredKeys: ["savings"] },
);

/** A valid planner_web section; every field but `baseline_path_ref` may be absent. */
const plannerWebArb: fc.Arbitrary<JsonObject> = fc.record(
  {
    port: fc.integer({ min: 1024, max: 65535 }),
    allowed_hosts: allowedHostsArb,
    session_idle_minutes: fc.integer({ min: 1, max: 1440 }),
    cookie_secure: fc.boolean(),
    baseline_path_ref: secretRefArb,
  },
  { requiredKeys: ["baseline_path_ref"] },
);

/** Places the sections on the fixture; `undefined` removes the key. */
function withSections(planner: Json | undefined, web: Json | undefined): JsonObject {
  const c = validConfig();
  if (planner === undefined) delete c.planner;
  else c.planner = planner;
  if (web === undefined) delete c.planner_web;
  else c.planner_web = web;
  return c;
}

/** A valid config: neither section, planner only, or both. */
const validT014Arb: fc.Arbitrary<JsonObject> = fc.oneof(
  fc.constant(undefined).map(() => withSections(undefined, undefined)),
  plannerArb.map((p) => withSections(p, undefined)),
  fc.tuple(plannerArb, plannerWebArb).map(([p, w]) => withSections(p, w)),
);

/** A valid page config whose allowed_hosts has at least one entry with a letter. */
const pageWithLetterHostArb: fc.Arbitrary<JsonObject> = fc
  .tuple(plannerArb, plannerWebArb, fc.uniqueArray(hostEntryArb, { minLength: 1, maxLength: 4 }))
  .filter(([, , hosts]) => hosts.some((h) => /[a-z]/.test(h)))
  .map(([p, w, hosts]) => withSections(p, { ...w, allowed_hosts: hosts }));

// ---- Generators of fuzzed values (valid or not) ----

const anyNumberish: fc.Arbitrary<Json> = fc.oneof(
  fc.integer({ min: -3, max: 70000 }),
  safeFrom(0),
  fc.constantFrom<Json>(2 ** 53, -(2 ** 53), 0.5, 2.5, -1.5, 1e21, 1023, 1024, 1440, 1441, 65536),
  fc.constantFrom<Json>("5", "0", "", null, true, [], {}, [3]),
);

const anyPercent: fc.Arbitrary<Json> = fc.oneof(
  percentStringArb,
  fc.constantFrom<Json>("100.01", "150", "-1", "", "abc", "1e2", 10, null, ["10"]),
);

const anySavings: fc.Arbitrary<Json> = fc.oneof(
  savingsArb,
  fc.record(
    {
      kind: fc.constantFrom<Json>("amount", "percent", "fixed", null, 1),
      monthly_ore: anyNumberish,
      percent: anyPercent,
    },
    { requiredKeys: [] },
  ),
  fc.constantFrom<Json>(null, "10", 10, []),
);

const anyHostEntry: fc.Arbitrary<Json> = fc.oneof(
  hostEntryArb,
  fc.constantFrom<Json>(
    "",
    "Planner.example",
    "https://planner.example",
    "planner.example/",
    "planner.example:0",
    "planner.example:080",
    "[::1]",
    "-bad.example",
    "a..example",
    "planner.example.",
    "192.0.2.256",
    "192.0.2.010",
    "192.0.2",
    42,
    null,
  ),
);

const anyPlanner: fc.Arbitrary<Json | undefined> = fc.oneof(
  fc.constant(undefined),
  plannerArb,
  fc.record(
    { savings: anySavings, past_spending_months: anyNumberish, extra: fc.constant<Json>(1) },
    { requiredKeys: [] },
  ),
  fc.constantFrom<Json>(null, [], "x"),
);

const anyPlannerWeb: fc.Arbitrary<Json | undefined> = fc.oneof(
  fc.constant(undefined),
  plannerWebArb,
  fc.record(
    {
      port: anyNumberish,
      allowed_hosts: fc.oneof(
        fc.array(anyHostEntry, { maxLength: 4 }),
        fc.constantFrom<Json>("planner.example", null, ["a.example", "a.example"]),
      ),
      session_idle_minutes: anyNumberish,
      cookie_secure: fc.constantFrom<Json>(true, false, "true", 1, null),
      baseline_path_ref: fc.oneof(
        secretRefArb,
        fc.constantFrom<Json>("abc123token", "secret:", "secret:Upper", 42, null),
      ),
    },
    { requiredKeys: [] },
  ),
  fc.constantFrom<Json>(null, [], "x"),
);

const fuzzedT014Arb: fc.Arbitrary<JsonObject> = fc
  .tuple(anyPlanner, anyPlannerWeb)
  .map(([p, w]) => withSections(p, w));

/** Fuzzed and valid configs mixed, so the "every ok config" properties see accepted configs too. */
const mixedArb = fc.oneof(fuzzedT014Arb, validT014Arb);

/**
 * Runs `check` on every accepted generated config; a rejected one must carry issues. Fails when no
 * accepted config carries `section`, so the property cannot pass vacuously on configs without it.
 */
function assertOnAccepted(
  section: "planner" | "planner_web",
  check: (value: InstanceConfig, input: JsonObject) => void,
): void {
  let acceptedWithSection = 0;
  fc.assert(
    fc.property(mixedArb, (c) => {
      const result = parseConfig(c, FILE);
      if (!result.ok) {
        expect(result.error.issues.length).toBeGreaterThan(0);
        return;
      }
      if (result.value[section] !== undefined) acceptedWithSection += 1;
      check(result.value, c);
    }),
  );
  expect(acceptedWithSection, `no accepted config carried ${section}`).toBeGreaterThan(0);
}

// ---- Self-test of the oracle and generators (pure test code; passes without the implementation) ----

describe("self-test: the host-grammar oracle agrees with SPEC PL9, and the generators produce valid values", () => {
  it("isHostEntry accepts the PL9 accepted entries and rejects the PL9 rejected strings", () => {
    const accepted = [
      "planner.example",
      "planner.example:8443",
      "localhost",
      "192.0.2.10",
      "192.0.2.10:8790",
      "a-b.example",
      "planner.example:1",
      "planner.example:65535",
      `${"a".repeat(63)}.example`,
    ];
    const rejected = [
      "",
      "Planner.example",
      "https://planner.example",
      "planner.example/",
      "planner.example?x=1",
      "planner.example#x",
      "user@planner.example",
      " planner.example",
      "planner.example:",
      "planner.example:0",
      "planner.example:65536",
      "planner.example:080",
      "[::1]",
      "[fd00::1]:8790",
      "-bad.example",
      "bad-.example",
      "a..example",
      "planner.example.",
      `${"a".repeat(64)}.example`,
      ["a".repeat(63), "b".repeat(63), "c".repeat(63), "d".repeat(62)].join("."),
      "192.0.2.256",
      "192.0.2.010",
      "192.0.2",
    ];
    for (const e of accepted) expect(isHostEntry(e), JSON.stringify(e)).toBe(true);
    for (const e of rejected) expect(isHostEntry(e), JSON.stringify(e)).toBe(false);
  });

  it("every generated allowed_hosts entry satisfies the oracle", () => {
    fc.assert(
      fc.property(hostEntryArb, (e) => {
        expect(isHostEntry(e)).toBe(true);
      }),
    );
  });

  it("every generated savings percent parses with parsePercent and lies in 0–100", () => {
    fc.assert(
      fc.property(percentStringArb, (s) => {
        const r = percent(s);
        expect(compareRates(r, ZERO_PERCENT)).toBeGreaterThanOrEqual(0);
        expect(compareRates(r, HUNDRED_PERCENT)).toBeLessThanOrEqual(0);
      }),
    );
  });
});

// ---- Invariants ----

describe("property: every generated valid config is accepted, with the sections returned as given plus defaults", () => {
  it("for neither section, planner only, or both, with any defaulted field present or absent", () => {
    fc.assert(
      fc.property(validT014Arb, (c) => {
        const value = valueOf(parseConfig(c, FILE));
        const planner = c.planner as JsonObject | undefined;
        const web = c.planner_web as JsonObject | undefined;
        expect(Object.keys(value).includes("planner")).toBe(planner !== undefined);
        expect(Object.keys(value).includes("planner_web")).toBe(web !== undefined);
        if (planner !== undefined) {
          const returned = value.planner;
          expect(returned?.past_spending_months).toBe(
            planner.past_spending_months ?? DEFAULTS.planner.past_spending_months,
          );
          const savings = planner.savings as JsonObject;
          if (savings.kind === "amount") expect(returned?.savings).toEqual(savings);
          else {
            expect(returned?.savings.kind).toBe("percent");
            const p = returned?.savings.kind === "percent" ? returned.savings.percent : undefined;
            expect(p !== undefined && rateEquals(p, percent(savings.percent as string))).toBe(true);
          }
        }
        if (web !== undefined) {
          expect(value.planner_web).toEqual({ ...DEFAULTS.planner_web, ...web });
        }
      }),
    );
  });
});

describe("property: in every ok config, planner is present whenever planner_web is present", () => {
  it("for fuzzed planner and planner_web sections", () => {
    assertOnAccepted("planner_web", (value) => {
      if (value.planner_web !== undefined) expect(value.planner).toBeDefined();
    });
  });
});

describe("property: in every ok config with planner, savings carries exactly the field of its kind, percent is 0–100 and past_spending_months a safe integer ≥ 1", () => {
  it("for fuzzed planner sections", () => {
    assertOnAccepted("planner", (value) => {
      const planner = value.planner;
      if (planner === undefined) return;
      const savings = planner.savings;
      if (savings.kind === "amount") {
        expect(Object.keys(savings).sort()).toEqual(["kind", "monthly_ore"]);
        expect(Number.isSafeInteger(savings.monthly_ore)).toBe(true);
        expect(savings.monthly_ore).toBeGreaterThanOrEqual(0);
      } else {
        expect(savings.kind).toBe("percent");
        expect(Object.keys(savings).sort()).toEqual(["kind", "percent"]);
        expect(compareRates(savings.percent, ZERO_PERCENT)).toBeGreaterThanOrEqual(0);
        expect(compareRates(savings.percent, HUNDRED_PERCENT)).toBeLessThanOrEqual(0);
      }
      expect(Number.isSafeInteger(planner.past_spending_months)).toBe(true);
      expect(planner.past_spending_months).toBeGreaterThanOrEqual(1);
    });
  });
});

describe("property: in every ok config with planner_web, all five fields are present and in range, and allowed_hosts follows the host grammar without repeats", () => {
  it("for fuzzed planner_web sections", () => {
    assertOnAccepted("planner_web", (value) => {
      const web = value.planner_web;
      if (web === undefined) return;
      expect(Object.keys(web).sort()).toEqual([
        "allowed_hosts",
        "baseline_path_ref",
        "cookie_secure",
        "port",
        "session_idle_minutes",
      ]);
      expect(Number.isInteger(web.port)).toBe(true);
      expect(web.port).toBeGreaterThanOrEqual(1024);
      expect(web.port).toBeLessThanOrEqual(65535);
      expect(Number.isInteger(web.session_idle_minutes)).toBe(true);
      expect(web.session_idle_minutes).toBeGreaterThanOrEqual(1);
      expect(web.session_idle_minutes).toBeLessThanOrEqual(1440);
      expect(typeof web.cookie_secure).toBe("boolean");
      expect(web.baseline_path_ref).toMatch(/^secret:[a-z0-9][a-z0-9-]*$/);
      expect(new Set(web.allowed_hosts).size).toBe(web.allowed_hosts.length);
      for (const entry of web.allowed_hosts) {
        expect(isHostEntry(entry), `allowed_hosts entry ${JSON.stringify(entry)}`).toBe(true);
      }
    });
  });
});

describe("property: removing planner_web keeps a valid config valid; removing planner keeps it valid exactly when planner_web is absent", () => {
  it("removing planner_web from a valid config keeps it valid", () => {
    fc.assert(
      fc.property(validT014Arb, (c) => {
        valueOf(parseConfig(c, FILE));
        delete c.planner_web;
        valueOf(parseConfig(c, FILE));
      }),
    );
  });

  it("removing planner is valid iff planner_web is absent; otherwise an invalid-schema issue at planner", () => {
    fc.assert(
      fc.property(validT014Arb, (c) => {
        valueOf(parseConfig(c, FILE));
        const hasWeb = c.planner_web !== undefined;
        delete c.planner;
        const result = parseConfig(c, FILE);
        expect(result.ok).toBe(!hasWeb);
        if (hasWeb) expectIssueAt(result, "invalid-schema", "planner");
      }),
    );
  });
});

describe("property: removing any defaulted field gives the same returned config, except that field equals its default", () => {
  const fields: ["planner" | "planner_web", string][] = [
    ["planner", "past_spending_months"],
    ["planner_web", "port"],
    ["planner_web", "allowed_hosts"],
    ["planner_web", "session_idle_minutes"],
    ["planner_web", "cookie_secure"],
  ];
  for (const [section, field] of fields) {
    it(`${section}.${field}`, () => {
      const pageArb = fc.tuple(plannerArb, plannerWebArb).map(([p, w]) => withSections(p, w));
      fc.assert(
        fc.property(pageArb, (c) => {
          const before = valueOf(parseConfig(c, FILE));
          deleteAt(c, `${section}.${field}`);
          const after = valueOf(parseConfig(c, FILE));
          const defaults: Record<string, unknown> = DEFAULTS[section];
          expect(after).toEqual({
            ...before,
            [section]: { ...before[section], [field]: defaults[field] },
          });
        }),
      );
    });
  }
});

describe("property: upper-casing any letter of an allowed_hosts entry makes a valid config invalid", () => {
  it("with an invalid-schema issue at that entry", () => {
    fc.assert(
      fc.property(pageWithLetterHostArb, fc.nat(), fc.nat(), (c, pickEntry, pickLetter) => {
        valueOf(parseConfig(c, FILE)); // valid before the change
        const hosts = (c.planner_web as JsonObject).allowed_hosts as string[];
        const withLetter = hosts.flatMap((h, i) => (/[a-z]/.test(h) ? [i] : []));
        const index = withLetter[pickEntry % withLetter.length] ?? 0;
        const entry = hosts[index] ?? "";
        const letters = Array.from(entry).flatMap((ch, i) => (/[a-z]/.test(ch) ? [i] : []));
        const at = letters[pickLetter % letters.length] ?? 0;
        hosts[index] = entry.slice(0, at) + entry.charAt(at).toUpperCase() + entry.slice(at + 1);
        expectIssueAt(
          parseConfig(c, FILE),
          "invalid-schema",
          `planner_web.allowed_hosts[${String(index)}]`,
        );
      }),
    );
  });
});
