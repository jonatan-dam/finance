// T070 amendment, built by T072: createSigner, the signer from the text of a bank's credentials secret
// (SPEC.md § Signer and HTTP client; acceptance criteria A44 and A45). Every key is generated when the
// test runs; no key or part of one is in the repository.
import { generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { createSigner, type Signer } from "./index.js";

const ID = "synthetic-app-1";
const INVALID = { ok: false, error: { kind: "invalid-credentials" } };

/** Generated once per bit length: making an RSA key is slow. */
const RSA = generateKeyPairSync("rsa", { modulusLength: 2048 });
const RSA_OTHER = generateKeyPairSync("rsa", { modulusLength: 2048 });
const RSA_1024 = generateKeyPairSync("rsa", { modulusLength: 1024 });
const EC = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

type PrivateForm = "pkcs8" | "pkcs1" | "sec1";
const pem = (key: KeyObject, type: PrivateForm = "pkcs8") => key.export({ type, format: "pem" });
const encrypted = (type: "pkcs8" | "pkcs1") =>
  RSA.privateKey.export({
    type,
    format: "pem",
    cipher: "aes-256-cbc",
    passphrase: "synthetic-passphrase",
  });

const PKCS8 = pem(RSA.privateKey);
const PKCS1 = pem(RSA.privateKey, "pkcs1");
const crlf = (text: string) => text.replaceAll("\n", "\r\n");

function signerOf(credentials: string): Signer {
  const result = createSigner(credentials);
  if (!result.ok) throw new Error("expected a signer");
  return result.value;
}

/** True when `signature` is the RS256 signature of `input` by the test key. */
function verifies(input: Uint8Array, signature: Uint8Array, key = RSA.publicKey): boolean {
  return verify("sha256", input, key, signature);
}

describe("A44 createSigner accepts the id line and an RSA private key", () => {
  it.each([
    ["PKCS#8, \\n", `${ID}\n${PKCS8}`],
    ["PKCS#1, \\n", `${ID}\n${PKCS1}`],
    ["PKCS#8, \\r\\n", crlf(`${ID}\n${PKCS8}`)],
    ["PKCS#1, \\r\\n", crlf(`${ID}\n${PKCS1}`)],
    ["no line end after the PEM", `${ID}\n${PKCS8.trimEnd()}`],
    ["blank lines and spaces around the PEM", `${ID}\n\n  \n${PKCS8}\n \n`],
  ])("%s: keyId is the first line, and sign verifies as RS256", async (_what, credentials) => {
    const signer = signerOf(credentials);
    expect(signer.keyId).toBe(ID);
    const input = new TextEncoder().encode("synthetic-header.synthetic-claims");
    const signature = await signer.sign(input);
    expect(signature).toBeInstanceOf(Uint8Array);
    expect(signature).toHaveLength(256);
    expect(verifies(input, signature)).toBe(true);
  });

  it("each signature is of its own input, also an empty one", async () => {
    const signer = signerOf(`${ID}\n${PKCS8}`);
    const a = new Uint8Array([1, 2, 3]);
    const empty = new Uint8Array();
    const [ofA, ofEmpty] = await Promise.all([signer.sign(a), signer.sign(empty)]);
    expect(verifies(a, ofA)).toBe(true);
    expect(verifies(empty, ofEmpty)).toBe(true);
    expect(verifies(a, ofEmpty)).toBe(false);
  });

  it("two signers each keep their own id and key", async () => {
    const first = signerOf(`first-id\n${PKCS8}`);
    const second = signerOf(`second-id\n${pem(RSA_OTHER.privateKey)}`);
    const input = new Uint8Array([7]);
    expect([first.keyId, second.keyId]).toEqual(["first-id", "second-id"]);
    expect(verifies(input, await first.sign(input))).toBe(true);
    expect(verifies(input, await second.sign(input), RSA_OTHER.publicKey)).toBe(true);
  });

  it.each([
    ["1 character", "a"],
    ["128 characters", "a".repeat(128)],
    ["letters in both cases, digits and hyphens", "Ab-09-zZ"],
  ])("an id of %s is accepted", (_what, id) => {
    expect(signerOf(`${id}\n${PKCS8}`).keyId).toBe(id);
  });
});

/** Half of the PEM's inner lines left out: the text is a PEM block, but not a key. */
function withoutHalf(text: string): string {
  const lines = text.trimEnd().split("\n");
  const inner = lines.slice(1, -1);
  return [lines[0], ...inner.slice(0, inner.length / 2), lines.at(-1), ""].join("\n");
}

const REFUSED: readonly (readonly [string, string])[] = [
  ["an empty text", ""],
  ["only an id", ID],
  ["only an id and a line end", `${ID}\n`],
  ["only a PEM", PKCS8],
  ["an empty first line", `\n${PKCS8}`],
  ["an id with a space", `synthetic app\n${PKCS8}`],
  ["an id with a space after it", `${ID} \n${PKCS8}`],
  ["an id of 129 characters", `${"a".repeat(129)}\n${PKCS8}`],
  ["an id with an underscore", `synthetic_app\n${PKCS8}`],
  ["an id with a letter outside ASCII", `synthetic-å\n${PKCS8}`],
  ["text between the id and the PEM", `${ID}\nsynthetic note\n${PKCS8}`],
  ["two PEM blocks, the same key twice", `${ID}\n${PKCS8}${PKCS8}`],
  [
    "two PEM blocks, a private and a public key",
    `${ID}\n${PKCS8}${RSA.publicKey.export({ type: "spki", format: "pem" })}`,
  ],
  ["a public key", `${ID}\n${RSA.publicKey.export({ type: "spki", format: "pem" })}`],
  ["an encrypted PKCS#8 key", `${ID}\n${encrypted("pkcs8")}`],
  ["an encrypted PKCS#1 key", `${ID}\n${encrypted("pkcs1")}`],
  ["an EC key as PKCS#8", `${ID}\n${pem(EC.privateKey)}`],
  ["an EC key as SEC1", `${ID}\n${pem(EC.privateKey, "sec1")}`],
  ["an RSA key of 1024 bits", `${ID}\n${pem(RSA_1024.privateKey)}`],
  ["a damaged PEM, half of it missing", `${ID}\n${withoutHalf(PKCS8)}`],
  ["a damaged PEM, without its last line", `${ID}\n${PKCS8.slice(0, PKCS8.indexOf("-----END"))}`],
];

/** What no output may hold: each 16-character piece of the PEM's lines, and its first and last line. */
function piecesOf(credentials: string): string[] {
  const start = credentials.indexOf("-----BEGIN");
  if (start < 0) return [];
  return credentials
    .slice(start)
    .split(/\r?\n/)
    .flatMap((line) => line.match(/.{16}/g) ?? []);
}

/** Everything `inspect` can show of a value, hidden properties included. */
const inspected = (value: unknown) =>
  inspect(value, {
    depth: Infinity,
    showHidden: true,
    maxStringLength: null,
    maxArrayLength: null,
  });

describe("A45 createSigner gives invalid-credentials, and nothing else, for", () => {
  it.each(REFUSED)("%s", (_what, credentials) => {
    const result = createSigner(credentials);
    expect(result).toStrictEqual(INVALID);
    const text = JSON.stringify(result) + inspected(result) + inspect(result);
    for (const piece of piecesOf(credentials)) expect(text).not.toContain(piece);
  });
});

describe("A45 no JSON.stringify or util.inspect of an accepted result holds a part of the PEM", () => {
  it.each([
    ["PKCS#8", `${ID}\n${PKCS8}`],
    ["PKCS#1", crlf(`${ID}\n${PKCS1}`)],
  ])("%s: both show the keyId at most", async (_what, credentials) => {
    const result = createSigner(credentials);
    const signer = signerOf(credentials);
    await signer.sign(new Uint8Array([1])); // using it must not add anything either
    const pieces = piecesOf(credentials);
    expect(pieces.length).toBeGreaterThan(50);

    const json = JSON.parse(JSON.stringify(signer)) as Record<string, unknown>;
    expect({ keyId: ID, ...json }).toEqual({ keyId: ID });

    for (const value of [result, signer]) {
      const text = inspected(value) + inspect(value) + JSON.stringify(value);
      for (const piece of pieces) expect(text).not.toContain(piece);
      expect(text).not.toMatch(/KeyObject|Buffer|Uint8Array/);
    }
  });
});
