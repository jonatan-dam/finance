// Helpers for the src/consent-command tests (T073; src/consent-command/SPEC.md § Stored document, § Start of
// a command, § Synthetic examples). Test code only; nothing here is the implementation. Every id, date and
// fact is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import type { EnableBankingConfig } from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { type FactIndex, type FactUnit, parseFacts } from "../../src/facts/index.js";
import { docOf, fact, unknownFact, valueOf } from "./facts.js";
import { clone, type JsonObject, readJson } from "./json.js";

// ---- Facts and config of the examples O1 to O8 ----

/** A valid facts file with exactly the six facts of the setup. */
export const FACTS_FILE = "fixtures/consent-command/facts.json";

/** The six facts in the order of the table, without `enable_banking.api.`. */
export const KEYS = [
  "base_url",
  "jwt_issuer",
  "jwt_audience",
  "jwt_max_lifetime_seconds",
  "rate_limited_codes",
  "consent_expired_codes",
] as const;
export type Key = (typeof KEYS)[number];

export const factId = (key: Key): string => `enable_banking.api.${key}`;

/** One fact of a test: its text (unit `text`), its text and unit, or null when the file does not have it. */
export type Change = string | { readonly value: string; readonly unit: FactUnit } | null;

const setup = new Map(
  (readJson(FACTS_FILE) as { facts: { id: string; value: string }[] }).facts.map((f) => [
    f.id,
    f.value,
  ]),
);

/** The setup's facts with `changes`, through `parseFacts`. The text "unknown" makes an unknown fact. */
export function factsWith(changes: Partial<Record<Key, Change>> = {}): FactIndex {
  const facts = KEYS.flatMap((key): JsonObject[] => {
    const id = factId(key);
    const change = changes[key] === undefined ? (setup.get(id) ?? null) : changes[key];
    if (change === null) return [];
    const { value, unit } =
      typeof change === "string" ? { value: change, unit: "text" as const } : change;
    return [value === "unknown" ? unknownFact(id, unit) : fact(id, { value, unit })];
  });
  return valueOf(parseFacts(docOf(facts), "synthetic-facts.json"));
}

/** The config of the setup. */
export const CONFIG: EnableBankingConfig = {
  redirect_url: "https://app.example/consent/callback",
  max_retries: 2,
  retry_backoff_ms: 1000,
  max_pages: 50,
  request_timeout_ms: 10_000,
};

// ---- Stored documents (§ Stored document) ----

export type StoredLink = { accountId: string; uid: string; matchKey: string | null };
export type StoredSession = { sessionId: string; validUntil: string };
export type StoredCurrent = StoredSession & { id: string; links: StoredLink[] };
/** The stored form as the SPEC gives it, mutable for tests. */
export type StoredDoc = {
  current: StoredCurrent | null;
  toEnd: StoredSession[];
  mayBeOpen: string[];
};
/** A document whose `current` is not null. */
export type UsedDoc = StoredDoc & { current: StoredCurrent };

/** A fresh copy of document D of the examples I1 to I10. */
export function docD(): UsedDoc {
  const file = readJson("fixtures/consent-command/stored-consent.json") as JsonObject;
  return clone(file.document as JsonObject) as unknown as UsedDoc;
}

/** D with one entry in `toEnd` and one in `mayBeOpen`, so that every part of the form is there. */
export function fullDoc(): UsedDoc {
  return {
    ...docD(),
    toEnd: [{ sessionId: "S-0", validUntil: "2026-04-01T00:00:00.000Z" }],
    mayBeOpen: ["2026-04-02T00:00:00.000Z"],
  };
}

/** The empty document: what a revoke leaves once every session has ended. */
export const emptyDoc = (): StoredDoc => ({ current: null, toEnd: [], mayBeOpen: [] });
