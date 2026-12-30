// Turning the stored texts of this route into the shared types of core (SPEC.md § Parsing). Pure; an error or a
// skipped item names only what kind of thing was wrong, never a part of the answer.

import type { BankProfile } from "../../config/index.js";
import { parseMoney } from "../../core/index.js";
import type { Money } from "../../core/index.js";
import { get, isObject, JsonNumber, parseJsonNumbers } from "./json.js";
import { DEFAULT_BALANCE_TYPE } from "./profiles.js";
import { invalidResponse } from "./token-answer.js";
import type { AccountBalance, RawBalance, Sb1ParseError, Sb1Result } from "./types.js";

/** The only currency of this route. */
const CURRENCY = "NOK";

/** The øre of a JSON number, read from its text; null when it is not an exact amount. The error holds its input, so it is dropped. */
function moneyOf(x: JsonNumber): Money | null {
  const parsed = parseMoney(x.source);
  return parsed.ok ? parsed.value : null;
}

/** The balance that the profile's `balance_type` names; "balance" when it names none. Never throws. */
export function parseBalance(
  raw: RawBalance,
  rawRef: string,
  profile: BankProfile,
): Sb1Result<AccountBalance, Sb1ParseError> {
  const parsed = parseJsonNumbers(raw.body);
  if (!parsed.ok) return invalidResponse("json");
  if (!isObject(parsed.value)) return invalidResponse("shape");
  if (get(parsed.value, "currencyCode") !== CURRENCY) {
    return { ok: false, error: { kind: "unsupported-currency" } };
  }

  const balanceType = profile.balance_type ?? DEFAULT_BALANCE_TYPE;
  const balance = get(parsed.value, balanceType);
  if (!(balance instanceof JsonNumber)) {
    return { ok: false, error: { kind: "missing-balance-type", balanceType } };
  }
  const amount = moneyOf(balance);
  if (amount === null) return { ok: false, error: { kind: "invalid-amount" } };
  return {
    ok: true,
    value: { accountId: raw.accountId, amount, balanceType, referenceDate: null, rawRef },
  };
}
