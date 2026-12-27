// T019 ingest dedup: effective rules from a bank profile and the `ingest` config section
// (src/ingest/SPEC.md § Public API › Rules, § Config options; acceptance criterion D1). Synthetic
// config values only. fast-check runs with the fixed seed of tests/helpers/money.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { BankProfile, IngestConfig } from "../config/index.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import "../../tests/helpers/money.js"; // fixed fast-check seed and run count (fc.configureGlobal)
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
import type { IngestRules } from "./index.js";
import { ingestRules } from "./index.js";

const INGEST: IngestConfig = {
  pending_match_window_days: 5,
  pending_amount_tolerance_ore: m(5000),
  pending_stale_after_days: 10,
};

const PROFILE: BankProfile = {
  consent_days: 30,
  dedup_fields: ["entry_reference", "booking_date", "amount"],
  pending_has_stable_id: false,
  amount_sign: "debit_negative",
  booking_date_field: "booking_date",
};

describe("D1 ingestRules merges the profile with the ingest section", () => {
  it("without pending_match: window and tolerance from ingest; no stable id field gives null", () => {
    expect(ingestRules(PROFILE, INGEST)).toEqual<IngestRules>({
      dedupFields: ["entry_reference", "booking_date", "amount"],
      pendingHasStableId: false,
      stableIdField: null,
      matchWindowDays: 5,
      amountToleranceOre: m(5000),
      staleAfterDays: 10,
    });
  });

  it("with both pending_match fields: window and tolerance from the profile, stale age from ingest", () => {
    const profile: BankProfile = {
      ...PROFILE,
      pending_match: { window_days: 3, amount_tolerance_ore: m(0) },
    };
    expect(ingestRules(profile, INGEST)).toMatchObject({
      matchWindowDays: 3,
      amountToleranceOre: m(0),
      staleAfterDays: 10,
    });
  });

  it("with only window_days: the tolerance falls back to ingest", () => {
    const profile: BankProfile = { ...PROFILE, pending_match: { window_days: 2 } };
    expect(ingestRules(profile, INGEST)).toMatchObject({
      matchWindowDays: 2,
      amountToleranceOre: m(5000),
    });
  });

  it("with only amount_tolerance_ore: the window falls back to ingest", () => {
    const profile: BankProfile = { ...PROFILE, pending_match: { amount_tolerance_ore: m(100) } };
    expect(ingestRules(profile, INGEST)).toMatchObject({
      matchWindowDays: 5,
      amountToleranceOre: m(100),
    });
  });

  it("stableIdField and pendingHasStableId come from the profile", () => {
    const profile: BankProfile = {
      ...PROFILE,
      pending_has_stable_id: true,
      stable_id_field: "entry_reference",
    };
    expect(ingestRules(profile, INGEST)).toEqual<IngestRules>({
      dedupFields: ["entry_reference", "booking_date", "amount"],
      pendingHasStableId: true,
      stableIdField: "entry_reference",
      matchWindowDays: 5,
      amountToleranceOre: m(5000),
      staleAfterDays: 10,
    });
  });

  it("property: each rule comes from the override when present, else from ingest", () => {
    const opt = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
    fc.assert(
      fc.property(
        fc.record({
          window: fc.integer({ min: 0, max: 30 }),
          tolerance: fc.integer({ min: 0, max: 100_000 }),
          stale: fc.integer({ min: 1, max: 60 }),
        }),
        opt(fc.integer({ min: 0, max: 30 })),
        opt(fc.integer({ min: 0, max: 100_000 })),
        fc.uniqueArray(
          fc.constantFrom("entry_reference", "booking_date", "amount", "description"),
          {
            minLength: 1,
          },
        ),
        (base, windowDays, tolerance, dedupFields) => {
          const ingest: IngestConfig = {
            pending_match_window_days: base.window,
            pending_amount_tolerance_ore: m(base.tolerance),
            pending_stale_after_days: base.stale,
          };
          const override = {
            ...(windowDays === undefined ? {} : { window_days: windowDays }),
            ...(tolerance === undefined ? {} : { amount_tolerance_ore: m(tolerance) }),
          };
          const profile: BankProfile = {
            ...PROFILE,
            dedup_fields: dedupFields,
            ...(Object.keys(override).length === 0 ? {} : { pending_match: override }),
          };
          expect(ingestRules(profile, ingest)).toEqual<IngestRules>({
            dedupFields,
            pendingHasStableId: false,
            stableIdField: null,
            matchWindowDays: windowDays ?? base.window,
            amountToleranceOre: m(tolerance ?? base.tolerance),
            staleAfterDays: base.stale,
          });
        },
      ),
    );
  });
});
