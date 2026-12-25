// One bank's consent and links for an import run (SPEC.md § Reading for an import, T073). Results are built
// field by field, so no session id or match key of the stored document can come along.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository } from "../store/index.js";
import { checkStored } from "./stored-document.js";
import type { BankConsent } from "./types.js";

/** Reads one bank's consent from the store; for the import command. Never writes. */
export async function readBankConsent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>> {
  // A wrong bank id rejects here with the store's RangeError, and the caller gets it as it is.
  const record = await consents.get(bankId);
  if (!record.ok) return { ok: false, error: { kind: "storage" } };
  const stored = checkStored(record.value);
  if (stored === null) return { ok: false, error: { kind: "stored-invalid" } };
  const { current } = stored;
  if (current === null) return { ok: true, value: { consent: null, links: [] } };

  const uids = new Map(current.links.map((link) => [link.accountId, link.uid]));
  // A Set keeps the first place of an id that is asked for twice.
  const links = [...new Set(accountIds)].flatMap((accountId) => {
    const uid = uids.get(accountId);
    return uid === undefined ? [] : [{ accountId, uid }];
  });
  return {
    ok: true,
    value: { consent: { id: current.id, validUntil: new Date(current.validUntil) }, links },
  };
}
