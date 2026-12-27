// T089 reconcile: the rules of an account from the config (src/reconcile/SPEC.md § Rules from the config;
// acceptance criterion BC8). Every config is fixtures/config/valid.json with a few fields set, loaded by src/config:
// acc-001 and acc-002 are at bank-b, which has profile-b. All data is synthetic.
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { m } from "../../tests/helpers/ingest.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountOf,
  checkedConfig,
  deepFreeze,
  loaded,
  TYPE,
} from "../../tests/helpers/reconcile.js";
import type { BankProfile, InstanceConfig } from "../config/index.js";
import { balanceCheckRules } from "./index.js";

const NOT_CONFIGURED = { ok: false, error: "not-configured" };
const INCLUDES_PENDING = { ok: false, error: "balance-includes-pending" };
const CHECK = "profiles.profile-b.balance_check";

/** The rules of acc-001 in `config`. */
const rulesOf = (config: InstanceConfig, id = "acc-001") =>
  balanceCheckRules(accountOf(config, id), config);

/** `config` without one field of profile-b. src/config requires `balance_type` here, but the types allow it. */
function withoutField(
  config: InstanceConfig,
  field: "balance_type" | "balance_check",
): InstanceConfig {
  const profile = Object.fromEntries(
    Object.entries(config.profiles["profile-b"] ?? {}).filter(([key]) => key !== field),
  ) as BankProfile;
  return { ...config, profiles: { ...config.profiles, "profile-b": profile } };
}

describe("BC8 balanceCheckRules gives not-configured", () => {
  it("for a bank without a profile", () => {
    expect(rulesOf(checkedConfig(["accounts[0].bank", "bank-a"]))).toStrictEqual(NOT_CONFIGURED);
  });

  it("for a bank that is not in the config", () => {
    const config = checkedConfig();
    const account = { ...accountOf(config, "acc-001"), bank: "bank-x" };
    expect(balanceCheckRules(account, config)).toStrictEqual(NOT_CONFIGURED);
    expect(rulesOf({ ...config, banks: [] })).toStrictEqual(NOT_CONFIGURED);
  });

  it("for a profile that is not in the config", () => {
    const config = checkedConfig();
    const banks = config.banks.map((bank) => ({ ...bank, profile: "profile-x" }));
    expect(rulesOf({ ...config, banks })).toStrictEqual(NOT_CONFIGURED);
    expect(rulesOf({ ...config, profiles: {} })).toStrictEqual(NOT_CONFIGURED);
  });

  it("for a profile without balance_type", () => {
    expect(rulesOf(withoutField(checkedConfig(), "balance_type"))).toStrictEqual(NOT_CONFIGURED);
  });

  it("for a profile without balance_check, also when another profile has one", () => {
    const check = { includes_pending: false, sign: "owed_negative" };
    const config = checkedConfig(["profiles.profile-c.balance_check", check]);
    expect(rulesOf(withoutField(config, "balance_check"))).toStrictEqual(NOT_CONFIGURED);
    // The fixture as it is: profile-b has a balance_type and no balance_check.
    expect(rulesOf(loaded(), "acc-002")).toStrictEqual(NOT_CONFIGURED);
  });

  it("when the balance includes pending items but has no type: the missing type comes first", () => {
    const config = checkedConfig([`${CHECK}.includes_pending`, true]);
    expect(rulesOf(withoutField(config, "balance_type"))).toStrictEqual(NOT_CONFIGURED);
  });
});

describe("BC8 balanceCheckRules gives balance-includes-pending", () => {
  it("when includes_pending is true, with either sign", () => {
    for (const sign of ["owed_negative", "owed_positive"])
      expect(rulesOf(checkedConfig([CHECK, { includes_pending: true, sign }])), sign).toStrictEqual(
        INCLUDES_PENDING,
      );
  });
});

describe("BC8 balanceCheckRules gives the rules", () => {
  it("with both values of sign, with and without balance_check_from", () => {
    for (const sign of ["owed_negative", "owed_positive"] as const) {
      const base = [`${CHECK}.sign`, sign] as const;
      expect(rulesOf(checkedConfig(base)), sign).toStrictEqual({
        ok: true,
        value: { balanceType: TYPE, sign, from: null, toleranceOre: m(0) },
      });
      const from = ["accounts[0].balance_check_from", "2026-03-05"] as const;
      expect(rulesOf(checkedConfig(base, from)), sign).toStrictEqual({
        ok: true,
        value: { balanceType: TYPE, sign, from: "2026-03-05", toleranceOre: m(0) },
      });
    }
  });

  it("the type is that of the profile, and the tolerance is alerts.balance_mismatch_tolerance_ore", () => {
    const config = checkedConfig(
      ["profiles.profile-b.balance_type", "XPCD"],
      ["alerts.balance_mismatch_tolerance_ore", 250],
      ["ingest.pending_amount_tolerance_ore", 999],
    );
    expect(rulesOf(config)).toStrictEqual({
      ok: true,
      value: { balanceType: "XPCD", sign: "owed_negative", from: null, toleranceOre: m(250) },
    });
  });

  it("each account has its own balance_check_from", () => {
    const config = checkedConfig(["accounts[1].balance_check_from", "2026-03-07"]);
    expect(rulesOf(config, "acc-001")).toMatchObject({ value: { from: null } });
    expect(rulesOf(config, "acc-002")).toMatchObject({ value: { from: "2026-03-07" } });
  });

  it("the kind of the account and the sign of the transactions do not matter", () => {
    const expected = rulesOf(checkedConfig());
    for (const kind of ["checking", "savings", "credit_card", "other"])
      for (const amountSign of ["debit_negative", "debit_positive"])
        expect(
          rulesOf(
            checkedConfig(
              ["accounts[0].kind", kind],
              ["profiles.profile-b.amount_sign", amountSign],
            ),
          ),
          `${kind}, ${amountSign}`,
        ).toStrictEqual(expected);
    expect(expected).toMatchObject({ ok: true, value: { sign: "owed_negative" } });
  });

  it("does not change the account or the config", () => {
    const config = deepFreeze(checkedConfig());
    expect(rulesOf(config)).toMatchObject({ ok: true });
  });
});
