// The rules of the balance check for one account, from the config (SPEC.md § Rules from the config, T089).
import type { AccountConfig, InstanceConfig } from "../config/index.js";
import type { BalanceCheckRules } from "./types.js";

/** The rules for one account from the config, or the reason why it cannot be checked. Pure. */
export function balanceCheckRules(
  account: AccountConfig,
  config: InstanceConfig,
):
  | { readonly ok: true; readonly value: BalanceCheckRules }
  | { readonly ok: false; readonly error: "not-configured" | "balance-includes-pending" } {
  const name = config.banks.find(({ id }) => id === account.bank)?.profile ?? null;
  const profile =
    name !== null && Object.hasOwn(config.profiles, name) ? config.profiles[name] : undefined;
  const balanceType = profile?.balance_type;
  const check = profile?.balance_check;
  if (balanceType === undefined || check === undefined)
    return { ok: false, error: "not-configured" };
  if (check.includes_pending) return { ok: false, error: "balance-includes-pending" };
  return {
    ok: true,
    value: {
      balanceType,
      sign: check.sign,
      from: account.balance_check_from ?? null,
      toleranceOre: config.alerts.balance_mismatch_tolerance_ore,
    },
  };
}
