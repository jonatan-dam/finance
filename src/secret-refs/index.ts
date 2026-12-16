// Public API of src/secret-refs (SPEC.md § Resolving references, T032). Interface stubs only.
import type { MoneyResult } from "../core/index.js";
import type { SecretError, Secrets, SecretsDirError } from "./types.js";

export type { SecretError, Secrets, SecretsDirError } from "./types.js";

/** Name of the environment variable that holds the secrets directory; read only by entry points. */
export const SECRETS_DIR_ENV = "FINANCE_SECRETS_DIR";

/**
 * Opens the directory named by FINANCE_SECRETS_DIR. No default directory, no fallback. `repoDir` is the
 * absolute path of this repository; a directory inside it is refused.
 */
export function openSecrets(
  env: Readonly<Record<string, string | undefined>>,
  repoDir: string,
): MoneyResult<Secrets, SecretsDirError> {
  // eslint-disable-next-line @typescript-eslint/no-meaningless-void-operator -- interface stub
  void [env, repoDir];
  throw new Error("not implemented");
}

/** One line for an error: the rule that failed, and the secret's name when there is one. */
export function formatSecretError(error: SecretsDirError | SecretError): string {
  // eslint-disable-next-line @typescript-eslint/no-meaningless-void-operator -- interface stub
  void error;
  throw new Error("not implemented");
}
