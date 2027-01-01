// Certificates for the tests of the check of the mail server (T163; src/alerts/SPEC.md § How the certificate check is
// tested). Test code only. Every key and certificate is made in memory at each run and never written to disk: node:crypto
// makes the keys and signs, and this file writes the few DER structures of a certificate (X.509 version 3) itself.
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";

// ---- DER ----

/** One DER value: tag, length and content. */
function der(tag: number, ...content: readonly Uint8Array[]): Buffer {
  const body = Buffer.concat(content);
  const size: number[] = [];
  for (let n = body.length; n > 0; n = Math.floor(n / 256)) size.unshift(n % 256);
  const length = body.length < 128 ? [body.length] : [0x80 + size.length, ...size];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
}
const bytes = (...values: readonly number[]) => Buffer.from(values);
const sequence = (...items: readonly Uint8Array[]) => der(0x30, ...items);
const integer = (value: number) => der(0x02, bytes(value));
const objectId = (...values: readonly number[]) => der(0x06, bytes(...values));
const octets = (content: Uint8Array) => der(0x04, content);
/** A bit string; `unused` is the number of bits at its end that do not count. */
const bits = (content: Uint8Array, unused = 0) => der(0x03, bytes(unused), content);
const TRUE = der(0x01, bytes(0xff));

const ECDSA_WITH_SHA256 = sequence(objectId(0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02));

/** A name that holds only a common name. */
const nameOf = (commonName: string) =>
  sequence(der(0x31, sequence(objectId(0x55, 0x04, 0x03), der(0x0c, Buffer.from(commonName)))));

/** The start of a day in UTC as UTCTime, which holds the years 1950 to 2049. */
const timeOf = (day: string) =>
  der(0x17, Buffer.from(`${day.slice(2).replaceAll("-", "")}000000Z`));

const extension = (id: number, critical: boolean, value: Uint8Array) =>
  sequence(objectId(0x55, 0x1d, id), ...(critical ? [TRUE] : []), octets(value));
/** Basic constraints: an authority. Key usage: it signs certificates. */
const AUTHORITY_EXTENSIONS = [
  extension(0x13, true, sequence(TRUE)),
  extension(0x0f, true, bits(bytes(0x04), 2)),
];
/** Subject alternative name: one DNS name. */
const dnsName = (host: string) => extension(0x11, false, sequence(der(0x82, Buffer.from(host))));

/** The first and last line of a PEM block, put together here because no file may hold that line. */
const pemLine = (word: string) => ["-----", word, " CERTIFICATE", "-----"].join("");
function pemOf(certificate: Buffer): string {
  const lines = certificate.toString("base64").match(/.{1,64}/g) ?? [];
  return [pemLine("BEGIN"), ...lines, pemLine("END"), ""].join("\n");
}

// ---- Certificates ----

/** From the first day until the last one, both at 00:00 UTC. */
type Validity = readonly [from: string, until: string];
const VALID: Validity = ["2020-01-01", "2049-01-01"];
const EXPIRED: Validity = ["2020-01-01", "2021-01-01"];

const newKeys = () => generateKeyPairSync("ec", { namedCurve: "P-256" });

function certificateOf(c: {
  readonly serial: number;
  readonly issuer: string;
  readonly issuerKey: KeyObject;
  readonly subject: string;
  readonly publicKey: KeyObject;
  readonly validity: Validity;
  readonly extensions: readonly Uint8Array[];
}): string {
  const content = sequence(
    der(0xa0, integer(2)), // version 3
    integer(c.serial),
    ECDSA_WITH_SHA256,
    nameOf(c.issuer),
    sequence(...c.validity.map(timeOf)),
    nameOf(c.subject),
    c.publicKey.export({ type: "spki", format: "der" }),
    der(0xa3, sequence(...c.extensions)),
  );
  const signature = sign("sha256", content, c.issuerKey);
  return pemOf(sequence(content, ECDSA_WITH_SHA256, bits(signature)));
}

/** What a TLS server needs: its key and its certificate, as PEM. */
export type ServerIdentity = { readonly key: string; readonly cert: string };

export type Authority = {
  /** The certificate of the authority, as PEM. */
  readonly cert: string;
  /** A server certificate for this host name that is valid, or that has expired. */
  readonly identity: (host: string, state?: "valid" | "expired") => ServerIdentity;
};

/** An authority made for this run. */
export function newAuthority(): Authority {
  const issuer = "Synthetic Test Authority";
  const { publicKey, privateKey: issuerKey } = newKeys();
  return {
    cert: certificateOf({
      serial: 1,
      issuer,
      issuerKey,
      subject: issuer,
      publicKey,
      validity: VALID,
      extensions: AUTHORITY_EXTENSIONS,
    }),
    identity: (host, state = "valid") => {
      const keys = newKeys();
      return {
        key: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
        cert: certificateOf({
          serial: 2,
          issuer,
          issuerKey,
          subject: host,
          publicKey: keys.publicKey,
          validity: state === "valid" ? VALID : EXPIRED,
          extensions: [dnsName(host)],
        }),
      };
    },
  };
}
