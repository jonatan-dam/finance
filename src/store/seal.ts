// Field encryption of the store (SPEC.md § Encryption, ADR 0011): HKDF-SHA256 subkeys and
// AES-256-GCM sealed blobs. `node:crypto` only. Nothing here logs, and no error carries key bytes.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";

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
const INFO_IMPORT_STATE = "finance-store/import-state/v1";
const INFO_IMPORT_RECORD = "finance-store/import-record/v1";
const INFO_RAW_RESPONSE = "finance-store/raw-response/v1";
const INFO_IMPORT_EVENT = "finance-store/import-event/v1";
const INFO_BALANCE = "finance-store/balance/v1";
const INFO_RECORD_KEY = "finance-store/record-key/v1";
const INFO_CONSENT = "finance-store/bank-consent/v1";
const INFO_SENT_ALERTS = "finance-store/sent-alerts/v1";
const INFO_BACKUP = "finance-store/backup/v1";

/** The 16-byte header of a backup: its name, a zero byte and the format version 1 (T115, § Backup). */
const BACKUP_HEADER_V1 = Buffer.from("finance-backup\0\x01", "latin1");

/** Plain text sealed under `store_meta` name `key-check`. */
export const KEY_CHECK_PLAINTEXT = "finance-store key check v1";
/** Associated data of the key-check blob. */
export const KEY_CHECK_AAD = Buffer.from("key-check", "utf8");

/** The subkeys of the import data, one per purpose (T065, § Import data). */
export type ImportSubkeys = {
  readonly state: Buffer;
  readonly record: Buffer;
  readonly raw: Buffer;
  readonly event: Buffer;
  readonly balance: Buffer;
  /** HMAC key of `import_records.record_key`; seals nothing. */
  readonly recordKey: Buffer;
};

export type Subkeys = {
  readonly keyCheck: Buffer;
  readonly scenario: Buffer;
  readonly pushedList: Buffer;
  readonly importData: ImportSubkeys;
  readonly consent: Buffer;
  readonly sentAlerts: Buffer;
};

function hkdf(key: Uint8Array, info: string): Buffer {
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), info, KEY_BYTES));
}

/** Derives the subkeys as fresh buffers; keeps no reference to `key`. */
export function deriveSubkeys(key: Uint8Array): Subkeys {
  const copy = Buffer.from(key);
  try {
    return {
      keyCheck: hkdf(copy, INFO_KEY_CHECK),
      scenario: hkdf(copy, INFO_SCENARIO),
      pushedList: hkdf(copy, INFO_PUSHED_LIST),
      importData: {
        state: hkdf(copy, INFO_IMPORT_STATE),
        record: hkdf(copy, INFO_IMPORT_RECORD),
        raw: hkdf(copy, INFO_RAW_RESPONSE),
        event: hkdf(copy, INFO_IMPORT_EVENT),
        balance: hkdf(copy, INFO_BALANCE),
        recordKey: hkdf(copy, INFO_RECORD_KEY),
      },
      consent: hkdf(copy, INFO_CONSENT),
      sentAlerts: hkdf(copy, INFO_SENT_ALERTS),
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

/** Associated data of an import state: `"import-state\0" + accountId + "\0" + revision` (T065). */
export function importStateAad(accountId: string, revision: number): Buffer {
  return Buffer.from(`import-state\0${accountId}\0${String(revision)}`, "utf8");
}

/** Associated data of a record: `"import-record\0" + accountId + "\0"` and the row's key in lower-case hex. */
export function importRecordAad(accountId: string, key: Uint8Array): Buffer {
  return Buffer.from(`import-record\0${accountId}\0${Buffer.from(key).toString("hex")}`, "utf8");
}

/** Associated data of a raw response: `"raw-response\0" + accountId + "\0" + number`. */
export function rawResponseAad(accountId: string, number: number): Buffer {
  return Buffer.from(`raw-response\0${accountId}\0${String(number)}`, "utf8");
}

/** Associated data of an event: `"import-event\0" + accountId + "\0" + number`. */
export function importEventAad(accountId: string, number: number): Buffer {
  return Buffer.from(`import-event\0${accountId}\0${String(number)}`, "utf8");
}

/** Associated data of a balance: `"balance\0" + accountId + "\0" + day`. */
export function balanceAad(accountId: string, day: string): Buffer {
  return Buffer.from(`balance\0${accountId}\0${day}`, "utf8");
}

/** Associated data of a consent document: `"bank-consent\0" + bankId + "\0" + revision` (T071). */
export function consentAad(bankId: string, revision: number): Buffer {
  return Buffer.from(`bank-consent\0${bankId}\0${String(revision)}`, "utf8");
}

/** Associated data of the list of sent alerts: `"sent-alerts\0" + revision` (T109). */
export function sentAlertsAad(revision: number): Buffer {
  return Buffer.from(`sent-alerts\0${String(revision)}`, "utf8");
}

/** The row key of a record: HMAC-SHA256 of `accountId + "\0" + id` in UTF-8. The id must be well-formed. */
export function recordKey(subkey: Buffer, accountId: string, id: string): Buffer {
  return createHmac("sha256", subkey).update(`${accountId}\0${id}`, "utf8").digest();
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

/** Whether `value`, as read from the `key-check` row, opens with the subkey and holds the right text. */
export function opensKeyCheck(subkey: Buffer, value: unknown): boolean {
  if (!(value instanceof Uint8Array)) return false;
  return openBlob(subkey, value, KEY_CHECK_AAD)?.toString("utf8") === KEY_CHECK_PLAINTEXT;
}

/** The subkey of the backup key that seals a backup (T115, § Backup). */
export function deriveBackupSubkey(backupKey: Uint8Array): Buffer {
  return hkdf(backupKey, INFO_BACKUP);
}

/**
 * The parts of a backup file in their order: header, nonce, ciphertext and tag (T115, § Backup). The
 * header is the associated data. The parts are not joined, so that no further copy of the store is made.
 */
export function sealBackup(subkey: Buffer, database: Uint8Array): readonly Buffer[] {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(CIPHER, subkey, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(BACKUP_HEADER_V1);
  const ciphertext = [cipher.update(database), cipher.final()];
  return [BACKUP_HEADER_V1, nonce, ...ciphertext, cipher.getAuthTag()];
}
