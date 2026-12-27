// T002 config: property-test invariants (src/config/SPEC.md § Invariants › Property-test invariants):
// parseConfig never throws; valid configs round-trip through JSON; any unknown key makes a config invalid.
// T010: the generator also covers `ingest`, `pending_match` and `stable_id_field` (SPEC § Property-test
// invariants (T010)); the T010 invariants themselves are in config.ingest-matching.properties.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getAt,
  type Json,
  type JsonObject,
  leafPaths,
  objectPaths,
  setAt,
} from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";

describe("property: parseConfig never throws; it is ok or has a non-empty issues list", () => {
  const check = (input: unknown) => {
    const result = parseConfig(input, FILE);
    if (!result.ok) expect(result.error.issues.length).toBeGreaterThan(0);
  };

  it("for any JSON value", () => {
    fc.assert(fc.property(fc.jsonValue(), check));
  });

  it("for the valid config with any one leaf replaced by any JSON value", () => {
    const leaves = leafPaths(validConfig());
    fc.assert(
      fc.property(fc.constantFrom(...leaves), fc.jsonValue(), (path, value) => {
        check(setAt(validConfig(), path, value as Json));
      }),
    );
  });

  it("for the valid config with any one object replaced by any JSON value", () => {
    const objects = objectPaths(validConfig()).filter((p) => p !== "");
    fc.assert(
      fc.property(fc.constantFrom(...objects), fc.jsonValue(), (path, value) => {
        check(setAt(validConfig(), path, value as Json));
      }),
    );
  });

  it("for non-JSON JavaScript values a caller might pass by mistake", () => {
    for (const input of [
      undefined,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -0,
      Symbol("x"),
      () => 1,
      new Date(0),
      10n,
    ]) {
      check(input);
    }
  });
});

// ---- Generated valid configs ----

const pad = (n: number) => String(n).padStart(2, "0");
const timeArb = fc.integer({ min: 0, max: 24 * 60 - 1 });
const timesArb = fc
  .uniqueArray(timeArb, { minLength: 1, maxLength: 6 })
  .map((ms) =>
    [...ms].sort((a, b) => a - b).map((m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`),
  );
const rateArb = fc
  .tuple(
    fc.integer({ min: 0, max: 99 }),
    fc.option(fc.stringMatching(/^[0-9]{1,4}$/), { nil: undefined }),
  )
  .map(([i, f]) => (f === undefined ? String(i) : `${String(i)}.${f}`));
const positiveMoney = fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER });
const money = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });
// T010: day counts have no upper bound beyond the safe-integer limit.
const days = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });
/** A non-empty pending_match override (T010). */
const pendingMatchArb = fc
  .record({ window_days: days, amount_tolerance_ore: money }, { requiredKeys: [] })
  .filter((o) => Object.keys(o).length > 0);
const fieldNameArb = fc.stringMatching(/^[a-z][a-z0-9_]{0,23}$/);

/** A valid config built from the fixture with generated values in every varying field. */
const validConfigArb = fc
  .record({
    principal: positiveMoney,
    monthly: positiveMoney,
    fees: fc.option(money, { nil: undefined }),
    loanRate: rateArb,
    holiday: rateArb,
    percentMethod: fc.option(rateArb, { nil: undefined }),
    interest: fc.option(money, { nil: null }),
    tolerance: money,
    gap: money,
    times: timesArb,
    warn: fc.uniqueArray(fc.integer({ min: 1, max: 365 }), { minLength: 1, maxLength: 4 }),
    paymentDay: fc.integer({ min: 1, max: 31 }),
    term: fc.integer({ min: 1, max: 600 }),
    year: fc.integer({ min: 2000, max: 2100 }),
    consent: fc.integer({ min: 1, max: 1000 }),
    // T010 fields
    window: days,
    ingestTolerance: money,
    stale: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
    matchB: fc.option(pendingMatchArb, { nil: undefined }),
    matchC: fc.option(pendingMatchArb, { nil: undefined }),
    stableIdB: fc.option(fieldNameArb, { nil: undefined }),
    stableIdC: fieldNameArb,
  })
  .map((g) => {
    const c = validConfig();
    setAt(c, "loans[0].principal_ore", g.principal);
    setAt(c, "loans[0].term_months", g.term);
    setAt(c, "loans[0].payment_day", g.paymentDay);
    setAt(c, "loans[0].rate.value", g.loanRate);
    setAt(c, "loans[1].monthly_payment_ore", g.monthly);
    if (g.fees === undefined) delete (getAt(c, "loans[1]") as JsonObject).fees_per_payment_ore;
    else setAt(c, "loans[1].fees_per_payment_ore", g.fees);
    setAt(c, "tax.holiday_pay_rate", g.holiday);
    setAt(c, "tax.income_year", g.year);
    if (g.percentMethod !== undefined) {
      setAt(c, "tax.withholding", "percent");
      delete (getAt(c, "tax") as JsonObject).table_number;
      setAt(c, "tax.withholding_percent", g.percentMethod);
    }
    setAt(c, "tax.expected_interest_ore", g.interest);
    setAt(c, "alerts.balance_mismatch_tolerance_ore", g.tolerance);
    setAt(c, "alerts.tax_card_gap_ore", g.gap);
    setAt(c, "alerts.consent_warn_days", g.warn);
    setAt(c, "sync.times", g.times);
    setAt(c, "profiles.profile-b.consent_days", g.consent);
    // T010: ingest, pending_match (absent or one/both fields) and stable_id_field (iff the flag).
    setAt(c, "ingest", {
      pending_match_window_days: g.window,
      pending_amount_tolerance_ore: g.ingestTolerance,
      pending_stale_after_days: g.stale,
    });
    for (const [id, match] of [
      ["profile-b", g.matchB],
      ["profile-c", g.matchC],
    ] as const) {
      const profile = getAt(c, `profiles.${id}`) as JsonObject;
      if (match === undefined) delete profile.pending_match;
      else profile.pending_match = { ...match };
    }
    const profileB = getAt(c, "profiles.profile-b") as JsonObject;
    profileB.pending_has_stable_id = g.stableIdB !== undefined;
    if (g.stableIdB === undefined) delete profileB.stable_id_field;
    else profileB.stable_id_field = g.stableIdB;
    setAt(c, "profiles.profile-c.stable_id_field", g.stableIdC);
    return c;
  });

/**
 * JSON form of a parsed config: money stays an integer, and each Rate field is written back as the
 * decimal string it was parsed from (`input`), as the SPEC's round-trip invariant describes.
 */
function reserialise(value: InstanceConfig, input: JsonObject): Json {
  // Rate is opaque and may hold non-JSON parts (e.g. bigint); those fields are overwritten below.
  const json = JSON.parse(
    JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v)),
  ) as JsonObject;
  const rateFields = [
    "tax.holiday_pay_rate",
    "tax.withholding_percent",
    "loans[0].rate.value",
    "planner.savings.percent", // T014: a Rate when savings.kind is "percent"
  ];
  for (const path of rateFields) {
    let original: Json;
    try {
      original = getAt(input, path);
    } catch {
      continue; // field absent in this config
    }
    setAt(json, path, original);
  }
  return json;
}

describe("property: valid configs are accepted and round-trip through JSON", () => {
  it("every generated valid config is accepted", () => {
    fc.assert(
      fc.property(validConfigArb, (c) => {
        valueOf(parseConfig(c, FILE));
      }),
    );
  });

  it("re-serialising the returned value (money as integers, rates as the original strings) and parsing again gives an equal config", () => {
    fc.assert(
      fc.property(validConfigArb, (c) => {
        const first = valueOf(parseConfig(c, FILE));
        const second = valueOf(parseConfig(reserialise(first, c), FILE));
        expect(second).toEqual(first);
      }),
    );
  });

  it("money fields come back as the same safe integers", () => {
    fc.assert(
      fc.property(validConfigArb, (c) => {
        const v = valueOf(parseConfig(c, FILE));
        expect(v.loans[0]?.principal_ore).toBe(getAt(c, "loans[0].principal_ore"));
        expect(v.loans[1]?.monthly_payment_ore).toBe(getAt(c, "loans[1].monthly_payment_ore"));
        expect(v.alerts.tax_card_gap_ore).toBe(getAt(c, "alerts.tax_card_gap_ore"));
        expect(v.tax.expected_interest_ore).toBe(getAt(c, "tax.expected_interest_ore"));
      }),
    );
  });
});

describe("property: adding any unknown key to any object in a valid config makes it invalid", () => {
  const objects = objectPaths(validConfig());
  const keyArb = fc.stringMatching(/^[a-z][a-z0-9_]{0,11}$/);

  it("an invalid-schema issue at the new key's path", () => {
    fc.assert(
      fc.property(fc.constantFrom(...objects), keyArb, fc.jsonValue(), (objPath, key, value) => {
        const c = validConfig();
        const target = getAt(c, objPath) as JsonObject;
        fc.pre(!(key in target));
        target[key] = value as Json;
        const result = parseConfig(c, FILE);
        expect(result.ok).toBe(false);
        if (result.ok) return;
        const keyPath = objPath === "" ? key : `${objPath}.${key}`;
        // In the `profiles` map a new key is a new (invalid) profile, so its issues may sit below it.
        const within = (p: string) =>
          p === keyPath || p.startsWith(`${keyPath}.`) || p.startsWith(`${keyPath}[`);
        expect(result.error.issues.some((i) => i.kind === "invalid-schema" && within(i.path))).toBe(
          true,
        );
      }),
    );
  });
});
