// The client id and secret (SPEC.md § Client id and secret), read from the text of a secret. The values
// live only in closures, so printing the result shows neither, and the error says nothing about the text.

import type { Sb1Client, Sb1Result } from "./types.js";

/** Two lines of 1 to 1024 visible ASCII characters; one line break at the end is allowed. */
const CREDENTIALS_PATTERN = /^([!-~]{1,1024})\r?\n([!-~]{1,1024})(?:\r?\n)?$/;

/** Reads the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export function createClient(
  credentials: string,
): Sb1Result<Sb1Client, { readonly kind: "invalid-credentials" }> {
  const [, id, secret] = CREDENTIALS_PATTERN.exec(credentials) ?? [];
  if (id === undefined || secret === undefined) {
    return { ok: false, error: { kind: "invalid-credentials" } };
  }
  return { ok: true, value: { clientId: () => id, clientSecret: () => secret } };
}
