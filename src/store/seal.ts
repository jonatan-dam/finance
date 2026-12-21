// Field encryption of the store (SPEC.md § Encryption, ADR 0011): HKDF-SHA256 subkeys and
// AES-256-GCM sealed blobs. `node:crypto` only. Nothing here logs, and no error carries key bytes.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/** Format byte of a sealed blob (format version, not a financial value). */
const FORMAT_V1 = 0x01;
/** AES-GCM nonce length in bytes. */
const NONCE_BYTES = 12;
/** AES-GCM tag length in bytes. */
const TAG_BYTES = 16;
/** Smallest valid blob: format byte, nonce and tag around an empty ciphertext (29 bytes). */
const MIN_BLOB_BYTES = 1 + NONCE_BYTES + TAG_BYTES;
/** Length of the data key and of each subkey in bytes. */
export const KEY_BYTES = 32;

const CIPHER = "aes-256-gcm";
const INFO_KEY_CHECK = "finance-store/key-check/v1";
const INFO_SCENARIO = "finance-store/scenario/v1";
const INFO_PUSHED_LIST = "finance-store/pushed-list/v1";

/** Plain text sealed under `store_meta` name `key-check`. */
export const KEY_CHECK_PLAINTEXT = "finance-store key check v1";
/** Associated data of the key-check blob. */
export const KEY_CHECK_AAD = Buffer.from("key-check", "utf8");

export type Subkeys = {
  readonly keyCheck: Buffer;
  readonly scenario: Buffer;
  readonly pushedList: Buffer;
};

function hkdf(key: Uint8Array, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), info, KEY_BYTES));
}

/** Derives the three subkeys as fresh buffers; keeps no reference to `key`. */
export function deriveSubkeys(key: Uint8Array): Subkeys {
  const copy = Buffer.from(key);
  try {
    return {
      keyCheck: hkdf(copy, INFO_KEY_CHECK),
      scenario: hkdf(copy, INFO_SCENARIO),
      pushedList: hkdf(copy, INFO_PUSHED_LIST),
    };
  } finally {
    copy.fill(0);
  }
}

/** Associated data of a scenario blob: `"scenario\0" + id + "\0" + revision`. */
export function scenarioAad(id: string, revision: number): Buffer {
  return Buffer.from(`scenario\0${id}\0${String(revision)}`, "utf8");
}

/** Associated data of a pushed-list blob: `"pushed-list\0" + accountId` (T061). */
export function pushedListAad(accountId: string): Buffer {
  return Buffer.from(`pushed-list\0${accountId}`, "utf8");
}

/** `0x01 ‖ nonce ‖ ciphertext ‖ tag`. */
export function sealBlob(subkey: Buffer, plaintext: Uint8Array, aad: Buffer): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, subkey, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([Buffer.from([FORMAT_V1]), nonce, body, cipher.getAuthTag()]);
}

/** The plain text, or null if the blob is malformed or does not verify (cases not distinguished). */
export function openBlob(subkey: Buffer, blob: Uint8Array, aad: Buffer): Buffer | null {
  if (!(blob instanceof Uint8Array) || blob.length < MIN_BLOB_BYTES) return null;
  if (blob[0] !== FORMAT_V1) return null;
  const b = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
  const nonce = b.subarray(1, 1 + NONCE_BYTES);
  const body = b.subarray(1 + NONCE_BYTES, b.length - TAG_BYTES);
  const tag = b.subarray(b.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv(CIPHER, subkey, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    return null;
  }
}
