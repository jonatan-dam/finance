// Public API of src/secret-refs (SPEC.md § Resolving references, T032).
import type { MoneyResult } from "../core/index.js";
import { checkDirectory, isPlainAbsolutePath } from "./directory.js";
import { nameIn, readSecret } from "./read.js";
import type { SecretError, Secrets, SecretsDirError } from "./types.js";

export type { SecretError, Secrets, SecretsDirError } from "./types.js";
export { formatSecretError } from "./messages.js";

/** Name of the environment variable that holds the secrets directory; read only by entry points. */
export const SECRETS_DIR_ENV = "FINANCE_SECRETS_DIR";

/** The characters that the SPEC refuses in a path. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const HEX_DIGITS = /^[0-9a-fA-F]+$/;

/**
 * Opens the directory named by FINANCE_SECRETS_DIR. No default directory, no fallback. `repoDir` is the
 * absolute path of this repository; a directory inside it is refused.
 */
export function openSecrets(
  env: Readonly<Record<string, string | undefined>>,
  repoDir: string,
): MoneyResult<Secrets, SecretsDirError> {
  const opened = checkDirectory(env[SECRETS_DIR_ENV], repoDir);
  if (!opened.ok) return opened;
  const dir = opened.value;

  /** The secret's text as `convert` reads it; null gives an error of `kind`. */
  const read = <T>(
    ref: string,
    kind: "invalid-path" | "invalid-key",
    convert: (text: string) => T | null,
  ): MoneyResult<T, SecretError> => {
    const name = nameIn(ref);
    if (name === null) return { ok: false, error: { kind: "invalid-ref" } };
    const text = readSecret(dir, name);
    if (!text.ok) return text;
    const value = convert(text.value);
    return value === null ? { ok: false, error: { kind, name } } : { ok: true, value };
  };

  const secrets: Secrets = {
    text(ref) {
      const name = nameIn(ref);
      return name === null ? { ok: false, error: { kind: "invalid-ref" } } : readSecret(dir, name);
    },
    path: (ref) =>
      read(ref, "invalid-path", (text) =>
        isPlainAbsolutePath(text) && !CONTROL_CHARACTER.test(text) ? text : null,
      ),
    key(ref, bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 1)
        throw new RangeError("bytes must be a positive safe integer");
      return read(ref, "invalid-key", (text) =>
        // A new array of its own: Buffer.from alone gives a view on memory that Node shares.
        text.length === 2 * bytes && HEX_DIGITS.test(text)
          ? Uint8Array.from(Buffer.from(text, "hex"))
          : null,
      );
    },
  };
  return { ok: true, value: secrets };
}
