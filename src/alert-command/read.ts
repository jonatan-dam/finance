// What the rules need (SPEC.md § Order of a command, steps 7 to 10). One call after the other, in config order. A part
// that cannot be read gets its line at once, and the others still count (§ What still counts).
import type { AccountImport, ConsentEnd, ImportProgress } from "../alerts/index.js";
import type { InstanceConfig } from "../config/index.js";
import { readBankConsent } from "../consent-command/index.js";
import { loadData } from "../facts/index.js";
import { storedImportProgress } from "../ingest/index.js";
import { type AccountBalanceCheck, checkBalances } from "../reconcile/index.js";
import type { Store } from "../store/index.js";
import { type TaxCardGap, taxCardGap } from "../tax/index.js";
import { consentLine, DATA_NOT_LOADED, importLine, type WriteLine } from "./output.js";
import type { AlertCommandIo } from "./types.js";

/** The consent of a bank; null without one. */
type StoredConsent = ConsentEnd | null | "unreadable";

export type Found = {
  /** Only the consents that could be read. */
  readonly consents: readonly (ConsentEnd | null)[];
  readonly balances: readonly AccountBalanceCheck[];
  /** Null when `data/` could not be loaded. */
  readonly gap: TaxCardGap | null;
  /** Only the accounts whose import progress could be read. */
  readonly imports: readonly AccountImport[];
  /** Whether a part could not be read, which gives exit code 2. */
  readonly incomplete: boolean;
};

/** Steps 7 to 10. */
export async function readAll(
  config: InstanceConfig,
  store: Pick<Store, "consents" | "imports">,
  io: Pick<AlertCommandIo, "dataDir">,
  err: WriteLine,
): Promise<Found> {
  const consents = new Map<string, StoredConsent>();
  for (const { id } of config.banks) consents.set(id, await readConsent(store.consents, id, err));

  const imports: AccountImport[] = [];
  for (const { id, bank } of config.accounts) {
    const progress = await readProgress(store.imports, id, err);
    if (progress !== null)
      imports.push({ accountId: id, consentEnd: endOf(consents.get(bank) ?? null), progress });
  }

  const balances = await checkBalances(store.imports, config);

  // The error of `loadData` is never read: its issues hold paths.
  const data = loadData(io.dataDir);
  if (!data.ok) err(DATA_NOT_LOADED);

  const stored = [...consents.values()];
  const readable = stored.filter((consent) => consent !== "unreadable");
  return {
    consents: readable,
    balances,
    gap: data.ok ? taxCardGap(data.value, config.tax) : null,
    imports,
    incomplete:
      !data.ok || readable.length < stored.length || imports.length < config.accounts.length,
  };
}

const endOf = (consent: StoredConsent): AccountImport["consentEnd"] =>
  consent === null || consent === "unreadable" ? consent : consent.validUntil;

async function readConsent(
  consents: Store["consents"],
  bankId: string,
  err: WriteLine,
): Promise<StoredConsent> {
  let code: "storage" | "stored-invalid" = "storage";
  try {
    const read = await readBankConsent(consents, bankId, []);
    if (read.ok) return read.value.consent;
    code = read.error.kind;
  } catch {
    // a call that rejects counts as `storage`
  }
  err(consentLine(bankId, code));
  return "unreadable";
}

/** Null when it cannot be read. A stored state that is not valid is a progress of its own: the import has stopped. */
async function readProgress(
  imports: Store["imports"],
  accountId: string,
  err: WriteLine,
): Promise<ImportProgress | null> {
  try {
    const read = await storedImportProgress(imports, accountId);
    if (read.ok) return read.value;
    if (read.error.kind === "stored-invalid") return { kind: "stored-invalid" };
  } catch {
    // a call that rejects gets the same line
  }
  err(importLine(accountId));
  return null;
}
