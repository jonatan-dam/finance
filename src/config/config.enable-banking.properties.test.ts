// T011 config: property-test invariants for the Enable Banking options
// (src/config/SPEC.md § Invariants › Property-test invariants (T011)).
//
// The T002 generator in config.properties.test.ts runs on the shared fixture, which now carries
// `adapters`, `aspsp` and `balance_type`; the generators here vary those fields and the banks' routes.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { AdaptersConfig, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const BANK_INDEXES = [0, 1] as const;
const PROFILE_IDS = ["profile-b", "profile-c"] as const;
const EB_ADAPTER = "enable-banking";

/** See config.enable-banking.test.ts: the SPEC field `InstanceConfig.adapters`, readable before it is typed. */
const adaptersOf = (config: InstanceConfig): AdaptersConfig =>
  (config as InstanceConfig & { readonly adapters: AdaptersConfig }).adapters;

const isSafeAtLeast = (n: unknown, min: number) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= min;

// ---- Generators of valid values ----

const safeFrom = (min: number) => fc.integer({ min, max: Number.MAX_SAFE_INTEGER });

const hostArb = fc.stringMatching(/^[a-z][a-z0-9]{0,10}(\.[a-z][a-z0-9]{0,10}){0,2}\.[a-z]{2,6}$/);
const urlPathArb = fc.stringMatching(/^(\/[a-z0-9_-]{1,8}){0,3}$/);
const queryArb = fc.option(fc.stringMatching(/^\?[a-z]{1,6}=[a-z0-9]{0,6}$/), { nil: "" });
const portArb = fc.option(
  fc.integer({ min: 1, max: 65535 }).map((p) => `:${String(p)}`),
  { nil: "" },
);

/** A redirect URL the SPEC accepts: https with any host, or http with the host localhost. */
const redirectUrlArb = fc.oneof(
  fc
    .tuple(hostArb, portArb, urlPathArb, queryArb)
    .map(([host, port, path, query]) => `https://${host}${port}${path}${query}`),
  fc
    .tuple(portArb, urlPathArb, queryArb)
    .map(([port, path, query]) => `http://localhost${port}${path}${query}`),
);

const enableBankingArb: fc.Arbitrary<JsonObject> = fc.record({
  redirect_url: redirectUrlArb,
  max_retries: safeFrom(0),
  retry_backoff_ms: safeFrom(0),
  max_pages: safeFrom(1),
  request_timeout_ms: safeFrom(1),
});

const aspspArb: fc.Arbitrary<JsonObject> = fc.record({
  name: fc.string({ minLength: 1, maxLength: 24 }),
  country: fc.stringMatching(/^[A-Z]{2}$/),
});

const balanceTypeArb = fc.string({ minLength: 1, maxLength: 12 });

type BankPlan =
  | { readonly eb: true; readonly aspsp: JsonObject; readonly profile: string }
  | { readonly eb: false; readonly profile: string | null };

const bankPlanArb: fc.Arbitrary<BankPlan> = fc.oneof(
  fc.record({
    eb: fc.constant(true as const),
    aspsp: aspspArb,
    profile: fc.constantFrom<string>(...PROFILE_IDS),
  }),
  fc.record({
    eb: fc.constant(false as const),
    profile: fc.constantFrom<string | null>(null, ...PROFILE_IDS),
  }),
);

/** Applies a bank's route, aspsp and profile to banks[index] of `c`. */
function applyBank(c: JsonObject, index: number, plan: BankPlan): void {
  const bank = getAt(c, `banks[${String(index)}]`) as JsonObject;
  bank.profile = plan.profile;
  if (plan.eb) {
    bank.adapter = EB_ADAPTER;
    bank.aspsp = plan.aspsp;
  } else {
    bank.adapter = "sb1";
    delete bank.aspsp;
  }
}

/**
 * A valid config: each of the two banks is an sb1 or an EB bank. Every profile an EB bank names has a
 * balance_type; other profiles may or may not. `adapters.enable_banking` is present when an EB bank
 * exists; otherwise `adapters` is absent, `{}` or carries a full section.
 */
const validT011Arb = fc
  .record({
    banks: fc.tuple(bankPlanArb, bankPlanArb),
    balanceTypes: fc.tuple(
      fc.option(balanceTypeArb, { nil: undefined }),
      fc.option(balanceTypeArb, { nil: undefined }),
    ),
    requiredBalanceType: balanceTypeArb,
    section: enableBankingArb,
    adaptersForm: fc.constantFrom("absent", "empty", "full"),
  })
  .map((g) => {
    const c = validConfig();
    BANK_INDEXES.forEach((i) => {
      applyBank(c, i, g.banks[i]);
    });
    const namedByEb = new Set(g.banks.filter((b) => b.eb).map((b) => b.profile));
    PROFILE_IDS.forEach((id, i) => {
      const profile = getAt(c, `profiles.${id}`) as JsonObject;
      const given = g.balanceTypes[i] ?? (namedByEb.has(id) ? g.requiredBalanceType : undefined);
      if (given === undefined) delete profile.balance_type;
      else profile.balance_type = given;
    });
    const form = namedByEb.size > 0 ? "full" : g.adaptersForm;
    if (form === "absent") delete c.adapters;
    else if (form === "empty") c.adapters = {};
    else c.adapters = { enable_banking: g.section };
    return c;
  });

// ---- Generators of fuzzed values (valid or not) ----

/** Any value a JSON integer field might hold: in range, zero, negative, fractional, unsafe, or another type. */
const anyNumberish: fc.Arbitrary<Json> = fc.oneof(
  fc.integer({ min: -3, max: 40 }),
  safeFrom(0),
  fc.constantFrom<Json>(2 ** 53, -(2 ** 53), 0.5, 2.5, -1.5, 1e21),
  fc.constantFrom<Json>("5", "0", "", null, true, [], {}, [3]),
);

const anyRedirectUrl: fc.Arbitrary<Json> = fc.oneof(
  redirectUrlArb,
  fc.constantFrom<Json>(
    "http://app.example/cb",
    "/consent/callback",
    "",
    "ftp://app.example/cb",
    "https://app.example/cb#top",
    "https://user:pw@app.example/cb",
    "https://user@app.example/cb",
    42,
    null,
  ),
);

const anySection: fc.Arbitrary<Json> = fc.oneof(
  fc.record(
    {
      redirect_url: anyRedirectUrl,
      max_retries: anyNumberish,
      retry_backoff_ms: anyNumberish,
      max_pages: anyNumberish,
      request_timeout_ms: anyNumberish,
    },
    { requiredKeys: [] },
  ),
  enableBankingArb,
  fc.constantFrom<Json>(null, [], "x", 1),
);

const anyAdapters: fc.Arbitrary<Json | undefined> = fc.oneof(
  fc.constant(undefined),
  fc.constant<Json>({}),
  anySection.map((s): Json => ({ enable_banking: s })),
  fc.constant<Json>({ sb1: {} }),
  fc.constantFrom<Json>(null, [], "x"),
);

const anyAspsp: fc.Arbitrary<Json | undefined> = fc.option(
  fc.oneof(
    aspspArb,
    fc.record(
      {
        name: fc.constantFrom<Json>("", null, 42, "Example Bank"),
        country: fc.constantFrom<Json>("no", "NOR", "N", "", 47, "NO"),
      },
      { requiredKeys: [] },
    ),
    fc.constantFrom<Json>(null, "Example Bank", []),
  ),
  { nil: undefined },
);

const anyBalanceType: fc.Arbitrary<Json | undefined> = fc.option(
  fc.oneof(balanceTypeArb, fc.constantFrom<Json>("", null, 42, ["ITAV"], {})),
  { nil: undefined },
);

/** The valid fixture with fuzzed T011 fields and routes; may be valid or not. */
const fuzzedT011Arb = fc
  .record({
    adapters: fc.tuple(fc.boolean(), fc.boolean()),
    aspsps: fc.tuple(anyAspsp, anyAspsp),
    profiles: fc.tuple(
      fc.constantFrom<string | null>(null, ...PROFILE_IDS),
      fc.constantFrom<string | null>(null, ...PROFILE_IDS),
    ),
    balanceTypes: fc.tuple(anyBalanceType, anyBalanceType),
    adaptersSection: anyAdapters,
  })
  .map((g) => {
    const c = validConfig();
    BANK_INDEXES.forEach((i) => {
      const bank = getAt(c, `banks[${String(i)}]`) as JsonObject;
      bank.adapter = g.adapters[i] ? EB_ADAPTER : "sb1";
      bank.profile = g.profiles[i] ?? null;
      const aspsp = g.aspsps[i];
      if (aspsp === undefined) delete bank.aspsp;
      else bank.aspsp = aspsp;
    });
    PROFILE_IDS.forEach((id, i) => {
      const profile = getAt(c, `profiles.${id}`) as JsonObject;
      const balanceType = g.balanceTypes[i];
      if (balanceType === undefined) delete profile.balance_type;
      else profile.balance_type = balanceType;
    });
    if (g.adaptersSection === undefined) delete c.adapters;
    else c.adapters = g.adaptersSection;
    return c;
  });

/** Fuzzed and valid configs mixed, so the "every ok config" properties see accepted configs too. */
const mixedArb = fc.oneof(fuzzedT011Arb, validT011Arb);

/**
 * Runs `check` on every accepted generated config; a rejected one must carry issues. Fails when no
 * generated config was accepted, so the property cannot pass vacuously.
 */
function assertOnAccepted(check: (value: InstanceConfig, input: JsonObject) => void): void {
  let accepted = 0;
  fc.assert(
    fc.property(mixedArb, (c) => {
      const result = parseConfig(c, FILE);
      if (!result.ok) {
        expect(result.error.issues.length).toBeGreaterThan(0);
        return;
      }
      accepted += 1;
      check(result.value, c);
    }),
  );
  expect(accepted, "no generated config was accepted").toBeGreaterThan(0);
}

// ---- Invariants ----

describe("property: every generated valid config is accepted", () => {
  it("for any mix of sb1 and EB banks with the required aspsp, profile, balance_type and adapters", () => {
    fc.assert(
      fc.property(validT011Arb, (c) => {
        valueOf(parseConfig(c, FILE));
      }),
    );
  });
});

describe("property: in every ok config, aspsp is present exactly on EB banks; each EB bank names a profile with balance_type; adapters.enable_banking is present when an EB bank exists", () => {
  it("for fuzzed routes, aspsp, profiles, balance_type and adapters", () => {
    assertOnAccepted((value) => {
      let ebBanks = 0;
      value.banks.forEach((bank, i) => {
        const isEb = bank.adapter === EB_ADAPTER;
        expect(Object.keys(bank).includes("aspsp"), `banks[${String(i)}].aspsp`).toBe(isEb);
        if (!isEb) return;
        ebBanks += 1;
        expect(bank.profile, `banks[${String(i)}].profile`).not.toBeNull();
        const profile = value.profiles[bank.profile ?? ""];
        expect(profile, `banks[${String(i)}] names a missing profile`).toBeDefined();
        expect(typeof profile?.balance_type, `profiles.${String(bank.profile)}.balance_type`).toBe(
          "string",
        );
        expect(profile?.balance_type).not.toBe("");
        expect(bank.aspsp?.name).not.toBe("");
        expect(bank.aspsp?.country).toMatch(/^[A-Z]{2}$/);
      });
      if (ebBanks > 0) expect(adaptersOf(value).enable_banking).toBeDefined();
    });
  });
});

describe("property: in every ok config, adapters is present, and the four integers of a present adapters.enable_banking are in range", () => {
  it("for fuzzed adapters sections", () => {
    assertOnAccepted((value) => {
      expect(Object.keys(value)).toContain("adapters");
      const adapters = adaptersOf(value);
      expect(typeof adapters).toBe("object");
      expect(adapters).not.toBeNull();
      const section = adapters.enable_banking;
      if (section === undefined) return;
      expect(isSafeAtLeast(section.max_retries, 0), "max_retries").toBe(true);
      expect(isSafeAtLeast(section.retry_backoff_ms, 0), "retry_backoff_ms").toBe(true);
      expect(isSafeAtLeast(section.max_pages, 1), "max_pages").toBe(true);
      expect(isSafeAtLeast(section.request_timeout_ms, 1), "request_timeout_ms").toBe(true);
    });
  });

  it("an ok result returns adapters ({} when absent), each aspsp and each balance_type exactly as given", () => {
    assertOnAccepted((value, input) => {
      expect(adaptersOf(value)).toEqual(input.adapters ?? {});
      value.banks.forEach((bank, i) => {
        expect(bank.aspsp, `banks[${String(i)}].aspsp`).toEqual(
          (getAt(input, `banks[${String(i)}]`) as JsonObject).aspsp,
        );
      });
      for (const id of PROFILE_IDS) {
        expect(value.profiles[id]?.balance_type, `profiles.${id}.balance_type`).toBe(
          (getAt(input, `profiles.${id}`) as JsonObject).balance_type,
        );
      }
    });
  });
});

describe("property: removing adapters.enable_banking from a valid config keeps it valid exactly when no bank is an EB bank", () => {
  it("valid after removal iff no EB bank; otherwise an invalid-schema issue at adapters.enable_banking", () => {
    fc.assert(
      fc.property(validT011Arb, (c) => {
        valueOf(parseConfig(c, FILE)); // the generated config is valid before the removal
        const hasEb = (c.banks as JsonObject[]).some((b) => b.adapter === EB_ADAPTER);
        const adapters = c.adapters as JsonObject | undefined;
        if (adapters !== undefined) delete adapters.enable_banking;
        const result = parseConfig(c, FILE);
        expect(result.ok).toBe(!hasEb);
        if (hasEb) expectIssueAt(result, "invalid-schema", "adapters.enable_banking");
      }),
    );
  });
});

describe("property: switching any sb1 bank of a valid config to enable-banking, nothing else changed, makes it invalid", () => {
  it("with an invalid-schema issue at that bank's aspsp", () => {
    fc.assert(
      fc.property(validT011Arb, fc.constantFrom(...BANK_INDEXES), (c, index) => {
        const path = `banks[${String(index)}]`;
        fc.pre((getAt(c, path) as JsonObject).adapter === "sb1");
        valueOf(parseConfig(c, FILE)); // the generated config is valid before the switch
        setAt(c, `${path}.adapter`, EB_ADAPTER);
        expectIssueAt(parseConfig(c, FILE), "invalid-schema", `${path}.aspsp`);
      }),
    );
  });
});
