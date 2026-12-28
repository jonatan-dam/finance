// Helpers for the src/store Investment entries tests (T137; src/store/SPEC.md § Investment entries and § Encryption).
// Test code only; nothing here is the implementation. The test seals and opens blobs itself, by the SPEC's format, so
// it can build a version-6 store and rows that the store must refuse. Every id, day and amount is synthetic.
import { type ChildProcess, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Reply, Request } from "./investment-entries-child.js";
import { makeVersion5Store, MIGRATION_6_SQL, putLoanRow, sealEntry } from "./loan-balances.js";
import { openForTest, sealForTest, subkey } from "./pushed-lists.js";
import { withRaw } from "./scenarios.js";

// ---- Schema (§ Investment entries, migration 7) ----

export const MIGRATION_7_SQL = `
CREATE TABLE investment_entries (
  number INTEGER PRIMARY KEY CHECK (number >= 1),
  document BLOB NOT NULL
) WITHOUT ROWID;
`;

/** The loan and the document of the entered balance that `makeVersion6Store` writes. */
export const BALANCE_LOAN = "loan-a";
export const balanceDocument = () => ({ _synthetic: true, day: "2030-01-31", balance: 110_000 });

/**
 * A version-6 store at `path`, made by the test: a version-5 store with a row in every table, the table of
 * migration 6 with one entered balance, and any `extraSql`; `user_version` 6.
 */
export function makeVersion6Store(
  path: string,
  key: Uint8Array,
  scenario: Parameters<typeof makeVersion5Store>[2],
  list: Parameters<typeof makeVersion5Store>[3],
  extraSql = "",
): void {
  makeVersion5Store(path, key, scenario, list, MIGRATION_6_SQL + extraSql);
  const blob = sealEntry(key, BALANCE_LOAN, 1, JSON.stringify(balanceDocument()));
  putLoanRow(path, { loanId: BALANCE_LOAN, number: 1, blob });
  withRaw(path, (db) => {
    db.exec("PRAGMA user_version = 6");
  });
}

// ---- Sealing by the SPEC (§ Investment entries, Encryption) ----

const INFO = "finance-store/investment-entry/v1";

/** The associated data of an entry: `"investment-entry\0" + number`. */
export const investmentAad = (number: number): string => `investment-entry\0${String(number)}`;

/** A blob sealed by the test for one entry, holding exactly `text`. */
export const sealInvestment = (key: Uint8Array, number: number, text: string): Buffer =>
  sealForTest(subkey(key, INFO), text, investmentAad(number));

/** The plain text of a stored blob, opened by the test; null when it does not open. */
export const openInvestment = (key: Uint8Array, number: number, blob: Uint8Array): string | null =>
  openForTest(subkey(key, INFO), blob, investmentAad(number));

// ---- Raw rows ----

export type InvestmentRow = { readonly number: number; readonly blob: Buffer };

/** Every row of `investment_entries`, by number, read through a separate connection. */
export function investmentRows(path: string): InvestmentRow[] {
  return withRaw(
    path,
    (db) =>
      db
        .prepare("SELECT number, document FROM investment_entries ORDER BY number")
        .all()
        .map((r) => ({
          number: r.number as number,
          blob: Buffer.from(r.document as Uint8Array),
        })),
    true,
  );
}

/** The row of one entry; fails the test when there is none. */
export function investmentRow(path: string, number: number): InvestmentRow {
  const row = investmentRows(path).find((r) => r.number === number);
  if (row === undefined) throw new Error(`no row ${String(number)}`);
  return row;
}

/** Writes (or replaces) one row through a separate connection. */
export function putInvestmentRow(path: string, { number, blob }: InvestmentRow): void {
  withRaw(path, (db) => {
    db.prepare("INSERT OR REPLACE INTO investment_entries (number, document) VALUES (?, ?)").run(
      number,
      blob,
    );
  });
}

/** Removes one row through a separate connection; fails the test when there is none. */
export function removeInvestmentRow(path: string, number: number): void {
  const { changes } = withRaw(path, (db) =>
    db.prepare("DELETE FROM investment_entries WHERE number = ?").run(number),
  );
  if (Number(changes) !== 1) throw new Error(`no row ${String(number)}`);
}

// ---- Other processes that use the store (IS5) ----

export type OtherProcess = { readonly ask: (request: Request) => Promise<Reply> };

type Started = { readonly child: ChildProcess; readonly other: OtherProcess };

async function startProcess(): Promise<Started> {
  const program = fileURLToPath(new URL("./investment-entries-child.ts", import.meta.url));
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
