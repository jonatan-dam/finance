// T184 ingest: types, wiring errors and overlap of the SB1 route (src/ingest/SPEC.md § Types of the SB1 route and
// § Overlap; acceptance criteria SX1 and SX2, example RX1). That index.ts exports no other new name is checked by the
// lists in dedup.boundaries.test.ts (D23), dedup.amounts.test.ts (D28) and imported-day.test.ts (F42). All data is
// synthetic.
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { DEFAULT_PROFILE } from "../../tests/helpers/sb1-parse.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { SB1, sb1Input, sb1Route } from "../../tests/helpers/sb1-route.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { installGuards } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectRangeError } from "../../tests/helpers/schedule.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type {
  AccountLink,
  Sb1ParseRules,
  Sb1Reader,
  Sb1TransportError,
} from "../adapters/sb1/index.js";
import type { BankProfile, IngestConfig } from "../config/index.js";
// Types only, and only in this test: the module itself never imports the consent command.
import type { Sb1Access, Sb1AccessError, Sb1Consent } from "../consent-command/index.js";
import type { MoneyResult } from "../core/index.js";
import {
  type BankRoute,
  createSb1Route,
  ingestRules,
  type Sb1RouteAccess,
  type Sb1RouteAccessError,
  type Sb1RouteError,
} from "./index.js";

installGuards();

type RouteInput = Parameters<typeof createSb1Route>[0];

/** The result of `createSb1Route` with these parts of the setup replaced. */
const make = (over: Partial<RouteInput>) => createSb1Route({ ...sb1Input().input, ...over });

/** The default profile of the adapter with a match window of its own. */
const withWindowDays = (window_days: number): BankProfile => ({
  ...DEFAULT_PROFILE,
  pending_match: { window_days },
});

describe("SX1 the types of the SB1 route (checked by the type checker)", () => {
  it("createSb1Route takes and gives what the SPEC says", () => {
    expectTypeOf<RouteInput>().toEqualTypeOf<{
      readonly reader: Pick<Sb1Reader, "fetchAccount">;
      readonly access: (
        consentId: string,
      ) => Promise<MoneyResult<Sb1RouteAccess, Sb1RouteAccessError>>;
      readonly now: () => Date;
      readonly consentId: string | null;
      readonly profile: BankProfile;
      readonly ingest: IngestConfig;
      readonly links: readonly AccountLink[];
      readonly parseRules: Sb1ParseRules;
      readonly overlapDays: number;
    }>();
    expectTypeOf<ReturnType<typeof createSb1Route>>().toEqualTypeOf<
      MoneyResult<BankRoute, Sb1RouteError>
    >();
  });

  it("Sb1RouteAccess, Sb1RouteAccessError and Sb1RouteError have exactly the members of the SPEC", () => {
    expectTypeOf<Sb1RouteAccess>().toEqualTypeOf<{
      readonly accessToken: () => string;
      readonly accessTokenUntil: Date;
      readonly consent: { readonly id: string };
    }>();
    expectTypeOf<Sb1RouteAccessError>().toEqualTypeOf<
      | {
          readonly kind:
            | "no-consent"
            | "consent-expired"
            | "busy"
            | "conflict"
            | "not-saved"
            | "storage"
            | "stored-invalid";
        }
      | { readonly kind: "refresh-failed"; readonly cause: Sb1TransportError }
    >();
    expectTypeOf<Sb1RouteError>().toEqualTypeOf<{
      readonly kind: "overlap-too-short";
      readonly needed: number;
    }>();
  });

  it("the access, its errors and the links of the consent command fit as they are", () => {
    expectTypeOf<Sb1Access>().toExtend<Sb1RouteAccess>();
    expectTypeOf<Sb1AccessError>().toExtend<Sb1RouteAccessError>();
    expectTypeOf<Sb1Consent["links"]>().toExtend<RouteInput["links"]>();
  });
});

describe("SX1 wiring errors are a RangeError without the values", () => {
  const first: AccountLink = { accountId: "acc-marker-1", accountKey: "key-marker-1" };
  const VALUES = ["acc-marker", "key-marker"];
  const sameAccount = [first, { accountId: "acc-marker-1", accountKey: "key-marker-2" }];
  const sameKey = [first, { accountId: "acc-marker-2", accountKey: "key-marker-1" }];
  const between = { accountId: "acc-marker-3", accountKey: "key-marker-3" };

  it("two links with one account id, next to each other or not", () => {
    for (const links of [sameAccount, [first, between, ...sameAccount.slice(1)]])
      expectRangeError(() => make({ links }), null, VALUES);
  });

  it("two links with one account key, next to each other or not", () => {
    for (const links of [sameKey, [first, between, ...sameKey.slice(1)]])
      expectRangeError(() => make({ links }), null, VALUES);
  });

  it("an overlapDays of −1, 1.5, NaN, Infinity or one above the safe integers", () => {
    for (const overlapDays of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expectRangeError(() => make({ overlapDays }), null, [String(overlapDays)]);
  });

  it("the largest safe overlapDays, no links, one link and no consent are no wiring errors", () => {
    for (const over of [
      { overlapDays: Number.MAX_SAFE_INTEGER },
      { links: [] },
      { links: [first] },
      { consentId: null },
    ])
      expect(make(over).ok).toBe(true);
  });
});

describe("SX2 RX1 the overlap that the route needs", () => {
  const noMatchDays: IngestConfig = { ...SB1.ingest, pending_match_window_days: 0 };

  for (const { name, over, needed } of [
    { name: "5 with a match window of 5", over: { overlapDays: 5 }, needed: null },
    { name: "4 with a match window of 5", over: { overlapDays: 4 }, needed: 5 },
    {
      name: "4 with window_days 3 in the profile",
      over: { overlapDays: 4, profile: withWindowDays(3) },
      needed: null,
    },
    {
      name: "10 with window_days 12 in the profile",
      over: { overlapDays: 10, profile: withWindowDays(12) },
      needed: 12,
    },
    {
      name: "0 with a match window of 0",
      over: { overlapDays: 0, ingest: noMatchDays },
      needed: 1,
    },
    {
      name: "1 with a match window of 0",
      over: { overlapDays: 1, ingest: noMatchDays },
      needed: null,
    },
  ])
    it(`overlapDays ${name}: ${needed === null ? "a route" : `needed ${String(needed)}`}`, () => {
      const result = make(over);
      if (needed === null) expect(result.ok).toBe(true);
      else
        expect(result).toStrictEqual({ ok: false, error: { kind: "overlap-too-short", needed } });
    });

  it("for any match window and overlap: needed is the higher of 1 and the match window of the rules", () => {
    const days = fc.integer({ min: 0, max: 40 });
    const seen = { route: 0, tooShort: 0, exact: 0 };
    fc.assert(
      fc.property(days, days, fc.option(days), (overlapDays, general, own) => {
        const ingest: IngestConfig = { ...SB1.ingest, pending_match_window_days: general };
        const profile = own === null ? DEFAULT_PROFILE : withWindowDays(own);
        const needed = Math.max(1, own ?? general);
        const result = make({ overlapDays, ingest, profile });
        if (overlapDays === needed) seen.exact += 1;
        if (overlapDays >= needed) {
          seen.route += 1;
          expect(result.ok).toBe(true);
        } else {
          seen.tooShort += 1;
          expect(result).toStrictEqual({ ok: false, error: { kind: "overlap-too-short", needed } });
        }
      }),
    );
    for (const [kind, count] of Object.entries(seen)) expect(count, kind).toBeGreaterThan(0);
  });
});

describe("SX2 rules", () => {
  it("are ingestRules of the profile and the ingest config, with and without a match of the profile", () => {
    const own: BankProfile = {
      ...DEFAULT_PROFILE,
      dedup_fields: ["transaction_date", "amount", "description"],
      pending_match: { window_days: 3, amount_tolerance_ore: m(700) },
    };
    for (const profile of [DEFAULT_PROFILE, own]) {
      const { route } = sb1Route({ input: { profile } });
      expect(route.rules).toStrictEqual(ingestRules(profile, SB1.ingest));
    }
    expect(sb1Route({ input: { profile: own } }).route.rules).toMatchObject({
      dedupFields: own.dedup_fields,
      matchWindowDays: 3,
      amountToleranceOre: 700,
      staleAfterDays: 10,
    });
  });
});
