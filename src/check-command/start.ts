// The start of the command (SPEC.md § Order of a command, steps 1 to 3, 5 and 6). Step 4 lies between the two parts, in
// command.ts. The only file of the module that reads secrets; none of them comes into a message.
import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import { needsTerminal, type ShowOption, storeLine, USAGE } from "./output.js";
import type { CheckCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

/** Compares the whole text: anything else is refused. */
const isShowOption = (arg: string): arg is ShowOption =>
  arg === "--show-amounts" || arg === "--show-transfers" || arg === "--show-imports";

export type Start = {
  readonly config: InstanceConfig;
  readonly showAmounts: boolean;
  readonly showTransfers: boolean;
  readonly showImports: boolean;
};

/** Steps 1 to 3. The environment is read only when the arguments and the terminal are right. */
export function readStart(io: CheckCommandIo): Step<Start> {
  const { args } = io;
  if (!args.every(isShowOption) || new Set(args).size !== args.length) return refuse(USAGE);
  const [first] = args;
  if (first !== undefined && !io.stdoutIsTerminal) return refuse(needsTerminal(first));
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  return {
    ok: true,
    value: {
      config: loaded.value,
      showAmounts: args.includes("--show-amounts"),
      showTransfers: args.includes("--show-transfers"),
      showImports: args.includes("--show-imports"),
    },
  };
}

/** Steps 5 and 6. The caller closes the store. The store key lives in this function only. */
export async function openConfiguredStore(
  io: CheckCommandIo,
  config: InstanceConfig,
): Promise<Step<Store>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const path = secrets.value.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!key.ok) return refuse(formatSecretError(key.error));
  try {
    const store = await openStore({
      path: path.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
    return store.ok ? store : refuse(storeLine(store.error.kind));
  } finally {
    // By now the store has made its own keys from it, or was never opened.
    key.value.fill(0);
  }
}
