// T010 config: property-test invariants for the ingest matching options
// (src/config/SPEC.md § Invariants › Property-test invariants (T010)).
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectIssueAt, validConfig, valueOf } from "../../tests/helpers/config.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { getAt, type Json, type JsonObject, setAt } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
import type { IngestConfig, InstanceConfig } from "./index.js";
import { parseConfig } from "./index.js";

const FILE = "/synthetic/instance.json";
const PROFILE_IDS = ["profile-b", "profile-c"] as const;

/** See config.ingest-matching.test.ts: the SPEC field `InstanceConfig.ingest`, readable before it is typed. */
const ingestOf = (config: InstanceConfig): IngestConfig =>
  (config as InstanceConfig & { readonly ingest: IngestConfig }).ingest;

const isSafeNonNegative = (n: unknown) =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

// ---- Generators ----

/** Any value a JSON number field might hold: in range, negative, fractional, unsafe, or another type. */
const anyNumberish: fc.Arbitrary<Json> = fc.oneof(
  fc.integer({ min: -3, max: 40 }),
  fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
  fc.constantFrom(2 ** 53, 2 ** 53 + 2, -(2 ** 53), 0.5, 2.5, -1.5, 1e21),
  fc.constantFrom<Json>("5", "0", "", null, true, [], {}, [3]),
);

/** A stable_id_field value: absent, a plausible name, or something invalid. */
const anyStableId = fc.option(
  fc.oneof(
    fc.stringMatching(/^[a-z][a-z0-9_]{0,15}$/),
    fc.constantFrom<Json>("", null, 0, 7, ["entry_reference"], {}, true),
  ),
  { nil: undefined },
);

/** A pending_match value: absent, empty, partial, full, with junk keys, or not an object. */
const anyPendingMatch: fc.Arbitrary<Json | undefined> = fc.option(
  fc.oneof(
    fc.record(
      { window_days: anyNumberish, amount_tolerance_ore: anyNumberish },
      { requiredKeys: [] },
    ),
    fc.constant<Json>({ window_days: 1, extra: 1 }),
    fc.constantFrom<Json>(null, [], 3, "x"),
  ),
  { nil: undefined },
);

/** The valid fixture with fuzzed T010 fields on both profiles and in ingest; may be valid or not. */
const fuzzedConfigArb = fc
  .record({
    window: anyNumberish,
    tolerance: anyNumberish,
    stale: anyNumberish,
    flags: fc.tuple(fc.boolean(), fc.boolean()),
    stableIds: fc.tuple(anyStableId, anyStableId),
    matches: fc.tuple(anyPendingMatch, anyPendingMatch),
  })
  .map((g) => {
    const c = validConfig();
    setAt(c, "ingest", {
      pending_match_window_days: g.window,
      pending_amount_tolerance_ore: g.tolerance,
      pending_stale_after_days: g.stale,
    });
    PROFILE_IDS.forEach((id, i) => {
      const profile = getAt(c, `profiles.${id}`) as JsonObject;
      profile.pending_has_stable_id = g.flags[i] ?? false;
      const stableId = g.stableIds[i];
      if (stableId === undefined) delete profile.stable_id_field;
      else profile.stable_id_field = stableId;
      const match = g.matches[i];
      if (match === undefined) delete profile.pending_match;
      else profile.pending_match = match;
    });
    return c;
  });

/** A valid config with generated T010 values (the stable-id branch on both sides). */
const validT010Arb = fc
  .record({
    window: fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
    tolerance: fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }),
    stale: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }),
    stableIdB: fc.option(fc.stringMatching(/^[a-z][a-z0-9_]{0,15}$/), { nil: undefined }),
    overrideWindow: fc.option(fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }), {
      nil: undefined,
    }),
  })
  .map((g) => {
    const c = validConfig();
    setAt(c, "ingest", {
      pending_match_window_days: g.window,
      pending_amount_tolerance_ore: g.tolerance,
      pending_stale_after_days: g.stale,
    });
    const profileB = getAt(c, "profiles.profile-b") as JsonObject;
    profileB.pending_has_stable_id = g.stableIdB !== undefined;
    if (g.stableIdB !== undefined) profileB.stable_id_field = g.stableIdB;
    if (g.overrideWindow === undefined) delete profileB.pending_match;
    else profileB.pending_match = { window_days: g.overrideWindow };
    return c;
  });

/** Fuzzed and valid configs mixed, so the "every ok config" properties see accepted configs too. */
const mixedArb = fc.oneof(fuzzedConfigArb, validT010Arb);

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

describe("property: in every ok config, a profile has stable_id_field exactly when pending_has_stable_id is true", () => {
  it("for fuzzed flags and stable_id_field values", () => {
    assertOnAccepted((value) => {
      for (const [id, profile] of Object.entries(value.profiles)) {
        const has = Object.keys(profile).includes("stable_id_field");
        expect(has, `profiles.${id}`).toBe(profile.pending_has_stable_id);
        if (has) {
          expect(typeof profile.stable_id_field).toBe("string");
          expect(profile.stable_id_field).not.toBe("");
        }
      }
    });
  });
});

describe("property: in every ok config, every pending_match is non-empty and every day count and tolerance is in range", () => {
  it("for fuzzed ingest values and pending_match objects", () => {
    assertOnAccepted((value) => {
      const ingest = ingestOf(value);
      expect(isSafeNonNegative(ingest.pending_match_window_days)).toBe(true);
      expect(isSafeNonNegative(ingest.pending_amount_tolerance_ore)).toBe(true);
      expect(isSafeNonNegative(ingest.pending_stale_after_days)).toBe(true);
      expect(ingest.pending_stale_after_days).toBeGreaterThanOrEqual(1);
      for (const [id, profile] of Object.entries(value.profiles)) {
        const match = profile.pending_match;
        if (match === undefined) continue;
        const keys = Object.keys(match);
        expect(keys.length, `profiles.${id}.pending_match is empty`).toBeGreaterThan(0);
        for (const key of keys) {
          expect(["window_days", "amount_tolerance_ore"]).toContain(key);
          expect(isSafeNonNegative((match as Record<string, unknown>)[key])).toBe(true);
        }
      }
    });
  });

  it("an ok result returns exactly the ingest values that were given", () => {
    assertOnAccepted((value, input) => {
      expect(ingestOf(value)).toEqual(getAt(input, "ingest"));
    });
  });
});

describe("property: flipping pending_has_stable_id on any profile of a valid config makes it invalid", () => {
  it("with an invalid-schema issue at that profile's stable_id_field", () => {
    fc.assert(
      fc.property(validT010Arb, fc.constantFrom(...PROFILE_IDS), (c, id) => {
        valueOf(parseConfig(c, FILE)); // the generated config is valid before the flip
        const flag = getAt(c, `profiles.${id}.pending_has_stable_id`) as boolean;
        setAt(c, `profiles.${id}.pending_has_stable_id`, !flag);
        expectIssueAt(parseConfig(c, FILE), "invalid-schema", `profiles.${id}.stable_id_field`);
      }),
    );
  });
});

describe("property: validity does not depend on how pending_stale_after_days relates to any window", () => {
  it("every combination of valid stale, window and override window values is accepted", () => {
    fc.assert(
      fc.property(validT010Arb, (c) => {
        const ingest = ingestOf(valueOf(parseConfig(c, FILE)));
        expect(ingest.pending_stale_after_days).toBe(getAt(c, "ingest.pending_stale_after_days"));
      }),
    );
  });

  it("including stale ≤ window and stale > window at the edges", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        (stale, window, overrideWindow) => {
          const c = validConfig();
          setAt(c, "ingest.pending_stale_after_days", stale);
          setAt(c, "ingest.pending_match_window_days", window);
          setAt(c, "profiles.profile-b.pending_match", { window_days: overrideWindow });
          expect(parseConfig(c, FILE).ok).toBe(true);
        },
      ),
    );
  });
});
