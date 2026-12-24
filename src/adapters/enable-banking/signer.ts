// The signer for composition roots (SPEC.md § Signer and HTTP client). This is the only file that sees the
// key text. The key stays in the closure of `sign`: no property, error or message holds a part of it.

import { constants, createPrivateKey, type KeyObject, sign } from "node:crypto";
import type { Signer } from "./types.js";

type SignerResult =
  | { readonly ok: true; readonly value: Signer }
  | { readonly ok: false; readonly error: { readonly kind: "invalid-credentials" } };

const KEY_ID_PATTERN = /^[A-Za-z0-9-]{1,128}$/;
const PEM_START = "-----BEGIN ";
/** A technical minimum of SPEC.md § Signer and HTTP client, not a fact. */
const MIN_RSA_BITS = 2048;

/** An unencrypted RSA private key that is long enough, or null. The caught error is dropped unread. */
function readKey(pem: string): KeyObject | null {
  let key: KeyObject;
  try {
    key = createPrivateKey(pem);
  } catch {
    return null;
  }
  // "rsa-pss" is another type: such a key cannot make an RS256 signature.
  if (key.asymmetricKeyType !== "rsa") return null;
  const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;
  return bits >= MIN_RSA_BITS ? key : null;
}

/** The signer from the text of a bank's `credentials_ref` secret. The error carries nothing else. */
export function createSigner(credentials: string): SignerResult {
  const invalid: SignerResult = { ok: false, error: { kind: "invalid-credentials" } };
  const lineEnd = credentials.indexOf("\n");
  if (lineEnd < 0) return invalid;
  const keyId = credentials.slice(0, lineEnd).replace(/\r$/, "");
  const pem = credentials.slice(lineEnd + 1).trim();
  if (!KEY_ID_PATTERN.test(keyId)) return invalid;
  // Starts with the marker and holds it only once.
  if (!pem.startsWith(PEM_START) || pem.lastIndexOf(PEM_START) !== 0) return invalid;
  const key = readKey(pem);
  if (key === null) return invalid;

  return {
    ok: true,
    value: {
      keyId,
      // `async` so that a failure is a rejection, as the type says, and never a throw.
      // eslint-disable-next-line @typescript-eslint/require-await
      async sign(signingInput) {
        const signature = sign("sha256", signingInput, {
          key,
          padding: constants.RSA_PKCS1_PADDING,
        });
        return new Uint8Array(signature);
      },
    },
  };
}
