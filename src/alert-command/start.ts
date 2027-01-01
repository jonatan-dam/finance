// The start of the command (SPEC.md § Order of a command, steps 1 to 5). The only file of the module that reads
// secrets; none of them comes into a message.
import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
  type MailServerConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { openStore, type Store } from "../store/index.js";
import { MAX_SCENARIO_BYTES, STORE_BUSY_TIMEOUT_MS, STORE_KEY_BYTES } from "./limits.js";
import { NO_ARGUMENTS, NO_MAIL_SERVER, storeLine } from "./output.js";
import type { AlertCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

export type Start = { readonly config: InstanceConfig; readonly server: MailServerConfig };

/** Steps 1 to 3. The environment is read only when there are no arguments. */
export function readStart(io: AlertCommandIo): Step<Start> {
  if (io.args.length > 0) return refuse(NO_ARGUMENTS);
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  const config = loaded.value;
  const server = config.alerts.mail_server;
  return server === undefined ? refuse(NO_MAIL_SERVER) : { ok: true, value: { config, server } };
}

/** `password` is the secret itself, not a reference. */
export type Opened = { readonly store: Store; readonly password: string };

/** Steps 4 and 5. The caller closes the store. The store key lives in this function only. */
export async function openConfiguredStore(
  io: AlertCommandIo,
  { config, server }: Start,
): Promise<Step<Opened>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const path = secrets.value.path(config.store.path_ref);
  if (!path.ok) return refuse(formatSecretError(path.error));
  const key = secrets.value.key(config.store.key_ref, STORE_KEY_BYTES);
  if (!key.ok) return refuse(formatSecretError(key.error));
  try {
    const password = secrets.value.text(server.password_ref);
    if (!password.ok) return refuse(formatSecretError(password.error));
    const store = await openStore({
      path: path.value,
      key: key.value,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxScenarioBytes: MAX_SCENARIO_BYTES,
    });
    return store.ok
      ? { ok: true, value: { store: store.value, password: password.value } }
      : refuse(storeLine(store.error.kind));
  } finally {
    // By now the store has made its own keys from it, or was never opened.
    key.value.fill(0);
  }
}
