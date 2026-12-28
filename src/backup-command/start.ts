// Steps 1 to 6 of the command (SPEC.md § Order of a command). The only file of the module that reads secrets; none of
// them comes into a message.
import {
  type BackupConfig,
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { writeStoreBackup } from "../store/index.js";
import { KEY_BYTES, MAX_STORE_BYTES, STORE_BUSY_TIMEOUT_MS } from "./limits.js";
import { IN_REPOSITORY, NO_ARGUMENTS, NO_SECTION } from "./output.js";
import { isInside } from "./repository.js";
import type { BackupCommandIo } from "./types.js";

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

// ---- Steps 1 to 4 ----

export type Configured = { readonly config: InstanceConfig; readonly backup: BackupConfig };

export function readConfig(io: BackupCommandIo): Step<Configured> {
  if (io.args.length > 0) return refuse(NO_ARGUMENTS);
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  const config = loaded.value;
  const { backup } = config;
  if (backup === undefined) return refuse(NO_SECTION);
  if (isInside(backup.dir, io.repoDir)) return refuse(IN_REPOSITORY);
  return { ok: true, value: { config, backup } };
}

// ---- Steps 5 and 6 ----

/**
 * Reads the secrets and starts the backup. The keys live in this function only, and are zeros when it returns or throws.
 *
 * Not `async`, and the promise is a value in the result: an `await` in here would keep the keys until the backup has
 * settled. `writeStoreBackup` has read them by the time it returns its promise (src/store/SPEC.md § Backup). The caller
 * awaits the promise directly.
 */
export function startBackup(
  io: BackupCommandIo,
  { config, backup }: Configured,
): Step<ReturnType<typeof writeStoreBackup>> {
  const secrets = openSecrets(io.env, io.repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const storePath = secrets.value.path(config.store.path_ref);
  if (!storePath.ok) return refuse(formatSecretError(storePath.error));
  const storeKey = secrets.value.key(config.store.key_ref, KEY_BYTES);
  if (!storeKey.ok) return refuse(formatSecretError(storeKey.error));
  try {
    const backupKey = secrets.value.key(backup.key_ref, KEY_BYTES);
    if (!backupKey.ok) return refuse(formatSecretError(backupKey.error));
    try {
      const now = io.now();
      const written = writeStoreBackup({
        storePath: storePath.value,
        storeKey: storeKey.value,
        backupDir: backup.dir,
        backupKey: backupKey.value,
        now,
        busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
        maxStoreBytes: MAX_STORE_BYTES,
      });
      return { ok: true, value: written };
    } finally {
      backupKey.value.fill(0);
    }
  } finally {
    storeKey.value.fill(0);
  }
}
