// T135 SB1 adapter: createClient, the client id and secret from the text of a secret (SPEC.md § Client id and
// secret; acceptance criterion LT9; synthetic example L12).
import { inspect } from "node:util";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { SETUP } from "../../../tests/helpers/sb1.js";
import { createClient } from "./index.js";

const ID = SETUP.clientId;
const SECRET = SETUP.clientSecret;
const LONGEST = "a".repeat(1024);

/** The id and the secret that createClient reads; null for a refused text. */
function read(credentials: string): readonly [string, string] | null {
  const result = createClient(credentials);
  return result.ok ? [result.value.clientId(), result.value.clientSecret()] : null;
}

/** Everything that printing `value` can show. */
const printed = (value: unknown): string =>
  [
    JSON.stringify(value),
    inspect(value),
    inspect(value, { showHidden: true, depth: Infinity, getters: true }),
  ].join("\n");

describe("LT9 createClient accepts", () => {
  it.each([
    ["L12: \\n", `${ID}\n${SECRET}`],
    ["L12: \\r\\n", `${ID}\r\n${SECRET}`],
    ["L12: \\n, also at the end", `${ID}\n${SECRET}\n`],
    ["L12: \\r\\n, also at the end", `${ID}\r\n${SECRET}\r\n`],
    ["\\n, and \\r\\n at the end", `${ID}\n${SECRET}\r\n`],
  ])("%s", (_what, credentials) => {
    expect(read(credentials)).toEqual([ID, SECRET]);
  });

  it.each([
    ["1 character each, the ends of the range", "!", "~"],
    ["1024 characters each", LONGEST, LONGEST],
    ["other signs", "c:1", "s+/2=&%"],
  ])("%s", (_what, id, secret) => {
    expect(read(`${id}\n${secret}`)).toEqual([id, secret]);
  });
});

const REFUSED: readonly (readonly [string, string])[] = [
  ["L12: empty", ""],
  ["L12: only one line", ID],
  ["only one line, with a line break", `${ID}\n`],
  ["L12: three lines", `${ID}\n${SECRET}\nTHIRD-SYNTH`],
  ["two line breaks at the end", `${ID}\n${SECRET}\n\n`],
  ["L12: an empty first line", `\n${SECRET}`],
  ["an empty line before both", `\n${ID}\n${SECRET}`],
  ["an empty second line", `${ID}\n\n`],
  ["an empty line between them", `${ID}\n\n${SECRET}`],
  ["L12: a space in the id", `synthetic client\n${SECRET}`],
  ["a space after the id", `${ID} \n${SECRET}`],
  ["a space before the secret", `${ID}\n ${SECRET}`],
  ["a tab in the secret", `${ID}\nSECRET\tSYNTH`],
  ["the character after ~ in the secret", `${ID}\n${SECRET}\u007f`],
  ["L12: å in the secret", `${ID}\nSECRET-å`],
  ["a byte order mark before the id", `\ufeff${ID}\n${SECRET}`],
  ["a \\r without \\n between them", `${ID}\r${SECRET}`],
  ["a \\r without \\n at the end", `${ID}\n${SECRET}\r`],
  ["two \\r before the \\n", `${ID}\r\r\n${SECRET}`],
  ["an id of 1025 characters", `${LONGEST}a\n${SECRET}`],
  ["L12: a secret of 1025 characters", `${ID}\n${LONGEST}a`],
];

describe("LT9 createClient refuses, and the error holds no part of the text", () => {
  it.each(REFUSED)("%s", (_what, credentials) => {
    const result = createClient(credentials);
    expect(result).toStrictEqual({ ok: false, error: { kind: "invalid-credentials" } });
    const text = printed(result);
    for (const part of credentials.split(/\s+/).filter((p) => p !== ""))
      expect(text.includes(part)).toBe(false);
  });
});

describe("LT9 printing a result shows neither value", () => {
  it("JSON.stringify and util.inspect, of the result, the client and its functions", () => {
    const result = createClient(`${ID}\n${SECRET}`);
    if (!result.ok) throw new Error("expected a client");
    const { value } = result;
    expect([value.clientId(), value.clientSecret()]).toEqual([ID, SECRET]);
    for (const shown of [result, value, value.clientId, value.clientSecret]) {
      expect(printed(shown)).not.toContain(ID);
      expect(printed(shown)).not.toContain(SECRET);
    }
  });
});

describe("LT9 properties", () => {
  const unit = fc.integer({ min: 0x21, max: 0x7e }).map((n) => String.fromCharCode(n));
  const usable = fc.string({ unit, minLength: 1, maxLength: 1024, size: "max" });

  it("any two usable lines are read back unchanged", () => {
    const between = fc.constantFrom("\n", "\r\n");
    const end = fc.constantFrom("", "\n", "\r\n");
    fc.assert(
      fc.property(usable, between, usable, end, (id, lineBreak, secret, last) => {
        expect(read(`${id}${lineBreak}${secret}${last}`)).toEqual([id, secret]);
      }),
    );
  });

  it("one character outside the range, anywhere in a line, is refused", () => {
    // Line breaks have examples of their own: at the end of a line they are allowed.
    const outside = fc
      .string({ unit: "binary", minLength: 1, maxLength: 1 })
      .filter((c) => !/^[!-~\n\r]/.test(c));
    const short = fc.string({ unit, minLength: 1, maxLength: 100 });
    fc.assert(
      fc.property(short, short, outside, fc.boolean(), fc.nat(), (id, secret, bad, first, at) => {
        const spoil = (line: string) => {
          const cut = at % (line.length + 1);
          return line.slice(0, cut) + bad + line.slice(cut);
        };
        expect(read(first ? `${spoil(id)}\n${secret}` : `${id}\n${spoil(secret)}`)).toBeNull();
      }),
    );
  });
});
