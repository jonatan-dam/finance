// Steps 1 to 6 of both commands (SPEC.md § Order of a command, § Order of a restore). The only file of the module that
// reads secrets; none of them comes into a message.
import {
  type BackupConfig,
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../config/index.js";
import type { MoneyResult } from "../core/index.js";
import { formatSecretError, openSecrets } from "../secret-refs/index.js";
import { restoreStoreBackup, writeStoreBackup } from "../store/index.js";
import { KEY_BYTES, MAX_STORE_BYTES, STORE_BUSY_TIMEOUT_MS } from "./limits.js";
import { GIVE_A_NAME, IN_REPOSITORY, NO_ARGUMENTS, NO_SECTION } from "./output.js";
import { isInside } from "./repository.js";
import type { BackupCommandIo, RestoreCommandIo } from "./types.js";

/** What both commands take from the process to find the config and the secrets. */
type Place = Pick<BackupCommandIo, "env" | "repoDir">;

/** Every failure is the lines of its message, without the prefix. */
type Step<T> = MoneyResult<T, readonly string[]>;

const refuse = (
  ...lines: readonly string[]
): { readonly ok: false; readonly error: readonly string[] } => ({ ok: false, error: lines });

// ---- Step 1: the arguments. No message repeats one: it could be a pasted secret ----

/** The backup command takes no arguments. */
export const checkNoArguments = (args: readonly string[]): Step<null> =>
  args.length > 0 ? refuse(NO_ARGUMENTS) : { ok: true, value: null };

/** The form that src/store/SPEC.md § Backup gives to the name of a backup. It has no `/`, so it cannot be a path. */
const BACKUP_NAME = /^store-backup-[0-9]{8}T[0-9]{6}Z\.enc$/;

/** The restore command takes exactly one: the name of a backup (§ Name of the backup). */
export function readBackupName(args: readonly string[]): Step<string> {
  const [name] = args;
  if (name === undefined || args.length > 1 || !BACKUP_NAME.test(name)) return refuse(GIVE_A_NAME);
  return { ok: true, value: name };
}

// ---- Steps 2 to 4 ----

export type Configured = { readonly config: InstanceConfig; readonly backup: BackupConfig };

export function readConfig({ env, repoDir }: Place): Step<Configured> {
  const path = configPathFromEnv(env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  if (!loaded.ok) return refuse(...formatConfigIssues(loaded.error).split("\n"));
  const config = loaded.value;
  const { backup } = config;
  if (backup === undefined) return refuse(NO_SECTION);
  if (isInside(backup.dir, repoDir)) return refuse(IN_REPOSITORY);
  return { ok: true, value: { config, backup } };
}

// ---- Steps 5 and 6 ----

type Secrets = {
  readonly storePath: string;
  readonly storeKey: Uint8Array;
  readonly backupKey: Uint8Array;
};

/**
 * Reads the secrets and gives them to `start`. The keys live in this function only, and are zeros when it returns or
 * throws.
 *
 * Not `async`, and what `start` returns is a value in the result: an `await` in here would keep the keys until the
 * promise of `start` has settled. So `start` must have used the keys by the time it returns. `writeStoreBackup` and
 * `restoreStoreBackup` have, once they return their promise (src/store/SPEC.md § Backup, § Restore). The caller awaits
 * the promise directly.
 */
function withSecrets<T>(
  { env, repoDir }: Place,
  { config, backup }: Configured,
  start: (secrets: Secrets) => T,
): Step<T> {
  const secrets = openSecrets(env, repoDir);
  if (!secrets.ok) return refuse(formatSecretError(secrets.error));
  const storePath = secrets.value.path(config.store.path_ref);
  if (!storePath.ok) return refuse(formatSecretError(storePath.error));
  const storeKey = secrets.value.key(config.store.key_ref, KEY_BYTES);
  if (!storeKey.ok) return refuse(formatSecretError(storeKey.error));
  try {
    const backupKey = secrets.value.key(backup.key_ref, KEY_BYTES);
    if (!backupKey.ok) return refuse(formatSecretError(backupKey.error));
    try {
      const value = start({
        storePath: storePath.value,
        storeKey: storeKey.value,
        backupKey: backupKey.value,
      });
      return { ok: true, value };
    } finally {
      backupKey.value.fill(0);
    }
  } finally {
    storeKey.value.fill(0);
  }
}

/** Reads the secrets and starts the backup. The clock is read directly before the call. */
export const startBackup = (
  io: BackupCommandIo,
  configured: Configured,
): Step<ReturnType<typeof writeStoreBackup>> =>
  withSecrets(io, configured, ({ storePath, storeKey, backupKey }) => {
    const now = io.now();
    return writeStoreBackup({
      storePath,
      storeKey,
      backupDir: configured.backup.dir,
      backupKey,
      now,
      busyTimeoutMs: STORE_BUSY_TIMEOUT_MS,
      maxStoreBytes: MAX_STORE_BYTES,
    });
  });

/** Reads the secrets and starts the restore of the backup `name` in `backup.dir`. */
export const startRestore = (
  io: RestoreCommandIo,
  configured: Configured,
  name: string,
): Step<ReturnType<typeof restoreStoreBackup>> =>
  withSecrets(io, configured, ({ storePath, storeKey, backupKey }) =>
    restoreStoreBackup({
      // The directory as it is in the config: no clean-up of the path.
      backupPath: `${configured.backup.dir}/${name}`,
      storePath,
      storeKey,
      backupKey,
      maxStoreBytes: MAX_STORE_BYTES,
    }),
  );
