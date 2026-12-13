// Setup checks of the Enable Banking route (SPEC.md § Profiles, § Public API › Setup checks). Pure.

import type { BankConfig, BankProfile } from "../../config/index.js";
import { DATE_FIELDS, ENABLE_BANKING_FIELDS, UNSTABLE_FIELDS } from "./fields.js";
import type { EbError, EbResult } from "./types.js";

/** Milliseconds in one 24-hour day: a unit conversion, not a rate or limit. */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

const ROUTE = "enable-banking";

function fail<T>(error: EbError): EbResult<T> {
  return { ok: false, error };
}

type NamedField = {
  readonly setting: string;
  readonly field: string;
  readonly mustBeStable: boolean;
};

/** Effective profile of one bank on this route, or the first setup error (SPEC.md § Profiles order). */
export function checkBank(
  bank: BankConfig,
  profiles: Readonly<Record<string, BankProfile>>,
): EbResult<BankProfile> {
  const bankId = bank.id;
  if (bank.adapter !== ROUTE) return fail({ kind: "wrong-adapter", bankId });
  const profileId = bank.profile;
  if (profileId === null) return fail({ kind: "profile-required", bankId });
  const profile = Object.hasOwn(profiles, profileId) ? profiles[profileId] : undefined;
  if (profile === undefined) return fail({ kind: "profile-not-found", bankId, profileId });
  if (profile.balance_type === undefined) {
    return fail({ kind: "missing-profile-setting", profileId, setting: "balance_type" });
  }

  const named: NamedField[] = [
    { setting: "booking_date_field", field: profile.booking_date_field, mustBeStable: false },
  ];
  if (profile.stable_id_field !== undefined) {
    named.push({ setting: "stable_id_field", field: profile.stable_id_field, mustBeStable: true });
  }
  for (const field of profile.dedup_fields) {
    named.push({ setting: "dedup_fields", field, mustBeStable: true });
  }
  for (const { setting, field, mustBeStable } of named) {
    if (!ENABLE_BANKING_FIELDS.includes(field)) {
      return fail({ kind: "unknown-field", profileId, setting, field });
    }
    if (mustBeStable && UNSTABLE_FIELDS.includes(field)) {
      return fail({ kind: "unstable-field", profileId, setting, field });
    }
  }
  if (!DATE_FIELDS.includes(profile.booking_date_field)) {
    return fail({
      kind: "unknown-field",
      profileId,
      setting: "booking_date_field",
      field: profile.booking_date_field,
    });
  }
  return { ok: true, value: profile };
}

/** `now` plus `consentDays` × 24 h; refuses more days than `maxDays` (the PSD2 maximum, passed in). */
export function consentValidUntil(now: Date, consentDays: number, maxDays: number): EbResult<Date> {
  if (consentDays > maxDays) return fail({ kind: "consent-too-long", consentDays, maxDays });
  return { ok: true, value: new Date(now.getTime() + consentDays * MS_PER_DAY) };
}
