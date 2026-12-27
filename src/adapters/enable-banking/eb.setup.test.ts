// T021 Enable Banking adapter: setup checks (SPEC.md § Profiles and § Public API › Setup checks;
// acceptance criteria A25 and A26; synthetic examples X23 and X24). Shared setup: bank bank-syn-1
// on the enable-banking route with profile p1. The PSD2 maximum is passed in as an argument (fact
// `psd2.consent.max_days` at the composition root); the examples use their own synthetic maxima.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BANK,
  err,
  ok,
  PROFILE,
  PROFILE_ID,
  profileWith,
  profileWithout,
  SPEC_FIELDS,
} from "../../../tests/helpers/enable-banking.js";
import type { BankConfig, BankProfile } from "../../config/index.js";
import { checkBank, consentValidUntil, ENABLE_BANKING_FIELDS, UNSTABLE_FIELDS } from "./index.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** checkBank for the shared bank with its profile p1 replaced by `profile`. */
function check(profile: BankProfile, bank: BankConfig = BANK) {
  return checkBank(bank, { [PROFILE_ID]: profile });
}

describe("ENABLE_BANKING_FIELDS and UNSTABLE_FIELDS are the SPEC's lists", () => {
  it("ENABLE_BANKING_FIELDS lists the SPEC's 19 field names in the SPEC's order", () => {
    expect([...ENABLE_BANKING_FIELDS]).toEqual(SPEC_FIELDS);
  });

  it('UNSTABLE_FIELDS is ["transaction_id"]', () => {
    expect([...UNSTABLE_FIELDS]).toEqual(["transaction_id"]);
  });
});

describe("A25 checkBank returns the first setup error in the order of § Profiles; a valid bank gets its profile", () => {
  it("a valid bank returns its profile unchanged", () => {
    expect(ok(check(PROFILE))).toEqual(PROFILE);
  });

  it("a valid bank with a stable id, pending_match and every allowed booking_date_field is accepted", () => {
    const stable = profileWith({
      pending_has_stable_id: true,
      stable_id_field: "entry_reference",
      pending_match: { window_days: 3 },
    });
    expect(ok(check(stable))).toEqual(stable);
    for (const booking_date_field of ["booking_date", "value_date", "transaction_date"]) {
      const profile = profileWith({ booking_date_field });
      expect(ok(check(profile)), booking_date_field).toEqual(profile);
    }
  });

  it("only the bank's own profile is checked: another, broken profile does not matter", () => {
    const profiles = { [PROFILE_ID]: PROFILE, other: profileWith({ dedup_fields: ["foo"] }) };
    expect(ok(checkBank(BANK, profiles))).toEqual(PROFILE);
  });

  it("1. a bank on another adapter gives wrong-adapter, before any profile check", () => {
    const sb1: BankConfig = { ...BANK, adapter: "sb1", profile: null };
    expect(err(check(PROFILE, sb1))).toEqual({ kind: "wrong-adapter", bankId: "bank-syn-1" });
  });

  it("X24: profile null gives profile-required", () => {
    expect(err(check(PROFILE, { ...BANK, profile: null }))).toEqual({
      kind: "profile-required",
      bankId: "bank-syn-1",
    });
  });

  it("2. a profile name that is not a key of profiles gives profile-not-found", () => {
    expect(err(check(PROFILE, { ...BANK, profile: "p9" }))).toEqual({
      kind: "profile-not-found",
      bankId: "bank-syn-1",
      profileId: "p9",
    });
    expect(err(checkBank(BANK, {}))).toEqual({
      kind: "profile-not-found",
      bankId: "bank-syn-1",
      profileId: "p1",
    });
  });

  it("X24: a profile without balance_type gives missing-profile-setting balance_type", () => {
    expect(err(check(profileWithout("balance_type")))).toEqual({
      kind: "missing-profile-setting",
      profileId: "p1",
      setting: "balance_type",
    });
  });

  it("3. a missing balance_type comes before any field check", () => {
    const profile = {
      ...profileWithout("balance_type"),
      dedup_fields: ["foo"],
      booking_date_field: "bar",
    };
    expect(err(check(profile)).kind).toBe("missing-profile-setting");
  });

  it('X24: dedup_fields ["foo"] gives unknown-field', () => {
    expect(err(check(profileWith({ dedup_fields: ["foo"] })))).toEqual({
      kind: "unknown-field",
      profileId: "p1",
      setting: "dedup_fields",
      field: "foo",
    });
  });

  it('X24: stable_id_field "transaction_id" gives unstable-field', () => {
    const profile = profileWith({ pending_has_stable_id: true, stable_id_field: "transaction_id" });
    expect(err(check(profile))).toEqual({
      kind: "unstable-field",
      profileId: "p1",
      setting: "stable_id_field",
      field: "transaction_id",
    });
  });

  it("an unstable field named in dedup_fields gives unstable-field", () => {
    expect(
      err(check(profileWith({ dedup_fields: ["entry_reference", "transaction_id"] }))),
    ).toEqual({
      kind: "unstable-field",
      profileId: "p1",
      setting: "dedup_fields",
      field: "transaction_id",
    });
  });

  it("an unknown booking_date_field or stable_id_field gives unknown-field for that setting", () => {
    expect(err(check(profileWith({ booking_date_field: "foo" })))).toEqual({
      kind: "unknown-field",
      profileId: "p1",
      setting: "booking_date_field",
      field: "foo",
    });
    const stable = profileWith({ pending_has_stable_id: true, stable_id_field: "foo" });
    expect(err(check(stable))).toEqual({
      kind: "unknown-field",
      profileId: "p1",
      setting: "stable_id_field",
      field: "foo",
    });
  });

  it("4. fields are checked in the order booking_date_field, stable_id_field, then dedup_fields", () => {
    const all = profileWith({
      booking_date_field: "bad-date",
      pending_has_stable_id: true,
      stable_id_field: "bad-id",
      dedup_fields: ["bad-dedup"],
    });
    expect(err(check(all))).toMatchObject({ setting: "booking_date_field", field: "bad-date" });
    const stableAndDedup = profileWith({
      pending_has_stable_id: true,
      stable_id_field: "transaction_id",
      dedup_fields: ["bad-dedup"],
    });
    expect(err(check(stableAndDedup))).toMatchObject({
      kind: "unstable-field",
      setting: "stable_id_field",
    });
  });

  it("4. dedup_fields are checked in list order", () => {
    expect(
      err(check(profileWith({ dedup_fields: ["entry_reference", "foo", "bar"] }))),
    ).toMatchObject({
      kind: "unknown-field",
      field: "foo",
    });
    expect(err(check(profileWith({ dedup_fields: ["transaction_id", "foo"] })))).toMatchObject({
      kind: "unstable-field",
      field: "transaction_id",
    });
    expect(err(check(profileWith({ dedup_fields: ["foo", "transaction_id"] })))).toMatchObject({
      kind: "unknown-field",
      field: "foo",
    });
  });

  it("an unstable field as booking_date_field is not unstable-field: step 5 rejects it as unknown-field", () => {
    expect(err(check(profileWith({ booking_date_field: "transaction_id" })))).toEqual({
      kind: "unknown-field",
      profileId: "p1",
      setting: "booking_date_field",
      field: "transaction_id",
    });
  });

  it("5. a known field that is not a date as booking_date_field gives unknown-field", () => {
    for (const field of ["entry_reference", "amount", "status"]) {
      expect(err(check(profileWith({ booking_date_field: field }))), field).toEqual({
        kind: "unknown-field",
        profileId: "p1",
        setting: "booking_date_field",
        field,
      });
    }
  });

  it("5. comes after step 4: a non-date booking_date_field with an unknown dedup field reports the dedup field", () => {
    const profile = profileWith({ booking_date_field: "transaction_id", dedup_fields: ["foo"] });
    expect(err(check(profile))).toEqual({
      kind: "unknown-field",
      profileId: "p1",
      setting: "dedup_fields",
      field: "foo",
    });
  });

  it("field names are matched exactly (case matters)", () => {
    expect(err(check(profileWith({ dedup_fields: ["Entry_Reference"] })))).toMatchObject({
      kind: "unknown-field",
      field: "Entry_Reference",
    });
  });
});

describe("A26 consentValidUntil(now, d, max) is now + d × 24 h when d ≤ max, else consent-too-long", () => {
  const NOW = new Date("2026-03-01T10:00:00Z");

  it("X23: 90 days at max 180 from 2026-03-01T10:00:00Z is 2026-05-30T10:00:00Z", () => {
    expect(ok(consentValidUntil(NOW, 90, 180)).toISOString()).toBe("2026-05-30T10:00:00.000Z");
  });

  it("X23: 200 days at max 180 gives consent-too-long (200, 180)", () => {
    expect(err(consentValidUntil(NOW, 200, 180))).toEqual({
      kind: "consent-too-long",
      consentDays: 200,
      maxDays: 180,
    });
  });

  it("d equal to max is allowed; max + 1 is refused", () => {
    expect(ok(consentValidUntil(NOW, 180, 180)).getTime()).toBe(NOW.getTime() + 180 * DAY_MS);
    expect(err(consentValidUntil(NOW, 181, 180))).toEqual({
      kind: "consent-too-long",
      consentDays: 181,
      maxDays: 180,
    });
  });

  it("0 days gives now", () => {
    expect(ok(consentValidUntil(NOW, 0, 180)).getTime()).toBe(NOW.getTime());
  });

  it("days are exact 24-hour steps, not calendar days, and milliseconds are kept", () => {
    const now = new Date("2026-03-28T23:59:59.123Z");
    expect(ok(consentValidUntil(now, 1, 180)).toISOString()).toBe("2026-03-29T23:59:59.123Z");
  });

  it("property: for 0 ≤ d ≤ max the result is now + d days, and now is not changed", () => {
    fc.assert(
      fc.property(
        fc.integer({
          min: Date.parse("2020-01-01T00:00:00Z"),
          max: Date.parse("2040-01-01T00:00:00Z"),
        }),
        fc.integer({ min: 0, max: 400 }),
        fc.integer({ min: 0, max: 400 }),
        (nowMs, d, max) => {
          const now = new Date(nowMs);
          const result = consentValidUntil(now, d, max);
          if (d <= max) expect(ok(result).getTime()).toBe(nowMs + d * DAY_MS);
          else
            expect(err(result)).toEqual({ kind: "consent-too-long", consentDays: d, maxDays: max });
          expect(now.getTime()).toBe(nowMs);
        },
      ),
    );
  });
});
