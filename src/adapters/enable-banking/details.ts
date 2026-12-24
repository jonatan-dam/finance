// Account details of a new session (SPEC.md § Consent, "Account details"). Pure and total: a source that
// is absent, of another type or refused by a rule is skipped, and no value ever reaches an error or a log.

import { get, str } from "./json.js";
import type { SessionAccount } from "./types.js";

/** Technical limits of SPEC.md § Consent, not facts: how much of a detail is shown or accepted. */
const NAME_MAX_CODE_POINTS = 40;
const NUMBER_END_LENGTH = 4;
const MATCH_KEY_MAX_LENGTH = 512;

/** An account number without white space; a shorter one would be shown almost whole. */
const NUMBER_PATTERN = /^[A-Za-z0-9]{8,64}$/;
/** The one `other` scheme that is known to be an account number. */
const ACCOUNT_NUMBER_SCHEME = "BBAN";
/** Control, format and unassigned characters and line separators: they could steer a terminal. */
const UNSAFE_CHARACTERS = /[\p{C}\p{Zl}\p{Zp}]/gu;

/** The cleaned text, at most 40 code points; null when it is not a string or nothing is left. */
function cleanName(source: unknown): string | null {
  const text = str(source)?.replace(UNSAFE_CHARACTERS, "").trim();
  if (text === undefined || text === "") return null;
  return Array.from(text).slice(0, NAME_MAX_CODE_POINTS).join("");
}

/** The last 4 characters of an account number; null when it is not usable. */
function endOfNumber(source: unknown): string | null {
  const number = str(source)?.replace(/\s+/g, "");
  if (number === undefined || !NUMBER_PATTERN.test(number)) return null;
  return number.slice(-NUMBER_END_LENGTH);
}

/** The details of one entry of the answer's `accounts`. The entry's own `name` (the holder) is never read. */
export function accountDetails(
  account: unknown,
): Pick<SessionAccount, "name" | "numberEnd" | "matchKey"> {
  const accountId = get(account, "account_id");
  const other = get(accountId, "other");
  const otherNumber =
    get(other, "scheme_name") === ACCOUNT_NUMBER_SCHEME ? get(other, "identification") : undefined;
  const hash = str(get(account, "identification_hash"));
  return {
    name: cleanName(get(account, "details")) ?? cleanName(get(account, "product")),
    numberEnd: endOfNumber(get(accountId, "iban")) ?? endOfNumber(otherNumber),
    matchKey:
      hash !== undefined && hash !== "" && hash.length <= MATCH_KEY_MAX_LENGTH ? hash : null,
  };
}
