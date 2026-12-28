// `openStore` (SPEC.md § Scenarios › Rules › Open, T015). Errors carry no path, key or library
// message; nothing here logs.
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MoneyResult } from "../core/index.js";
import { checkAbsolutePath, checkBusyTimeout, checkKey, checkPositiveSafeInteger } from "./args.js";
import type { StoreState } from "./calls.js";
import { createConsentRepository } from "./consents.js";
import { createImportRepository } from "./import-data.js";
import { createInvestmentEntryRepository } from "./investment-entries.js";
import { createLoanBalanceRepository } from "./loan-balances.js";
import { createPushedListRepository } from "./pushed-lists.js";
import { createScenarioRepository } from "./scenarios.js";
import {
  countTables,
  KEY_CHECK_NAME,
  readUserVersion,
  runMigration1,
  runMigration2,
  runMigration3,
  runMigration4,
  runMigration5,
  runMigration6,
  runMigration7,
  SUPPORTED_SCHEMA_VERSION,
} from "./schema.js";
import { deriveSubkeys, KEY_BYTES, opensKeyCheck } from "./seal.js";
import { createSentAlertRepository } from "./sent-alerts.js";
import type { OpenStoreOptions, Store, StoreOpenError } from "./types.js";

/** Mode of a directory the store creates. */
const DIR_MODE = 0o700;
/** Mode of a database file the store creates. */
const FILE_MODE = 0o600;

type OpenResult = MoneyResult<Store, StoreOpenError>;

function fail(error: StoreOpenError): OpenResult {
  return { ok: false, error };
}

/** Creates the parent directory and an empty file if missing; never changes existing modes. */
function ensureFile(path: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: DIR_MODE });
  try {
    closeSync(openSync(path, "wx", FILE_MODE));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
}

function closeQuietly(db: DatabaseSync): void {
  try {
    if (db.isOpen) db.close();
  } catch {
    // already failing; the result says why
  }
}

/** Opens (and if needed creates and migrates) the store database, checks the key and returns its repositories. */
// eslint-disable-next-line @typescript-eslint/require-await -- async so argument throws reject
export async function openStore(options: OpenStoreOptions): Promise<OpenResult> {
  checkAbsolutePath(options.path, "path");
  checkKey(options.key, KEY_BYTES);
  checkBusyTimeout(options.busyTimeoutMs);
  checkPositiveSafeInteger(options.maxScenarioBytes, "maxScenarioBytes");
  const { path, busyTimeoutMs, maxScenarioBytes } = options;
  const subkeys = deriveSubkeys(options.key);

  let db: DatabaseSync;
  let version: number;
  try {
    ensureFile(path);
    db = new DatabaseSync(path);
  } catch {
    return fail({ kind: "open-failed" });
  }
  try {
    // Validated above as an integer that SQLite takes; PRAGMA takes no bound parameter.
    db.exec(`PRAGMA busy_timeout = ${String(busyTimeoutMs)}`);
    version = readUserVersion(db);
    if (version === 0) {
      if (countTables(db) !== 0) {
        closeQuietly(db);
        return fail({ kind: "corrupt", reason: "unknown-tables" });
      }
      runMigration1(db, subkeys.keyCheck);
      version = readUserVersion(db);
      if (version === 0) {
        closeQuietly(db);
        return fail({ kind: "open-failed" });
      }
    }
  } catch {
    closeQuietly(db);
    return fail({ kind: "open-failed" });
  }
  if (version > SUPPORTED_SCHEMA_VERSION) {
    closeQuietly(db);
    return fail({ kind: "schema-too-new", found: version, supported: SUPPORTED_SCHEMA_VERSION });
  }
  let blob: unknown;
  try {
    const row = db.prepare("SELECT value FROM store_meta WHERE name = ?").get(KEY_CHECK_NAME);
    blob = row?.value;
  } catch {
    closeQuietly(db);
    return fail({ kind: "open-failed" });
  }
  if (blob === undefined) {
    closeQuietly(db);
    return fail({ kind: "corrupt", reason: "missing-key-check" });
  }
  if (!opensKeyCheck(subkeys.keyCheck, blob)) {
    closeQuietly(db);
    return fail({ kind: "wrong-key" });
  }

  // The missing migrations run only after the key check, so a store opened with a wrong key, or
  // without a key-check row, is left unchanged (S11, S13).
  try {
    if (version < 2) runMigration2(db);
    if (version < 3) runMigration3(db);
    if (version < 4) runMigration4(db);
    if (version < 5) runMigration5(db);
    if (version < 6) runMigration6(db);
    if (version < 7) runMigration7(db);
    if (readUserVersion(db) !== SUPPORTED_SCHEMA_VERSION) {
      closeQuietly(db);
      return fail({ kind: "open-failed" });
    }
  } catch {
    closeQuietly(db);
    return fail({ kind: "open-failed" });
  }

  const state: StoreState = {
    db,
    scenarioKey: subkeys.scenario,
    pushedListKey: subkeys.pushedList,
    importKeys: subkeys.importData,
    consentKey: subkeys.consent,
    sentAlertsKey: subkeys.sentAlerts,
    loanBalanceKey: subkeys.loanBalance,
    investmentEntryKey: subkeys.investmentEntry,
    maxScenarioBytes,
    closed: false,
  };
  const store: Store = {
    scenarios: createScenarioRepository(state),
    pushedLists: createPushedListRepository(state),
    imports: createImportRepository(state),
    consents: createConsentRepository(state),
    sentAlerts: createSentAlertRepository(state),
    loanBalances: createLoanBalanceRepository(state),
    investmentEntries: createInvestmentEntryRepository(state),
    close() {
      if (state.closed) return;
      state.closed = true;
      closeQuietly(db);
    },
  };
  return { ok: true, value: store };
}
