// A second process for the Loan balances tests (src/store/loan-balances.test.ts, T128). Started by
// `withTwoProcesses` in loan-balances.ts, it answers each request with one message. Test code only; all data is
// synthetic.
//
// Runs on Node's native type stripping. Imports in src use `.js` specifiers, so a resolve hook retries a
// failed relative one with `.ts`, as tests/helpers/work-folder-child.ts does.
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { Store } from "../../src/store/index.js";

export type Request =
  /** Opens the store; the key is sent as a list of bytes. */
  | {
      readonly do: "open";
      readonly path: string;
      readonly key: readonly number[];
      readonly busyTimeoutMs: number;
    }
  /** Adds the documents one after the other to the loan. */
  | { readonly do: "add"; readonly loanId: string; readonly documents: readonly unknown[] }
  /** Inserts a row in a transaction, answers while it holds the write lock, and commits `holdMs` later. */
  | {
      readonly do: "hold-insert";
      readonly path: string;
      readonly loanId: string;
      readonly number: number;
      readonly blobHex: string;
      readonly holdMs: number;
    };

/** What each `add` gave, or that the request is done, or the text of an error. */
export type Reply =
  { readonly results: readonly unknown[] } | { readonly done: true } | { readonly threw: string };

const JS = ".js";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (e) {
      if (specifier.startsWith(".") && specifier.endsWith(JS))
        return nextResolve(`${specifier.slice(0, -JS.length)}.ts`, context);
      throw e;
    }
  },
});

const { openStore } = await import("../../src/store/index.js");

let store: Store | null = null;

/** Sends one message, and runs `sent` when it is on its way. */
const reply = (message: Reply, sent: () => void = () => undefined): void => {
  process.send?.(message, undefined, undefined, sent);
};

async function answer(request: Request): Promise<void> {
  if (request.do === "open") {
    const { path, key, busyTimeoutMs } = request;
    const options = { path, key: Uint8Array.from(key), busyTimeoutMs, maxScenarioBytes: 65_536 };
    const opened = await openStore(options);
    if (!opened.ok) throw new Error(`openStore failed: ${opened.error.kind}`);
    store = opened.value;
    reply({ done: true });
  } else if (request.do === "add") {
    if (store === null) throw new Error("no store is open");
    const results: unknown[] = [];
    for (const document of request.documents)
      results.push(await store.loanBalances.add(request.loanId, document));
    reply({ results });
  } else {
    const db = new DatabaseSync(request.path);
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO loan_balances (loan_id, number, document) VALUES (?, ?, ?)").run(
      request.loanId,
      request.number,
      Buffer.from(request.blobHex, "hex"),
    );
    reply({ done: true }, () => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, request.holdMs);
      db.exec("COMMIT");
      db.close();
    });
  }
}

process.on("message", (request: Request) => {
  answer(request).catch((e: unknown) => {
    reply({ threw: String(e) });
  });
});
process.on("disconnect", () => {
  process.exit(0);
});
reply({ done: true });
