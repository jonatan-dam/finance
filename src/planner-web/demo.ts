// The demo (SPEC § Startup, Demo, T032; plan D13, D14): the page with synthetic data in a temporary
// directory of its own. This is the one file of the module that writes to disk itself, and only there.

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseConfig } from "../config/index.js";
import { STORE_KEY_BYTES } from "./limits.js";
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
type SourceDocument = { readonly _synthetic?: unknown; store?: { tables_dir?: unknown } };

function writePrivate(path: string, content: string): void {
  writeFileSync(path, content, { flag: "wx", mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
}

/** Writes the demo's files into `dir` and gives its environment; null when a source is not synthetic. */
function writeFiles(dir: string, { repoDir, randomBytes }: DemoIo): RunIo["env"] | null {
  const configText = readFileSync(join(repoDir, "config", "example.json"), "utf8");
  const baselineText = readFileSync(
    join(repoDir, "fixtures", "planner-web", "baseline-example.json"),
    "utf8",
  );
  const config = JSON.parse(configText) as SourceDocument;
  const baseline = JSON.parse(baselineText) as SourceDocument;
  if (config._synthetic !== true || baseline._synthetic !== true) return null;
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
  const secrets = [
    [store.path_ref, join(dir, "store.db")],
    [store.key_ref, Buffer.from(randomBytes(STORE_KEY_BYTES)).toString("hex")],
    [page.baseline_path_ref, baselinePath],
  ] as const;
  for (const [ref, value] of secrets)
    writePrivate(join(secretsDir, ref.slice(REF_PREFIX.length)), value);
  return { FINANCE_CONFIG: configPath, FINANCE_SECRETS_DIR: secretsDir };
}

/** Runs the page with synthetic data in a new temporary directory, which it then deletes. */
export async function runDemo(io: DemoIo): Promise<0 | 1> {
  const { tempRoot, ...rest } = io;
  let dir: string | null = null;
  let result: 0 | 1;
  try {
    dir = mkdtempSync(join(tempRoot, DIR_PREFIX));
    chmodSync(dir, DIR_MODE);
    const env = writeFiles(dir, io);
    if (env === null) {
      result = refuse(io.err, "demo files are not marked as synthetic");
    } else {
      io.err("Demo with synthetic data");
      // The link always goes to stdout, since it gives access to synthetic data only.
      result = await runPlannerWeb({ ...rest, env, stdoutIsTerminal: true });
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
