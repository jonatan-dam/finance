// The adapter's options from facts and config (SPEC.md § Start of a command, T073). An error holds the id of the
// fact and never a part of its value.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { EbOptions } from "../adapters/enable-banking/index.js";
import type { EnableBankingConfig } from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { allFacts, asText, type FactIndex } from "../facts/index.js";

type FactError = { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string };

/** The longest lifetime the app gives a token; a technical constant (SPEC § Start of a command), not a fact. */
const JWT_LIFETIME_SECONDS = 3600;

/** The option in the text of the fact `enable_banking.api.<key>`; `parse` gives null when the form is wrong. */
function readFact<T>(
  facts: FactIndex,
  key: string,
  parse: (text: string) => T | null,
): MoneyResult<T, FactError> {
  const id = `enable_banking.api.${key}`;
  // Not getFact, which throws: the facts file is input, so an id that it does not have is a normal error.
  const fact = allFacts(facts).find((f) => f.id === id);
  if (fact === undefined) return { ok: false, error: { kind: "fact-unknown", id } };
  const text = asText(fact);
  if (!text.ok) {
    const kind = text.error.kind === "unknown-value" ? "fact-unknown" : "fact-invalid";
    return { ok: false, error: { kind, id } };
  }
  const value = parse(text.value);
  if (value === null) return { ok: false, error: { kind: "fact-invalid", id } };
  return { ok: true, value };
}

/** The text before the first white space, when it is an https origin written exactly as its URL gives it. */
function parseOrigin(text: string): string | null {
  const [origin = ""] = text.split(/\s/, 1);
  if (!URL.canParse(origin)) return null;
  const url = new URL(origin);
  return url.protocol === "https:" && url.origin === origin ? origin : null;
}

function parseWord(text: string): string | null {
  return /^\S+$/.test(text) ? text : null;
}

/** Very many digits become Infinity, of which the smaller value is still the constant. */
function parseLifetime(text: string): number | null {
  return /^[1-9][0-9]*$/.test(text) ? Math.min(Number(text), JWT_LIFETIME_SECONDS) : null;
}

function parseCodes(text: string): readonly string[] | null {
  const codes = text.split(" ");
  const valid = codes.every((code) => /^[A-Z][A-Z0-9_]*$/.test(code));
  return valid && new Set(codes).size === codes.length ? codes : null;
}

/** The adapter's options from facts and config; for every command that uses the aggregator. Pure. */
export function aggregatorOptions(
  facts: FactIndex,
  config: EnableBankingConfig,
): MoneyResult<EbOptions, FactError> {
  // In the order of the SPEC's table: the first fact that fails is the one reported.
  const baseUrl = readFact(facts, "base_url", parseOrigin);
  if (!baseUrl.ok) return baseUrl;
  const jwtIssuer = readFact(facts, "jwt_issuer", parseWord);
  if (!jwtIssuer.ok) return jwtIssuer;
  const jwtAudience = readFact(facts, "jwt_audience", parseWord);
  if (!jwtAudience.ok) return jwtAudience;
  const jwtLifetimeSeconds = readFact(facts, "jwt_max_lifetime_seconds", parseLifetime);
  if (!jwtLifetimeSeconds.ok) return jwtLifetimeSeconds;
  const rateLimitedCodes = readFact(facts, "rate_limited_codes", parseCodes);
  if (!rateLimitedCodes.ok) return rateLimitedCodes;
  const consentExpiredCodes = readFact(facts, "consent_expired_codes", parseCodes);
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
