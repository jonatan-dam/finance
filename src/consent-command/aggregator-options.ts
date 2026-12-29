// The adapter's options from facts and config (SPEC.md § Start of a command, T073). An error holds the id of the
// fact and never a part of its value.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions } from "../adapters/enable-banking/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import type { FactIndex } from "../facts/index.js";
import { type FactError, readFact } from "./fact-options.js";

/** The longest lifetime the app gives a token; a technical constant (SPEC § Start of a command), not a fact. */
const JWT_LIFETIME_SECONDS = 3600;

const factId = (key: string): string => `enable_banking.api.${key}`;

/** The text before the first white space, when it is an https origin written exactly as its URL gives it. */
function parseOrigin(text: string): string | undefined {
  const [origin = ""] = text.split(/\s/, 1);
  if (!URL.canParse(origin)) return undefined;
  const url = new URL(origin);
  return url.protocol === "https:" && url.origin === origin ? origin : undefined;
}

function parseWord(text: string): string | undefined {
  return /^\S+$/.test(text) ? text : undefined;
}

/** Very many digits become Infinity, of which the smaller value is still the constant. */
function parseLifetime(text: string): number | undefined {
  return /^[1-9][0-9]*$/.test(text) ? Math.min(Number(text), JWT_LIFETIME_SECONDS) : undefined;
}

function parseCodes(text: string): readonly string[] | undefined {
  const codes = text.split(" ");
  const valid = codes.every((code) => /^[A-Z][A-Z0-9_]*$/.test(code));
  return valid && new Set(codes).size === codes.length ? codes : undefined;
}

/** The adapter's options from facts and config; for every command that uses the aggregator. Pure. */
export function aggregatorOptions(
  facts: FactIndex,
  config: EnableBankingConfig,
): MoneyResult<EbOptions, FactError> {
  // In the order of the SPEC's table: the first fact that fails is the one reported.
  const baseUrl = readFact(facts, factId("base_url"), parseOrigin);
  if (!baseUrl.ok) return baseUrl;
  const jwtIssuer = readFact(facts, factId("jwt_issuer"), parseWord);
  if (!jwtIssuer.ok) return jwtIssuer;
  const jwtAudience = readFact(facts, factId("jwt_audience"), parseWord);
  if (!jwtAudience.ok) return jwtAudience;
  const jwtLifetimeSeconds = readFact(facts, factId("jwt_max_lifetime_seconds"), parseLifetime);
  if (!jwtLifetimeSeconds.ok) return jwtLifetimeSeconds;
  const rateLimitedCodes = readFact(facts, factId("rate_limited_codes"), parseCodes);
  if (!rateLimitedCodes.ok) return rateLimitedCodes;
  const consentExpiredCodes = readFact(facts, factId("consent_expired_codes"), parseCodes);
  if (!consentExpiredCodes.ok) return consentExpiredCodes;
  return {
    ok: true,
    value: {
      baseUrl: baseUrl.value,
      jwtIssuer: jwtIssuer.value,
      jwtAudience: jwtAudience.value,
      jwtLifetimeSeconds: jwtLifetimeSeconds.value,
      rateLimitedCodes: rateLimitedCodes.value,
      consentExpiredCodes: consentExpiredCodes.value,
      maxRetries: config.max_retries,
      retryBackoffMs: config.retry_backoff_ms,
      maxPages: config.max_pages,
      requestTimeoutMs: config.request_timeout_ms,
    },
  };
}
