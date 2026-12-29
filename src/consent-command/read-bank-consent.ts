// One bank's consent and links for an import run (SPEC.md § Reading for an import, T073, T155). Results are built
// field by field, so no session id, token or match key of the stored document can come along.
import type { MoneyResult } from "../core/index.js";
import type { ConsentRepository } from "../store/index.js";
import { readStored } from "./stored-access.js";
import type { BankConsent } from "./types.js";

/** `pick` of the link of each account asked for, in their order; an id without a link is left out. */
export function linksFor<Link extends { readonly accountId: string }, Picked>(
  links: readonly Link[],
  accountIds: readonly string[],
  pick: (link: Link) => Picked,
): readonly Picked[] {
  const byId = new Map(links.map((link) => [link.accountId, link]));
  // A Set keeps the first place of an id that is asked for twice.
  return [...new Set(accountIds)].flatMap((accountId) => {
    const link = byId.get(accountId);
    return link === undefined ? [] : [pick(link)];
  });
}

/** Reads one bank's consent from the store; for the import command. Never writes. */
export async function readBankConsent(
  consents: ConsentRepository,
  bankId: string,
  accountIds: readonly string[],
): Promise<MoneyResult<BankConsent, { readonly kind: "storage" | "stored-invalid" }>> {
  // A wrong bank id rejects here with the store's RangeError, and the caller gets it as it is.
  const record = await consents.get(bankId);
  if (!record.ok) return { ok: false, error: { kind: "storage" } };
  const stored = readStored(record.value);
  if (stored === null) return { ok: false, error: { kind: "stored-invalid" } };
  const { current } = stored.document;
  if (current === null) return { ok: true, value: { consent: null, links: [] } };

  // An access of the SB1 route has no uids, so the import over the aggregator finds no linked account.
  const aggregatorLinks =
    stored.kind === "aggregator" ? (stored.document.current?.links ?? []) : [];
  const links = linksFor(aggregatorLinks, accountIds, ({ accountId, uid }) => ({ accountId, uid }));
  return {
    ok: true,
    value: { consent: { id: current.id, validUntil: new Date(current.validUntil) }, links },
  };
}
