// T186 import command, SB1 route: secrecy (src/import-command/SPEC.md § Lines and exit codes of the SB1 route; criterion
// IB11). `command` checks that every line has a form of the SPEC and that no line holds a marker of the world.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putSecret } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { at, type Over } from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankOf,
  clientText,
  COFFEE_SB1,
  type FactsOver,
  itemsText,
  removeSecret,
  run,
  sb1Facts,
  sb1World,
  type Sb1World,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const TEXT = "TEXTMARK-Q7";
const TOKENS = ["REFMARK-Q7-first", "REFMARK-Q7-2", "ACCMARK-Q7-2"] as const;
const KEYS = ["KEYMARK-Q7-1", "KEYMARK-Q7-2"] as const;
const CONSENT_ID = "ab12".repeat(8);
const CLAIM_BYTE = 0xbe;
const MARKERS = [
  ...[TEXT, "REFMARK-Q7", "ACCMARK-Q7", "KEYMARK-Q7", "CIDMARK-Q7", "SECMARK-Q7", "BANKMARK-Q7"],
  ...[CONSENT_ID, "bebebebe", "login.example", "api.example", "/syn/"],
  // The amounts, as the bank writes them and in øre.
  ...["7654", "8765"],
];
const PARAMETER: FactsOver = { login: { "api.bank_parameter": "bankid" } };

async function markedWorld(): Promise<Sb1World> {
  const links = [
    { accountId: "acc-001", accountKey: KEYS[0], matchKey: "KEYMARK-Q7" },
    { accountId: "acc-002", accountKey: KEYS[1], matchKey: null },
  ];
  const w = await sb1World({
    config: [
      (doc) => {
        bankOf(doc, "bank-a").bank_key = "BANKMARK-Q7";
      },
    ],
    facts: PARAMETER,
    document: docA({ id: CONSENT_ID, refreshToken: TOKENS[0], links }),
  });
  putSecret(w.setup, "bank-a", clientText("CIDMARK-Q7", "SECMARK-Q7"));
  w.markers.push(...MARKERS);
  w.bank.valid = TOKENS[0];
  w.bank.names = { access: "ACCMARK-Q7-", refresh: "REFMARK-Q7-" };
  w.bank.more = { note: TEXT };
  w.bank.answers[KEYS[0]] = itemsText([
    {
      ...COFFEE_SB1,
      amount: "-7654.32",
      ...{ description: `"${TEXT}"`, transactionTitle: `"${TEXT}"` },
      ...{ remoteAccountName: `"${TEXT}"`, remoteAccountNumber: `"${TEXT}"` },
    },
  ]);
  w.bank.balances[KEYS[0]] = "8765.43";
  w.bank.balances[KEYS[1]] = "8765.44";
  return w;
}
const randomBytes = (count: number): Uint8Array => new Uint8Array(count).fill(CLAIM_BYTE);

/** No file in the directory of the store holds a token as UTF-8. */
function expectNoTokenOnDisk(w: Sb1World): void {
  const files = readdirSync(w.setup.dataDir, { recursive: true, withFileTypes: true }).filter((e) =>
    e.isFile(),
  );
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const bytes = readFileSync(join(file.parentPath, file.name));
    for (const token of TOKENS) expect(bytes.includes(token), file.name).toBe(false);
  }
}

/** Every way in which a text of the bank, a token or a setting could come into a line. */
const CASES: readonly (readonly [string, number, (w: Sb1World) => Over | undefined])[] = [
  ["a complete import", 0, () => undefined],
  [
    "answers with errors and items that cannot be read",
    2,
    (w) => {
      w.bank.answers[KEYS[0]] = itemsText([{ amount: `"${TEXT}"` }], { errors: `["${TEXT}"]` });
      return undefined;
    },
  ],
  [
    "a refresh that is refused with a text",
    2,
    (w) => {
      w.bank.on = (op) =>
        op === "refresh-tokens"
          ? reply(400, { error: "invalid_grant", error_description: TEXT })
          : undefined;
      return undefined;
    },
  ],
  [
    "answers that are no JSON",
    2,
    (w) => {
      w.bank.on = (op) => (op === "refresh-tokens" ? undefined : reply(200, `{${TEXT}`));
      return undefined;
    },
  ],
  [
    "answers with another status and a text",
    2,
    (w) => {
      w.bank.on = (op) => (op === "refresh-tokens" ? undefined : reply(500, TEXT));
      return undefined;
    },
  ],
  [
    "an http that throws every marker",
    2,
    () => ({
      http: () => {
        throw new Error([...MARKERS, ...TOKENS].join(" "));
      },
    }),
  ],
  [
    "a randomBytes that throws every marker",
    2,
    () => ({
      randomBytes: () => {
        throw new Error([...MARKERS, ...TOKENS].join(" "));
      },
    }),
  ],
  [
    "a secret that cannot be used",
    2,
    (w) => {
      putSecret(w.setup, "bank-a", `SECMARK-Q7 ${TEXT}`);
      return undefined;
    },
  ],
  [
    "a missing secret",
    2,
    (w) => {
      removeSecret(w);
      return undefined;
    },
  ],
  [
    "a fact with a wrong form",
    2,
    (w) => {
      sb1Facts(w.setup, { ...PARAMETER, reader: { "api.base_url": `http://api.example/${TEXT}` } });
      return undefined;
    },
  ],
];

describe("IB11 secrecy", () => {
  it.each(CASES)(
    "%s: no line holds a marker, and no file holds a token",
    async (_name, code, change) => {
      const w = await markedWorld();
      const over = change(w) ?? {};
      const ran = await run(w, at("06:05"), { randomBytes, ...over });
      expect(ran.code).toBe(code);
      expect(ran.out).toHaveLength(4);
      expectNoTokenOnDisk(w);
    },
  );

  it("the markers were in use: the requests of a complete import hold them", async () => {
    const w = await markedWorld();
    const ran = await run(w, at("06:05"), { randomBytes });
    const sent = JSON.stringify(ran.requests);
    for (const text of [TOKENS[0], TOKENS[2], ...KEYS, "CIDMARK-Q7", "SECMARK-Q7", "login.example"])
      expect(sent).toContain(text);
    // The bank_key is for the login page only.
    expect(sent).not.toContain("BANKMARK-Q7");
  });
});
