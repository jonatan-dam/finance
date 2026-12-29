// Helpers for the src/store Loan balances tests (T128; src/store/SPEC.md § Loan balances and § Encryption). Test
// code only; nothing here is the implementation. The test seals and opens blobs itself, by the SPEC's format, so
// it can build a version-5 store and rows that the store must refuse. Every loan id, day and amount is synthetic.
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Reply, Request } from "./loan-balances-child.js";
import { openForTest, sealForTest, subkey } from "./pushed-lists.js";
import { withRaw } from "./scenarios.js";
import { makeVersion4Store, MIGRATION_5_SQL, sealAlerts } from "./sent-alerts.js";

// ---- Schema (§ Loan balances, migration 6) ----

export const MIGRATION_6_SQL = `
CREATE TABLE loan_balances (
  loan_id TEXT NOT NULL, number INTEGER NOT NULL CHECK (number >= 1), document BLOB NOT NULL,
  PRIMARY KEY (loan_id, number)
) WITHOUT ROWID;
`;

/** The list of sent alerts that `makeVersion5Store` writes, at revision 1. */
export const ALERT_KEYS: readonly string[] = ["consent-ending:14:c1", "other:x"];

/**
 * A version-5 store at `path`, made by the test: a version-4 store with a row in every table, the table of
 * migration 5 with one list, and any `extraSql`; `user_version` 5.
 */
export function makeVersion5Store(
  path: string,
  key: Uint8Array,
  scenario: Parameters<typeof makeVersion4Store>[2],
  list: Parameters<typeof makeVersion4Store>[3],
  extraSql = "",
): void {
  makeVersion4Store(path, key, scenario, list, MIGRATION_5_SQL + extraSql);
  withRaw(path, (db) => {
    db.prepare("INSERT INTO sent_alerts (id, revision, document) VALUES (1, 1, ?)").run(
      sealAlerts(key, 1, JSON.stringify(ALERT_KEYS)),
    );
    db.exec("PRAGMA user_version = 5");
  });
}

// ---- Sealing by the SPEC (§ Loan balances, Encryption) ----

const INFO = "finance-store/loan-balance/v1";

/** The associated data of an entry: `"loan-balance\0" + loanId + "\0" + number`. */
export const entryAad = (loanId: string, number: number): string =>
  `loan-balance\0${loanId}\0${String(number)}`;

/** A blob sealed by the test for one entry, holding exactly `text`. */
export const sealEntry = (key: Uint8Array, loanId: string, number: number, text: string): Buffer =>
  sealForTest(subkey(key, INFO), text, entryAad(loanId, number));

/** The plain text of a stored blob, opened by the test; null when it does not open. */
export const openEntry = (
  key: Uint8Array,
  loanId: string,
  number: number,
  blob: Uint8Array,
): string | null => openForTest(subkey(key, INFO), blob, entryAad(loanId, number));

// ---- Raw rows ----

export type LoanRow = { readonly loanId: string; readonly number: number; readonly blob: Buffer };

/** Every row of `loan_balances`, or those of one loan, by loan id and number, read through a separate connection. */
export function loanRows(path: string, loanId?: string): LoanRow[] {
  const rows = withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT loan_id, number, document FROM loan_balances ORDER BY loan_id, number")
        .all()
        .map((r) => ({
          loanId: r.loan_id as string,
          number: r.number as number,
          blob: Buffer.from(r.document as Uint8Array),
        })),
    true,
  );
  return loanId === undefined ? rows : rows.filter((row) => row.loanId === loanId);
}

/** The row of one entry; fails the test when there is none. */
export function loanRow(path: string, loanId: string, number: number): LoanRow {
  const row = loanRows(path, loanId).find((r) => r.number === number);
  if (row === undefined) throw new Error(`no row ${String(number)} of ${loanId}`);
  return row;
}

/** Writes (or replaces) one row through a separate connection. */
export function putLoanRow(path: string, { loanId, number, blob }: LoanRow): void {
  withRaw(path, (db) => {
    db.prepare(
      "INSERT OR REPLACE INTO loan_balances (loan_id, number, document) VALUES (?, ?, ?)",
    ).run(loanId, number, blob);
  });
}

/** Removes one row through a separate connection; fails the test when there is none. */
export function removeLoanRow(path: string, loanId: string, number: number): void {
  const { changes } = withRaw(path, (db) =>
    db.prepare("DELETE FROM loan_balances WHERE loan_id = ? AND number = ?").run(loanId, number),
  );
  if (Number(changes) !== 1) throw new Error(`no row ${String(number)} of ${loanId}`);
}

// ---- Other processes that use the store (LB4) ----

/** Time limit for a test that starts processes. */
export const PATIENCE_MS = 60_000;

export type OtherProcess = { readonly ask: (request: Request) => Promise<Reply> };

type Started = { readonly child: ChildProcess; readonly other: OtherProcess };

async function startProcess(): Promise<Started> {
  const program = fileURLToPath(new URL("./loan-balances-child.ts", import.meta.url));
  const child = spawn(process.execPath, [program], {
    env: {},
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let errors = "";
  child.stderr?.setEncoding("utf8").on("data", (text: string) => (errors += text));
  const nextReply = () =>
    new Promise<Reply>((resolve, reject) => {
      const onClose = () => {
        reject(new Error(`the other process ended without an answer:\n${errors}`));
      };
      child.once("close", onClose);
      child.once("message", (reply) => {
        child.off("close", onClose);
        resolve(reply as Reply);
      });
    });
  const ask = (request: Request) => {
    const reply = nextReply();
    child.send(request);
    return reply;
  };
  await nextReply();
  return { child, other: { ask } };
}

/** Runs `f` with two other processes that wait for requests, and ends them afterwards. */
export async function withTwoProcesses(
  f: (one: OtherProcess, two: OtherProcess) => Promise<void>,
): Promise<void> {
  const started: Started[] = [];
  try {
    const one = await startProcess();
    started.push(one);
    const two = await startProcess();
    started.push(two);
    await f(one.other, two.other);
  } finally {
    for (const { child } of started) child.kill("SIGKILL");
  }
}
