// T032 secret-refs: reading one secret (src/secret-refs/SPEC.md § Rules, Secret file and Typed values;
// criteria SR3–SR9, SR11 and SR12 with examples S1–S8). Every secret is invented.
import { mkdirSync, statSync, symlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  modeOf,
  openFilesUnder,
  removeTempDirs,
  withNamedPipe,
} from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { snapshot } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { expectError, MARKERS, secretsWith, valueOf } from "../../tests/helpers/secret-refs.js";
import type { SecretError } from "./index.js";

afterEach(removeTempDirs);

/** SPEC § Rules, written out here on purpose. */
const MAX_SECRET_BYTES = 65_536;
const REF = "secret:example-text";
const NAME = "example-text";

const named = (kind: Exclude<SecretError["kind"], "invalid-ref">, name = NAME): SecretError => ({
  kind,
  name,
});

describe("SR12 synthetic examples", () => {
  const STORE_PATH = "/var/lib/example-app/store/app.db";

  it("S1: text without the line break at the end", () => {
    const { secrets } = secretsWith({ "example-text": "synthetic value\n" });
    expect(secrets.text(REF)).toStrictEqual({ ok: true, value: "synthetic value" });
  });

  it("S2: an absolute path", () => {
    const { secrets } = secretsWith({ "store-path": `${STORE_PATH}\n` });
    expect(secrets.path("secret:store-path")).toStrictEqual({ ok: true, value: STORE_PATH });
  });

  it("S3: a key of 32 bytes with the value 7", () => {
    const { secrets } = secretsWith({ "store-key": "07".repeat(32) });
    const key = valueOf(secrets.key("secret:store-key", 32));
    expect(key).toBeInstanceOf(Uint8Array);
    expect(Array.from(key)).toEqual(new Array(32).fill(7));
  });

  it("S4: a key that is too short", () => {
    const { secrets } = secretsWith({ "store-key": "07".repeat(31) });
    expectError(secrets.key("secret:store-key", 32), named("invalid-key", "store-key"));
  });

  it("S5: no file", () => {
    expectError(secretsWith().secrets.key("secret:store-key", 32), named("missing", "store-key"));
  });

  it("S6: a file that others can read", () => {
    const { secrets, put } = secretsWith();
    put("store-path", STORE_PATH, 0o644);
    expectError(secrets.path("secret:store-path"), named("permissions", "store-path"));
  });

  it("S7: a relative path", () => {
    const { secrets } = secretsWith({ "store-path": "store/app.db" });
    expectError(secrets.path("secret:store-path"), named("invalid-path", "store-path"));
  });

  it("S8: text that is no reference", () => {
    expectError(secretsWith().secrets.text("not-a-reference"), { kind: "invalid-ref" });
  });
});

describe("SR3 text removes one line break at the end and nothing else", () => {
  it.each([
    ["no line break", "synthetic", "synthetic"],
    ["one \\n", "synthetic\n", "synthetic"],
    ["one \\r\\n", "synthetic\r\n", "synthetic"],
    ["two \\n: one stays", "synthetic\n\n", "synthetic\n"],
    ["two \\r\\n: one stays", "synthetic\r\n\r\n", "synthetic\r\n"],
    ["a lone \\r stays", "synthetic\r", "synthetic\r"],
    ["spaces at both ends stay", "  synthetic \t \n", "  synthetic \t "],
    ["a line break at the start and in the middle stay", "\na\nb\n", "\na\nb"],
    ["only spaces", "  \n", "  "],
    ["characters outside ASCII", "blåbær ✓ 😀\n", "blåbær ✓ 😀"],
  ])("%s", (_what, content, value) => {
    const { secrets } = secretsWith({ [NAME]: content });
    expect(secrets.text(REF)).toStrictEqual({ ok: true, value });
  });
});

describe("SR4 file modes", () => {
  it.each(["600", "400", "440", "640"])("mode 0%s passes", (octal) => {
    const mode = Number.parseInt(octal, 8);
    const { secrets, put } = secretsWith();
    put(NAME, "synthetic", mode);
    expect(secrets.text(REF)).toStrictEqual({ ok: true, value: "synthetic" });
  });

  it.each(["644", "604", "601", "620", "660"])("mode 0%s gives permissions", (octal) => {
    const mode = Number.parseInt(octal, 8);
    const { secrets, put } = secretsWith();
    put(NAME, MARKERS.value, mode);
    for (const result of [secrets.text(REF), secrets.path(REF), secrets.key(REF, 32)])
      expectError(result, named("permissions"));
  });
});

describe("SR5 missing and special files", () => {
  it("a missing file gives missing from every call", () => {
    const { secrets } = secretsWith();
    for (const result of [secrets.text(REF), secrets.path(REF), secrets.key(REF, 32)])
      expectError(result, named("missing"));
  });

  it("a directory gives unreadable", () => {
    const { secrets, dir } = secretsWith();
    mkdirSync(join(dir, NAME), { mode: 0o700 });
    expectError(secrets.text(REF), named("unreadable"));
  });

  it("a symbolic link gives unreadable, whether its target is a valid file or missing", () => {
    const { secrets, dir, put } = secretsWith();
    put("other", "synthetic");
    symlinkSync(join(dir, "other"), join(dir, NAME));
    symlinkSync(join(dir, "nowhere"), join(dir, "to-nothing"));
    expect(secrets.text("secret:other").ok).toBe(true);
    expectError(secrets.text(REF), named("unreadable"));
    expectError(secrets.text("secret:to-nothing"), named("unreadable", "to-nothing"));
  });

  it("a named pipe gives unreadable without blocking", () => {
    const { secrets, dir } = secretsWith();
    expectError(
      withNamedPipe(join(dir, NAME), () => secrets.text(REF)),
      named("unreadable"),
    );
  });
});

describe("SR6 size and encoding", () => {
  it("65 536 bytes pass and 65 537 give too-large, counted with the line break", () => {
    const { secrets, put } = secretsWith();
    const longest = "a".repeat(MAX_SECRET_BYTES);
    put(NAME, longest);
    expect(valueOf(secrets.text(REF)) === longest).toBe(true);
    put(NAME, `${longest}a`);
    expectError(secrets.text(REF), named("too-large"));
    put(NAME, `${longest}\n`);
    expectError(secrets.text(REF), named("too-large"));
  });

  it.each([
    ["invalid UTF-8", Buffer.from([0x61, 0xff, 0x62])],
    ["a cut-off UTF-8 character", Buffer.from([0x61, 0xc3])],
    ["a byte-order mark", Buffer.from("\ufeffsynthetic")],
    ["a NUL", Buffer.from("syn\0thetic")],
  ])("%s gives invalid-text", (_what, content) => {
    const { secrets } = secretsWith({ [NAME]: content });
    expectError(secrets.text(REF), named("invalid-text"));
  });

  it.each([
    ["an empty file", ""],
    ["a file with only \\n", "\n"],
    ["a file with only \\r\\n", "\r\n"],
  ])("%s gives empty", (_what, content) => {
    const { secrets } = secretsWith({ [NAME]: content });
    for (const result of [secrets.text(REF), secrets.path(REF), secrets.key(REF, 32)])
      expectError(result, named("empty"));
  });
});

describe("SR7 invalid references", () => {
  it.each([
    "abc123token",
    "secret:",
    "secret:Upper",
    "secret:../x",
    "secret:a/b",
    "",
    "secret:-a",
    "secret:a.b",
    "secret:a_b",
    "secret:a ",
    " secret:a",
    "secret:a\n",
    "SECRET:a",
    "secret:secret:a",
    `secret:${MARKERS.ref}`,
  ])("%j gives only { kind: invalid-ref }", (ref) => {
    const { secrets, dir, put } = secretsWith();
    // Files that a lax check would find.
    for (const name of ["abc123token", "Upper", "a", "-a", "a.b", "a_b"]) put(name, MARKERS.value);
    put("../x", MARKERS.value);
    mkdirSync(join(dir, "sub"));
    for (const result of [secrets.text(ref), secrets.path(ref), secrets.key(ref, 32)])
      expectError(result, { kind: "invalid-ref" });
  });
});

describe("SR8 paths", () => {
  it("an absolute path passes, also when nothing is there", () => {
    const { secrets, put } = secretsWith();
    for (const path of ["/nowhere/app.db", "/", "/srv/..app/db..", "/srv/with space/blå"]) {
      put(NAME, `${path}\n`);
      expect(secrets.path(REF)).toStrictEqual({ ok: true, value: path });
    }
  });

  it.each([
    ["a relative path", "store/app.db"],
    ["a relative path with a dot", "./app.db"],
    ["a .. segment", "/srv/../app.db"],
    ["a trailing .. segment", "/srv/.."],
    ["two lines", "/srv/app.db\n/srv/other.db"],
    ["two line breaks at the end", "/srv/app.db\n\n"],
    ["a tab", "/srv/a\tb"],
    ["the control character U+007F", "/srv/a\u007fb"],
    ["a space before the path", " /srv/app.db"],
  ])("%s gives invalid-path", (_what, content) => {
    const { secrets } = secretsWith({ [NAME]: content });
    expectError(secrets.path(REF), named("invalid-path"));
  });
});

describe("SR9 keys", () => {
  const BYTES = Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff);
  const HEX = Buffer.from(BYTES).toString("hex");

  it("64 hex digits in lower, upper and mixed case give the 32 bytes", () => {
    const { secrets, put } = secretsWith();
    const mixed = HEX.replace(/[a-f]/g, (digit, at: number) =>
      at % 2 === 0 ? digit.toUpperCase() : digit,
    );
    for (const content of [HEX, HEX.toUpperCase(), mixed, `${HEX}\n`]) {
      put(NAME, content);
      expect(Array.from(valueOf(secrets.key(REF, 32)))).toEqual(BYTES);
    }
  });

  it.each([
    ["62 digits", HEX.slice(2)],
    ["63 digits", HEX.slice(1)],
    ["65 digits", `${HEX}0`],
    ["66 digits", `${HEX}00`],
    ["a character that is no hex digit", `${HEX.slice(1)}g`],
    ["a 0x prefix and 64 digits", `0x${HEX}`],
    ["a 0x prefix and 62 digits", `0x${HEX.slice(2)}`],
    ["a space at the end", `${HEX} `],
    ["a space instead of a digit", `${HEX.slice(1)} `],
    ["two line breaks at the end", `${HEX}\n\n`],
    ["digits outside ASCII", `${HEX.slice(1)}\uff11`],
  ])("%s gives invalid-key", (_what, content) => {
    const { secrets } = secretsWith({ [NAME]: content });
    expectError(secrets.key(REF, 32), named("invalid-key"));
  });

  it("each call returns a new array, so that a caller can overwrite it", () => {
    const { secrets } = secretsWith({ [NAME]: HEX });
    const first = valueOf(secrets.key(REF, 32));
    const second = valueOf(secrets.key(REF, 32));
    expect(second).not.toBe(first);
    first.fill(0);
    expect(Array.from(second)).toEqual(BYTES);
    expect(Array.from(valueOf(secrets.key(REF, 32)))).toEqual(BYTES);
  });

  it("a number of bytes that is no positive safe integer throws RangeError without the value", () => {
    const { secrets } = secretsWith({ [NAME]: MARKERS.value });
    for (const bytes of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      let thrown: unknown = null;
      try {
        secrets.key(REF, bytes);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, String(bytes)).toBeInstanceOf(RangeError);
      expect((thrown as Error).message).not.toContain(MARKERS.value);
    }
  });

  it("the longest key is half of the size limit", () => {
    const { secrets } = secretsWith({ [NAME]: "07".repeat(MAX_SECRET_BYTES / 2) });
    const key = valueOf(secrets.key(REF, MAX_SECRET_BYTES / 2));
    expect(key.length).toBe(MAX_SECRET_BYTES / 2);
    expect(key.every((byte) => byte === 7)).toBe(true);
  });
});

describe("SR11 no cache, no writes, no open file left", () => {
  it("a changed, new or deleted file counts on the next call", () => {
    const { secrets, put } = secretsWith();
    expectError(secrets.text(REF), named("missing"));
    put(NAME, "first");
    expect(valueOf(secrets.text(REF))).toBe("first");
    put(NAME, "second");
    expect(valueOf(secrets.text(REF))).toBe("second");
    put(NAME, "second", 0o644);
    expectError(secrets.text(REF), named("permissions"));
  });

  it("no call changes a file's content, mode or modification time, or leaves a file open", () => {
    const { secrets, dir, put } = secretsWith();
    const contents: Record<string, string | Uint8Array> = {
      path: "/srv/app.db",
      key: "07".repeat(32),
      empty: "",
      binary: Buffer.from([0xff]),
      large: "a".repeat(MAX_SECRET_BYTES + 1),
    };
    for (const [name, content] of Object.entries(contents)) put(name, content);
    put("shared", "synthetic", 0o644);
    mkdirSync(join(dir, "directory"));
    const past = new Date("2030-01-01T00:00:00Z");
    for (const name of [...Object.keys(contents), "shared"])
      utimesSync(join(dir, name), past, past);
    const before = snapshot(dir);
    for (const name of [...Object.keys(contents), "shared", "directory", "missing"]) {
      const ref = `secret:${name}`;
      secrets.text(ref);
      secrets.path(ref);
      secrets.key(ref, 32);
      expect(openFilesUnder(dir), name).toEqual([]);
    }
    expect(snapshot(dir)).toEqual(before);
    expect(statSync(join(dir, "key")).mtimeMs).toBe(past.getTime());
    expect(modeOf(join(dir, "shared"))).toBe(0o644);
  });
});
