// Reading a list of accounts (SPEC.md § Requests and answers and § What is stored). Pure; an error names only
// what kind of thing was wrong. Of an owner only its form is looked at, and of `errors` only whether there are any.

import { get, isObject, JsonNumber, parseJson, parseJsonNumbers } from "./json.js";
import { invalidResponse } from "./token-answer.js";
import type { Sb1Account, Sb1AccountList, Sb1ReadError, Sb1Result } from "./types.js";

const ACCOUNT_KEY_PATTERN = /^[!-~]{1,512}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
/** Control, format and other invisible characters, and line and paragraph separators. */
const UNPRINTABLE_PATTERN = /[\p{C}\p{Zl}\p{Zp}]/gu;
const MAX_NAME_CODE_POINTS = 40;
const NUMBER_SEPARATORS_PATTERN = /[\s.]/g;
const ACCOUNT_NUMBER_PATTERN = /^[A-Za-z0-9]{8,64}$/;
const NUMBER_END_LENGTH = 4;

/** 1 to 512 characters from `!` to `~`. */
export function isAccountKey(x: unknown): x is string {
  return typeof x === "string" && ACCOUNT_KEY_PATTERN.test(x);
}

function currencyOf(entry: unknown): string | null {
  const code = get(entry, "currencyCode");
  return typeof code === "string" && CURRENCY_PATTERN.test(code) ? code : null;
}

function nameOf(entry: unknown): string | null {
  const name = get(entry, "name");
  if (typeof name !== "string") return null;
  const cleaned = name.replace(UNPRINTABLE_PATTERN, "").trim();
  const cut = Array.from(cleaned).slice(0, MAX_NAME_CODE_POINTS).join("");
  return cut === "" ? null : cut;
}

function numberEndOf(entry: unknown): string | null {
  const accountNumber = get(entry, "accountNumber");
  if (typeof accountNumber !== "string") return null;
  const compact = accountNumber.replace(NUMBER_SEPARATORS_PATTERN, "");
  return ACCOUNT_NUMBER_PATTERN.test(compact) ? compact.slice(-NUMBER_END_LENGTH) : null;
}

/** Whether the answer reports errors. Every value but absent, null and an empty list counts. */
export function hasErrors(answer: unknown): boolean {
  const errors = get(answer, "errors") ?? null;
  return errors !== null && !(Array.isArray(errors) && errors.length === 0);
}

/** The accounts of an answer that this route supports, in the order of the answer. */
export function readAccountList(
  body: string,
  accountKeyStable: boolean,
): Sb1Result<Sb1AccountList, Sb1ReadError> {
  const parsed = parseJson(body);
  if (!parsed.ok) return invalidResponse("json");
  const entries = get(parsed.value, "accounts");
  if (!Array.isArray(entries)) return invalidResponse("shape");

  const accounts: Sb1Account[] = [];
  const seen = new Set<string>();
  let accountsWithoutKey = 0;
  let accountsWithoutOwner = 0;
  for (const entry of entries as readonly unknown[]) {
    const accountKey = get(entry, "key");
    if (!isAccountKey(accountKey)) {
      accountsWithoutKey += 1;
      continue;
    }
    // Before the owner is looked at: a key that is there twice makes the whole list unusable.
    if (seen.has(accountKey)) return invalidResponse("shape");
    seen.add(accountKey);
    if (!isObject(get(entry, "owner"))) {
      accountsWithoutOwner += 1;
      continue;
    }
    accounts.push({
      accountKey,
      currency: currencyOf(entry),
      name: nameOf(entry),
      numberEnd: numberEndOf(entry),
      matchKey: accountKeyStable ? accountKey : null,
    });
  }
  const incomplete = hasErrors(parsed.value);
  return { ok: true, value: { accounts, accountsWithoutKey, accountsWithoutOwner, incomplete } };
}

/** The JSON text of a number exactly as it is written in the answer; `null` for anything else. */
function numberText(x: unknown): string {
  return x instanceof JsonNumber ? x.source : "null";
}

/** The text to store for the balance of one account: three members of its entry and nothing else. */
export function readBalance(body: string, accountKey: string): Sb1Result<string, Sb1ReadError> {
  const parsed = parseJsonNumbers(body);
  if (!parsed.ok) return invalidResponse("json");
  const entries = get(parsed.value, "accounts");
  if (!Array.isArray(entries)) return invalidResponse("shape");

  const matches = (entries as readonly unknown[]).filter((e) => get(e, "key") === accountKey);
  if (matches.length === 0) return { ok: false, error: { kind: "account-not-listed" } };
  if (matches.length > 1) return invalidResponse("shape");
  const [entry] = matches;
  const balance = numberText(get(entry, "balance"));
  const available = numberText(get(entry, "availableBalance"));
  const currency = JSON.stringify(currencyOf(entry));
  return {
    ok: true,
    value: `{"balance":${balance},"availableBalance":${available},"currencyCode":${currency}}`,
  };
}
