// The profile of a bank on this route (SPEC.md § Profiles). Pure; the profiles passed in are never changed.

import type { BankConfig, BankProfile } from "../../config/index.js";
import { SB1_BALANCE_TYPES, SB1_FIELDS, SB1_UNSTABLE_FIELDS } from "./fields.js";
import type { Sb1Result, Sb1SetupError } from "./types.js";

/** The only day that a list of transactions has (SPEC.md § The day of a transaction). */
const BOOKING_DATE_FIELD = "transaction_date";
/** The balance that is read when a profile names none. */
export const DEFAULT_BALANCE_TYPE = "balance";

function defaultProfile(refreshTokenDays: number): BankProfile {
  return {
    consent_days: refreshTokenDays,
    dedup_fields: [BOOKING_DATE_FIELD, "amount"],
    pending_has_stable_id: false,
    amount_sign: "debit_negative",
    booking_date_field: BOOKING_DATE_FIELD,
    balance_type: DEFAULT_BALANCE_TYPE,
  };
}

/** The bank's own profile, or this route's default for `profile: null`; or the first setup error (SPEC.md § Profiles). */
export function checkBank(
  bank: BankConfig,
  profiles: Readonly<Record<string, BankProfile>>,
  refreshTokenDays: number,
): Sb1Result<BankProfile, Sb1SetupError> {
  if (bank.adapter !== "sb1") return { ok: false, error: { kind: "wrong-adapter", bank: bank.id } };

  const profileId = bank.profile;
  if (profileId === null) return { ok: true, value: defaultProfile(refreshTokenDays) };
  // Only an own key: a name such as "constructor" is no profile.
  const profile = Object.hasOwn(profiles, profileId) ? profiles[profileId] : undefined;
  if (profile === undefined) {
    return { ok: false, error: { kind: "profile-not-found", bank: bank.id, profileId } };
  }

  const refuse = (
    kind: "unknown-field" | "unstable-field",
    setting: string,
    field: string,
  ): Sb1Result<BankProfile, Sb1SetupError> => ({
    ok: false,
    error: { kind, profileId, setting, field },
  });

  if (profile.booking_date_field !== BOOKING_DATE_FIELD) {
    return refuse("unknown-field", "booking_date_field", profile.booking_date_field);
  }
  if (profile.balance_type !== undefined && !SB1_BALANCE_TYPES.includes(profile.balance_type)) {
    return refuse("unknown-field", "balance_type", profile.balance_type);
  }
  // No id of this route is known to stay the same, whatever the setting names.
  if (profile.stable_id_field !== undefined) {
    return refuse("unstable-field", "stable_id_field", profile.stable_id_field);
  }
  for (const field of profile.dedup_fields) {
    if (SB1_UNSTABLE_FIELDS.includes(field)) return refuse("unstable-field", "dedup_fields", field);
    if (!SB1_FIELDS.includes(field)) return refuse("unknown-field", "dedup_fields", field);
  }

  if (profile.balance_type !== undefined) return { ok: true, value: profile };
  return { ok: true, value: { ...profile, balance_type: DEFAULT_BALANCE_TYPE } };
}
