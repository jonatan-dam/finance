// Messages (SPEC.md § Resolving references › Rules › Messages). Fixed text per kind: never a value, a part
// or length of one, a path or a library message.
import type { SecretError, SecretsDirError } from "./types.js";

const DIR_RULES: Readonly<Record<SecretsDirError["kind"], string>> = {
  "not-configured": "FINANCE_SECRETS_DIR is not set",
  "dir-invalid": "must be an absolute path with no .. segment",
  "dir-not-found": "not found",
  "dir-unreadable": "is not a directory that can be read",
  "dir-in-repository": "must be outside this repository",
  "dir-permissions": "must not be writable by the group or other users",
};

const SECRET_RULES: Readonly<Record<Exclude<SecretError["kind"], "invalid-ref">, string>> = {
  missing: "file not found",
  unreadable: "is not a regular file that can be read",
  permissions: "file must not be accessible to other users or writable by the group",
  "too-large": "file is too large",
  "invalid-text": "file is not plain UTF-8 text",
  empty: "file is empty",
  "invalid-path": "must be one absolute path with no .. segment",
  "invalid-key": "must be a key of the right length in hex digits",
};

/** One line for an error: the rule that failed, and the secret's name when there is one. */
export function formatSecretError(error: SecretsDirError | SecretError): string {
  if (error.kind === "invalid-ref") return "invalid secret reference";
  if ("name" in error) return `secret "${error.name}": ${SECRET_RULES[error.kind]}`;
  return `secrets directory: ${DIR_RULES[error.kind]}`;
}
