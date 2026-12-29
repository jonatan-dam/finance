// The consent and links of an SB1 bank for an import run (SPEC.md § Reading for a run and for the alerts, T155).
// Results are built field by field, so no refresh token, match key or claim can come along.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository } from "../store/index.js";
import { linksFor } from "./read-bank-consent.js";
import { readStored } from "./stored-access.js";
import type { Sb1Consent } from "./types.js";

/** Reads the consent and links of an SB1 bank. Never writes and sends nothing. */
export async function readSb1Consent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<Sb1Consent, { readonly kind: "storage" | "stored-invalid" }>> {
  // A wrong bank id rejects here with the store's RangeError, and the caller gets it as it is.
  const record = await consents.get(bankId);
  if (!record.ok) return { ok: false, error: { kind: "storage" } };
  const stored = readStored(record.value);
  if (stored === null) return { ok: false, error: { kind: "stored-invalid" } };
  // A document of an aggregator bank has nothing that this route can use.
  const current = stored.kind === "sb1" ? stored.document.current : null;
  if (current === null) return { ok: true, value: { consent: null, links: [] } };

  const links = linksFor(current.links, accountIds, ({ accountId, accountKey }) => ({
    accountId,
    accountKey,
  }));
  return {
    ok: true,
    value: { consent: { id: current.id, validUntil: new Date(current.validUntil) }, links },
  };
}
