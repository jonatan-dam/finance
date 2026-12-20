// The program that takes the place of the Actual library in the tests of the library process
// (src/actual-sync/library.*.test.ts, T054). Test code only; all data is invented.
//
// It runs in the process that `libraryStarter` starts, with that process's limits, and calls the app's own
// `serveLibrary`. `standIn` in library.ts writes the small file that starts it. It normally answers from
// accounts and entries in memory, as the library would. `steps` makes single calls misbehave.
import { spawnSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/actual-sync
import type { ActualAccount, ActualEntry, ClientResult } from "../../src/actual-sync/index.js";
import type { LibraryStart, ServeLibrary, ToLibrary } from "./library-types.js";

export type CallName = ToLibrary["call"];

/** What one call does instead of its normal work. */
export type Step =
  /** Gives exactly this result, right or wrong. */
  | { readonly do: "give"; readonly result: unknown }
  /** Never answers, but stays responsive. */
  | { readonly do: "wait" }
  /** Never answers and never lets any other code run. */
  | { readonly do: "loop" }
  /** Throws at once, or gives a promise that rejects, with this text. */
  | { readonly do: "throw" | "reject"; readonly text: string }
  /** Ends the process: normally, with an uncaught exception that has a text, or with SIGKILL. */
  | { readonly do: "exit" | "kill" }
  | { readonly do: "crash"; readonly text: string }
  /** Works normally, and ends the process a moment after the answer. */
  | { readonly do: "answer-then-exit" };

export type StandIn = {
  readonly accounts?: readonly ActualAccount[];
  /** The entries of every account, by Actual account id. */
  readonly entries?: Readonly<Record<string, readonly ActualEntry[]>>;
  /** The first call with this name does the first step, and so on; after the last one, calls work normally. */
  readonly steps?: Readonly<Partial<Record<CallName, readonly Step[]>>>;
  /** Printed on the standard output and the standard error at the start and in every call. */
  readonly prints?: string;
  /** Keeps writing files in the work folder and ignores SIGTERM. */
  readonly stubborn?: boolean;
};

/** Something to try in the process: call `entries` with `probeId(probe)` instead of an account id. */
export type Probe =
  /** What the process was given, as a `Report`. */
  | { readonly try: "report" }
  | { readonly try: "read" | "list" | "write"; readonly path: string }
  | { readonly try: "start-process" | "start-worker" | "load-addon" }
  | { readonly try: "connect"; readonly port: number };

export type Report = {
  readonly pid: number;
  readonly argv: readonly string[];
  readonly execPath: string;
  readonly execArgv: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  /** The type of `process.send`, which only exists with Node's built-in message channel. */
  readonly send: string;
};

const PROBE = "probe:";
export const probeId = (probe: Probe): string => PROBE + JSON.stringify(probe);

/** One call as it reached the stand-in; `CALLS_FILE` in the work folder has one per line, as JSON. */
export type Received = { readonly call: CallName; readonly args: readonly unknown[] };
export const CALLS_FILE = "calls.jsonl";
/** The entries by account, written at every `sync`, as the server would have them. */
export const BUDGET_FILE = "budget.json";

// ---- Probes ----

const codeOf = (e: unknown): string =>
  e instanceof Error && "code" in e ? String(e.code) : String(e);

function connectTo(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.destroy();
      resolve();
    });
    socket.on("error", reject);
  });
}

async function attempt(probe: Exclude<Probe, { try: "report" }>): Promise<void> {
  switch (probe.try) {
    case "read":
      readFileSync(probe.path);
      return;
    case "list":
      readdirSync(probe.path);
      return;
    case "write":
      writeFileSync(probe.path, "written by the stand-in");
      return;
    case "start-process": {
      const { error } = spawnSync(process.execPath, ["--version"]);
      if (error) throw error;
      return;
    }
    case "start-worker":
      await new Worker("", { eval: true }).terminate();
      return;
    case "load-addon":
      // There is no such file: the code tells whether loading was refused or only failed.
      process.dlopen({ exports: {} }, "/no-such-addon.node");
      return;
    case "connect":
      await connectTo(probe.port);
  }
}

/** "ok", the code of the error, or the report as JSON. */
async function outcomeOf(probe: Probe): Promise<string> {
  if (probe.try === "report") {
    const { pid, argv, execPath, execArgv, env } = process;
    const send = typeof process.send;
    return JSON.stringify({ pid, argv, execPath, execArgv, env, cwd: process.cwd(), send });
  }
  try {
    await attempt(probe);
    return "ok";
  } catch (e) {
    return codeOf(e);
  }
}

// ---- The program ----

/** Runs the stand-in. `serveLibrary` is the app's. */
export function runStandIn(config: StandIn, serveLibrary: ServeLibrary): void {
  const budget = new Map(Object.entries(config.entries ?? {}).map(([id, es]) => [id, [...es]]));
  const accounts =
    config.accounts ??
    [...budget.keys()].map((actualAccountId) => ({ actualAccountId, closed: false }));
  const done = new Map<CallName, number>();
  let folder = "";
  let created = 0;

  // The library keeps timers of its own, so the process never ends just because it has nothing to do.
  setInterval(() => undefined, 1_000);

  const print = () => {
    if (config.prints === undefined) return;
    process.stdout.write(`${config.prints}\n`);
    process.stderr.write(`${config.prints}\n`);
    console.warn(config.prints);
  };
  print();

  const FAILED = { ok: false, error: "failed" } as const;

  /** Records the call, does its step if there is one, and otherwise its normal work. */
  function perform<T>(
    call: CallName,
    args: readonly unknown[],
    work: () => ClientResult<T> | Promise<ClientResult<T>>,
  ): Promise<ClientResult<T>> {
    appendFileSync(join(folder, CALLS_FILE), `${JSON.stringify({ call, args })}\n`);
    print();
    const nth = done.get(call) ?? 0;
    done.set(call, nth + 1);
    const step = config.steps?.[call]?.[nth];
    switch (step?.do) {
      case "give":
        return Promise.resolve(step.result as ClientResult<T>);
      case "wait":
        return new Promise(() => undefined);
      case "loop":
        for (;;);
      case "throw":
        throw new Error(step.text);
      case "reject":
        return Promise.reject(new Error(step.text));
      case "exit":
        process.exit(0);
      case "kill":
        process.kill(process.pid, "SIGKILL");
        return new Promise(() => undefined);
      case "crash":
        setImmediate(() => {
          throw new Error(step.text);
        });
        return new Promise(() => undefined);
      case "answer-then-exit":
        setTimeout(() => process.exit(0), 50);
        return Promise.resolve(work());
      case undefined:
        return Promise.resolve(work());
    }
  }

  const change = (actualId: string, how: (found: ActualEntry) => ActualEntry | null) => {
    for (const entries of budget.values()) {
      const at = entries.findIndex((e) => e.actualId === actualId);
      const found = entries[at];
      if (found === undefined) continue;
      const changed = how(found);
      entries.splice(at, 1, ...(changed === null ? [] : [changed]));
      return { ok: true, value: null } as const;
    }
    return FAILED;
  };

  serveLibrary({
    open: (start: LibraryStart) => {
      folder = start.dataDir;
      if (config.stubborn) {
        process.on("SIGTERM", () => undefined);
        let n = 0;
        setInterval(() => {
          n += 1;
          writeFileSync(join(folder, `copy-${String(n)}.txt`), "invented budget data");
        }, 1);
      }
      return perform("open", [start], () => ({ ok: true, value: { serverVersion: "26.12.0" } }));
    },
    accounts: () => perform("accounts", [], () => ({ ok: true, value: accounts })),
    entries: (id) =>
      perform("entries", [id], async () => {
        if (id.startsWith(PROBE)) {
          const outcome = await outcomeOf(JSON.parse(id.slice(PROBE.length)) as Probe);
          const flags = { cleared: true, reconciled: false, split: false, transfer: false };
          const amount = 0 as ActualEntry["amount"];
          const date = "2026-03-01";
          return {
            ok: true,
            value: [{ actualId: "probe", importedId: outcome, amount, date, ...flags }],
          };
        }
        const found = budget.get(id);
        return found === undefined ? FAILED : { ok: true, value: found };
      }),
    create: (id, creates) =>
      perform("create", [id, creates], () => {
        const entries = budget.get(id);
        if (entries === undefined) return FAILED;
        for (const { importedId, date, amount, cleared } of creates) {
          created += 1;
          const actualId = `new-${String(created)}`;
          const flags = { cleared, reconciled: false, split: false, transfer: false };
          entries.push({ actualId, importedId, amount, date, ...flags });
        }
        return { ok: true, value: null };
      }),
    update: (update) =>
      perform("update", [update], () =>
        change(update.actualId, (found) => ({ ...found, ...update.changes })),
      ),
    remove: (entry) => perform("remove", [entry], () => change(entry.actualId, () => null)),
    sync: () =>
      perform("sync", [], () => {
        writeFileSync(join(folder, BUDGET_FILE), JSON.stringify(Object.fromEntries(budget)));
        return { ok: true, value: null };
      }),
  });
}
