// T180 SB1 adapter, profiles: the profile of a bank on this route, or the first setup error (SPEC.md § Profiles;
// acceptance criterion SP10 with the examples P9).
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  deepFreeze,
  DEFAULT_PROFILE,
  refused,
  SPEC_FIELDS,
} from "../../../tests/helpers/sb1-parse.js";
import type { BankConfig, BankProfile } from "../../config/index.js";
import { checkBank, SB1_BALANCE_TYPES } from "./index.js";
import type { Sb1SetupError } from "./index.js";

const DAYS = 20;
const BANK: BankConfig = {
  id: "bank-x",
  adapter: "sb1",
  institution: "Example Bank",
  profile: "p1",
  credentials_ref: "env:SYNTHETIC_REF" as BankConfig["credentials_ref"],
};

/** `P1` without `balance_type`. */
const NO_TYPE: BankProfile = {
  consent_days: 90,
  dedup_fields: ["amount", "title"],
  pending_has_stable_id: false,
  amount_sign: "debit_positive",
  booking_date_field: "transaction_date",
  pending_match: { window_days: 3 },
  balance_check: { includes_pending: false, sign: "owed_negative" },
};
/** A valid profile with every setting that may be there, unlike the default profile where this route allows it. */
const P1: BankProfile = { ...NO_TYPE, balance_type: "availableBalance" };

/** What `checkBank` gives for the profile `p1`; the input is frozen, so a change of it throws. */
const check = (profile: BankProfile) =>
  checkBank(deepFreeze({ ...BANK }), deepFreeze(structuredClone({ p1: profile })), DAYS);

const unknown = (setting: string, field: string): Sb1SetupError => ({
  kind: "unknown-field",
  profileId: "p1",
  setting,
  field,
});
const unstable = (setting: string, field: string): Sb1SetupError => ({
  kind: "unstable-field",
  profileId: "p1",
  setting,
  field,
});

describe("SP10 the bank", () => {
  it.each([
    { what: "with its profile", profile: "p1" },
    { what: "with a profile that does not exist", profile: "p9" },
    { what: "without a profile", profile: null },
  ])("P9: another adapter, $what, gives wrong-adapter", ({ profile }) => {
    const bank = { ...BANK, adapter: "enable-banking", profile } as const;
    expect(checkBank(bank, { p1: P1 }, DAYS)).toStrictEqual(
      refused({ kind: "wrong-adapter", bank: "bank-x" }),
    );
  });

  it.each(["p9", "constructor", "P1", ""])(
    "P9: the profile %j, which is not in profiles, gives profile-not-found",
    (profileId) => {
      expect(checkBank({ ...BANK, profile: profileId }, { p1: P1 }, DAYS)).toStrictEqual(
        refused({ kind: "profile-not-found", bank: "bank-x", profileId }),
      );
    },
  );

  it("P9: profile null gives exactly the default profile", () => {
    const bank = { ...BANK, profile: null };
    // toStrictEqual: no other key, also not one with the value undefined.
    expect(checkBank(bank, {}, 20)).toStrictEqual({ ok: true, value: DEFAULT_PROFILE });
    expect(checkBank(bank, { p1: P1 }, 7)).toStrictEqual({
      ok: true,
      value: { ...DEFAULT_PROFILE, consent_days: 7 },
    });
  });
});

describe("SP10 a valid profile", () => {
  it("SB1_BALANCE_TYPES has the two names of the API, in this order", () => {
    expect(SB1_BALANCE_TYPES).toStrictEqual(["balance", "availableBalance"]);
  });

  it("comes back with all its settings unchanged, also consent_days", () => {
    expect(check(P1)).toStrictEqual({ ok: true, value: P1 });
  });

  it("P9: a profile with the values of the column Example comes back unchanged", () => {
    const example: BankProfile = {
      consent_days: 20,
      dedup_fields: ["amount", "description"],
      pending_has_stable_id: false,
      pending_match: { window_days: 3 },
      amount_sign: "debit_positive",
      booking_date_field: "transaction_date",
      balance_type: "availableBalance",
    };
    expect(check(example)).toStrictEqual({ ok: true, value: example });
  });

  it('P9: without balance_type it gets "balance", and the profile passed in is not changed', () => {
    const profiles = { p1: NO_TYPE, p2: P1 };
    const before = structuredClone(profiles);
    expect(checkBank(BANK, profiles, DAYS)).toStrictEqual({
      ok: true,
      value: { ...NO_TYPE, balance_type: "balance" },
    });
    expect(profiles).toStrictEqual(before);
  });

  it("every name of SB1_FIELDS may be in dedup_fields", () => {
    const profile = { ...P1, dedup_fields: SPEC_FIELDS };
    expect(check(profile)).toStrictEqual({ ok: true, value: profile });
  });

  it("the profile that the bank names is used, not another one", () => {
    const profiles = { p1: { ...P1, balance_type: "booked" }, p2: P1 };
    expect(checkBank({ ...BANK, profile: "p2" }, profiles, DAYS)).toStrictEqual({
      ok: true,
      value: P1,
    });
  });
});

describe("SP10 a setting that is refused, in a profile that is valid without it", () => {
  it.each<{ over: Partial<BankProfile>; error: Sb1SetupError }>([
    ...["booking_date", "value_date"].map((field) => ({
      over: { booking_date_field: field },
      error: unknown("booking_date_field", field),
    })),
    ...["booked", "constructor"].map((field) => ({
      over: { balance_type: field },
      error: unknown("balance_type", field),
    })),
    {
      over: { dedup_fields: ["entry_reference"] },
      error: unknown("dedup_fields", "entry_reference"),
    },
    {
      over: { dedup_fields: ["amount", "transaction_id"] },
      error: unstable("dedup_fields", "transaction_id"),
    },
    {
      over: { dedup_fields: ["non_unique_id"] },
      error: unstable("dedup_fields", "non_unique_id"),
    },
    ...["non_unique_id", "description", "entry_reference"].map((field) => ({
      over: { pending_has_stable_id: true, stable_id_field: field },
      error: unstable("stable_id_field", field),
    })),
  ])("P9: $over gives $error.kind", ({ over, error }) => {
    expect(check({ ...P1, ...over })).toStrictEqual(refused(error));
  });
});

describe("SP10 the first error, in the order of § Profiles", () => {
  const DATE = { booking_date_field: "value_date" };
  const BALANCE = { balance_type: "booked" };
  const STABLE = { pending_has_stable_id: true, stable_id_field: "description" };
  const DEDUP = { dedup_fields: ["entry_reference", "transaction_id"] };

  it.each<{ what: string; over: Partial<BankProfile>; error: Sb1SetupError }>([
    {
      what: "P9: booking_date_field before stable_id_field",
      over: { ...DATE, ...STABLE },
      error: unknown("booking_date_field", "value_date"),
    },
    {
      what: "booking_date_field before balance_type",
      over: { ...DATE, ...BALANCE },
      error: unknown("booking_date_field", "value_date"),
    },
    {
      what: "balance_type before stable_id_field and dedup_fields",
      over: { ...BALANCE, ...STABLE, ...DEDUP },
      error: unknown("balance_type", "booked"),
    },
    {
      what: "stable_id_field before dedup_fields",
      over: { ...STABLE, ...DEDUP },
      error: unstable("stable_id_field", "description"),
    },
    {
      what: "P9: the first of dedup_fields, an unknown name",
      over: DEDUP,
      error: unknown("dedup_fields", "entry_reference"),
    },
    {
      what: "the first of dedup_fields, an id",
      over: { dedup_fields: ["amount", "transaction_id", "entry_reference"] },
      error: unstable("dedup_fields", "transaction_id"),
    },
  ])("$what", ({ over, error }) => {
    expect(check({ ...P1, ...over })).toStrictEqual(refused(error));
  });
});
