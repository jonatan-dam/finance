// `runCheckCommand` (SPEC.md § Check command): the steps in the order of § Order of a command, the exit code, and what
// happens after an exception. Everything from the process is injected.
import { loadData } from "../facts/index.js";
import { checkBalances, findTransfers } from "../reconcile/index.js";
import type { Store } from "../store/index.js";
import { taxCardGap } from "../tax/index.js";
import { checkImport } from "./import-progress.js";
import {
  type AccountImportCheck,
  accountLines,
  ERR_PREFIX,
  importLine,
  needsAttention,
  NO_ACCOUNT,
  safeWriter,
  type TaxCardCheck,
  taxCardLine,
  transferLines,
  UNEXPECTED,
  type WriteLine,
} from "./output.js";
import { openConfiguredStore, readStart, type Start } from "./start.js";
import type { CheckCommandIo } from "./types.js";

type ExitCode = 0 | 1 | 2;

/** What a command writes on `out`, complete before the first line is written, and its exit code. */
type Report = { readonly lines: readonly string[]; readonly code: 0 | 2 };

/**
 * Checks the stored balances, finds the transfers, reads the imports if asked for and computes the tax-card gap; resolves
 * with the exit code. Never rejects.
 */
export async function runCheckCommand(io: CheckCommandIo): Promise<ExitCode> {
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);
  try {
    return await run(io, out, err);
  } catch {
    // Nothing of the exception is read.
    err(UNEXPECTED);
    return 1;
  }
}

function refused(err: WriteLine, lines: readonly string[]): 1 {
  for (const line of lines) err(line);
  return 1;
}

async function run(io: CheckCommandIo, out: WriteLine, err: WriteLine): Promise<ExitCode> {
  const start = readStart(io);
  if (!start.ok) return refused(err, start.error);
  const { config, showAmounts } = start.value;

  let checked: Report;
  if (config.accounts.length === 0) {
    checked = { lines: [NO_ACCOUNT], code: 0 };
  } else {
    const store = await openConfiguredStore(io, config);
    if (!store.ok) return refused(err, store.error);
    try {
      // Awaited here, so that the store stays open during the check.
      checked = await check(store.value, start.value);
    } finally {
      closeQuietly(store.value);
    }
  }

  // Every refusal is ruled out and the store is closed. Nothing is written before this has succeeded.
  const report = withTaxCard(checked, checkTaxCard(io.dataDir, config), showAmounts);
  for (const line of report.lines) out(line);
  return report.code;
}

/** Step 8. The error of `loadData` is never read: its issues hold paths. */
function checkTaxCard(dataDir: string, { tax }: Start["config"]): TaxCardCheck {
  const data = loadData(dataDir);
  if (!data.ok) return { kind: "error", code: "data-not-loaded" };
  return taxCardGap(data.value, tax);
}

/** The report with the line of the tax card as the last one; only `error` changes the code. Pure. */
const withTaxCard = (report: Report, taxCard: TaxCardCheck, showAmounts: boolean): Report => ({
  lines: [...report.lines, taxCardLine(taxCard, showAmounts)],
  code: taxCard.kind === "error" ? 2 : report.code,
});

/** Step 7: the lines of the accounts, of the imports if asked for and of the transfers, and the code that they give. */
async function check(store: Store, start: Start): Promise<Report> {
  const { config, showAmounts, showTransfers, showImports } = start;
  const checks = await checkBalances(store.imports, config);
  const transfers = await findTransfers(store.imports, config);
  const imports = showImports ? await checkImports(store, config) : [];
  const attention =
    checks.some(needsAttention) ||
    transfers.kind === "error" ||
    imports.some(({ result }) => result.kind === "error");
  return {
    lines: [
      ...checks.flatMap((account) => accountLines(account, showAmounts)),
      ...imports.map(importLine),
      ...transferLines(transfers, showTransfers),
    ],
    code: attention ? 2 : 0,
  };
}

/** The import of every configured account, one after the other in config order. */
async function checkImports(
  store: Store,
  { accounts }: Start["config"],
): Promise<readonly AccountImportCheck[]> {
  const checks: AccountImportCheck[] = [];
  for (const { id } of accounts) checks.push(await checkImport(store.imports, id));
  return checks;
}

function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch {
    // the result does not depend on how the file was closed
  }
}
