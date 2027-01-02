// The demo (SPEC § Startup, Demo, T032; plan D13, D14): the page with synthetic data in a temporary
// directory of its own. This is the one file of the module that writes to disk itself, and only there. Besides
// run.ts it is the only one that opens a store: its own new one, to add invented investment entries (T141).

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../config/index.js";
import { openStore } from "../store/index.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import { refuse, refuseUnexpected, type RunIo, runPlannerWeb } from "./run.js";

/**
 * What the demo takes from the process. It has no `env`: the demo never sees the instance's paths. The
 * synthetic example files are read from `repoDir`.
 */
export type DemoIo = Omit<RunIo, "env" | "stdoutIsTerminal"> & {
  /** Absolute path in which the demo makes its own temporary directory. */
  readonly tempRoot: string;
};

const DIR_PREFIX = "finance-demo-";
/** Set with `chmod`, so that the modes do not depend on the umask. */
const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

const REF_PREFIX = "secret:";

/** The parts of a source file that the demo looks at itself. */
type SourceDocument = {
  readonly _synthetic?: unknown;
  readonly documents?: unknown;
  store?: { tables_dir?: unknown };
};

function writePrivate(path: string, content: string): void {
  writeFileSync(path, content, { flag: "wx", mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
}

/** What the demo goes on with after its files are written. */
type Prepared = {
  readonly env: RunIo["env"];
  readonly storePath: string;
  /** The store's key; `addEntries` overwrites it. */
  readonly key: Uint8Array;
  /** The invented investment entries. They go into the store only, never into a file. */
  readonly documents: readonly unknown[];
};

/** Writes the demo's files into `dir`; null, with nothing written, when a source is not synthetic. */
function writeFiles(dir: string, { repoDir, randomBytes }: DemoIo): Prepared | null {
  const fixtures = join(repoDir, "fixtures", "planner-web");
  const configText = readFileSync(join(repoDir, "config", "example.json"), "utf8");
  const baselineText = readFileSync(join(fixtures, "baseline-example.json"), "utf8");
  const investmentsText = readFileSync(join(fixtures, "investments-example.json"), "utf8");
  const config = JSON.parse(configText) as SourceDocument;
  const baseline = JSON.parse(baselineText) as SourceDocument;
  const investments = JSON.parse(investmentsText) as SourceDocument;
  if ([config, baseline, investments].some((source) => source._synthetic !== true)) return null;
  const { documents } = investments;
  if (!Array.isArray(documents)) throw new Error("the example investments have no documents");
  delete config.store?.tables_dir;

  const configPath = join(dir, "config.json");
  const parsed = parseConfig(config, configPath);
  if (!parsed.ok || parsed.value.planner_web === undefined)
    throw new Error("the example config has no valid planner page");
  const { store, planner_web: page } = parsed.value;

  const baselinePath = join(dir, "baseline.json");
  const secretsDir = join(dir, "secrets");
  writePrivate(configPath, JSON.stringify(config));
  writePrivate(baselinePath, baselineText);
  mkdirSync(secretsDir);
  chmodSync(secretsDir, DIR_MODE);
  const storePath = join(dir, "store.db");
  const key = randomBytes(STORE_KEY_BYTES);
  const secrets = [
    [store.path_ref, storePath],
    [store.key_ref, Buffer.from(key).toString("hex")],
    [page.baseline_path_ref, baselinePath],
  ] as const;
  for (const [ref, value] of secrets)
    writePrivate(join(secretsDir, ref.slice(REF_PREFIX.length)), value);
  const env = { FINANCE_CONFIG: configPath, FINANCE_SECRETS_DIR: secretsDir };
  return { env, storePath, key, documents };
}

/**
 * Adds the invented entries to the demo's new store and closes it again, before the page opens it (SPEC
 * § Investments, Demo with investments). Gives the kind of an error, or null.
 */
async function addEntries({ storePath, key, documents }: Prepared): Promise<string | null> {
  let opened: Awaited<ReturnType<typeof openStore>>;
  try {
    opened = await openStore({
      path: storePath,
      key,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
  } finally {
    key.fill(0);
  }
  if (!opened.ok) return opened.error.kind;
  const store = opened.value;
  try {
    const added = await store.investmentEntries.add(documents);
    return added.ok ? null : added.error.kind;
  } finally {
    store.close();
  }
}

/** Runs the page with synthetic data in a new temporary directory, which it then deletes. */
export async function runDemo(io: DemoIo): Promise<0 | 1> {
  const { tempRoot, ...rest } = io;
  let dir: string | null = null;
  let result: 0 | 1;
  try {
    dir = mkdtempSync(join(tempRoot, DIR_PREFIX));
    chmodSync(dir, DIR_MODE);
    const prepared = writeFiles(dir, io);
    if (prepared === null) {
      result = refuse(io.err, "demo files are not marked as synthetic");
    } else {
      const problem = await addEntries(prepared);
      if (problem === null) {
        io.err("Demo with synthetic data");
        // The link always goes to stdout, since it gives access to synthetic data only.
        result = await runPlannerWeb({ ...rest, env: prepared.env, stdoutIsTerminal: true });
      } else {
        result = refuse(io.err, `store: ${problem}`);
      }
    }
  } catch {
    result = refuseUnexpected(io.err);
  }
  try {
    if (dir !== null) rmSync(dir, { recursive: true, force: true });
  } catch {
    result = refuseUnexpected(io.err);
  }
  return result;
}
