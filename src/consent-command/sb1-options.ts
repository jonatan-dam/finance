// The options of the login on the SB1 route from facts and config (SPEC.md § Options of the login, T155). An error
// holds the id of the fact and never a part of its value.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { Sb1LoginOptions } from "../adapters/sb1/index.js";
import type { BankConfig, Sb1Config } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { type FactError, readFact, readLifetime } from "./fact-options.js";

/** The text of a fact that says that the login does not take the option. */
const NONE = "none";

const factId = (key: string): string => `sb1.personal_client.${key}`;

/**
 * The rule of the adapter (src/adapters/sb1/SPEC.md § Options and facts), which it does not export: https, no user,
 * password, `?` or `#`, and written as `URL` writes it. The text itself is searched, because `URL` drops an empty query.
 */
function parseAddress(text: string): string | undefined {
  if (/[?#]/.test(text)) return undefined;
  const url = URL.parse(text);
  const usable =
    url?.protocol === "https:" && url.username === "" && url.password === "" && url.href === text;
  return usable ? text : undefined;
}

const parseAuthentication = (text: string): "body" | "basic" | undefined =>
  text === "body" || text === "basic" ? text : undefined;

/** Words of the characters that a scope may have (RFC 6749 § 3.3), with one space between them. */
function parseScope(text: string): string | null | undefined {
  if (text === NONE) return null;
  return /^[!#-[\]-~]+(?: [!#-[\]-~]+)*$/.test(text) ? text : undefined;
}

/** The name of a field or parameter. */
function parseName(text: string): string | null | undefined {
  if (text === NONE) return null;
  return /^[A-Za-z0-9._-]{1,64}$/.test(text) ? text : undefined;
}

function parseCodes(text: string): readonly string[] | undefined {
  const codes = text.split(" ");
  const valid = codes.every((code) => /^[A-Za-z][A-Za-z0-9_.-]*$/.test(code));
  return valid && new Set(codes).size === codes.length ? codes : undefined;
}

/** The options of the login from facts and config; for every command that uses this route. Pure. */
export function sb1LoginOptions(
  facts: FactIndex,
  config: Sb1Config,
  bank: BankConfig,
): MoneyResult<Sb1LoginOptions, FactError | { readonly kind: "bank-key-missing" }> {
  // In the order of the SPEC's table: the first fact that fails is the one reported.
  const authorizeUrl = readFact(facts, factId("api.authorize_url"), parseAddress);
  if (!authorizeUrl.ok) return authorizeUrl;
  const tokenUrl = readFact(facts, factId("api.token_url"), parseAddress);
  if (!tokenUrl.ok) return tokenUrl;
  const clientAuthentication = readFact(
    facts,
    factId("api.client_authentication"),
    parseAuthentication,
  );
  if (!clientAuthentication.ok) return clientAuthentication;
  const scope = readFact(facts, factId("api.login_scope"), parseScope);
  if (!scope.ok) return scope;
  const parameter = readFact(facts, factId("api.bank_parameter"), parseName);
  if (!parameter.ok) return parameter;
  const grantRefusedCodes = readFact(facts, factId("api.grant_refused_codes"), parseCodes);
  if (!grantRefusedCodes.ok) return grantRefusedCodes;
  const accessTokenMinutes = readLifetime(facts, factId("access_token_lifetime"), "minutes");
  if (!accessTokenMinutes.ok) return accessTokenMinutes;
  const refreshTokenDays = readLifetime(facts, factId("refresh_token_lifetime"), "days");
  if (!refreshTokenDays.ok) return refreshTokenDays;

  // These two are never an error: without a clear answer the app counts on the shorter period.
  const rollsForward = readFact(facts, factId("refresh_rolls_forward"), (text) => text === "yes");
  const endField = readFact(facts, factId("api.refresh_end_field"), parseName);

  let bankParameter: Sb1LoginOptions["bankParameter"] = null;
  if (parameter.value !== null) {
    if (bank.bank_key === undefined) return { ok: false, error: { kind: "bank-key-missing" } };
    bankParameter = { name: parameter.value, value: bank.bank_key };
  }
  return {
    ok: true,
    value: {
      authorizeUrl: authorizeUrl.value,
      tokenUrl: tokenUrl.value,
      clientAuthentication: clientAuthentication.value,
      scope: scope.value,
      bankParameter,
      accessTokenMinutes: accessTokenMinutes.value,
      refreshTokenDays: refreshTokenDays.value,
      refreshRollsForward: rollsForward.ok && rollsForward.value,
      refreshEndField: endField.ok ? endField.value : null,
      grantRefusedCodes: grantRefusedCodes.value,
      requestTimeoutMs: config.request_timeout_ms,
    },
  };
}
