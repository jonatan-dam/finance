// T032 store: the access link file (src/store/SPEC.md § Access link file; criteria AL1–AL7, the five
// synthetic examples and the property invariant). Links are invented: the SPEC's L1 and L2 are 43 times
// the same letter. Every file is in a new temporary directory.
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf, openFilesUnder, withNamedPipe, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installGuards,
  MARKERS,
  RUNS_AS_ROOT,
  snapshot,
  tempDir,
} from "../../tests/helpers/scenarios.js";
import type { MoneyResult } from "../core/index.js";
import { type AccessLinkFile, type AccessLinkFileError, createAccessLinkFile } from "./index.js";

installGuards();

const linkWith = (token: string, port = "8790"): string =>
  `http://127.0.0.1:${port}/login?token=${token}`;
const L1 = linkWith("A".repeat(43));
const L2 = linkWith("B".repeat(43));
const FILE = "access-link";
const OK = { ok: true, value: null };
const failed = (kind: AccessLinkFileError["kind"]) => ({ ok: false, error: { kind } });

/** A path in a new directory whose name has the path marker, with `content` in the file unless it is null. */
function place(content: string | null, mode?: number): { dir: string; path: string } {
  const dir = tempDir();
  const path = join(dir, FILE);
  if (content !== null) writeWithMode(path, content, mode);
  return { dir, path };
}

const text = (path: string): string => readFileSync(path, "utf8");

describe("AL1 exports", () => {
  it("createAccessLinkFile and its two types are exported with the SPEC's signatures (type checker)", () => {
    expectTypeOf(createAccessLinkFile).parameters.toEqualTypeOf<[{ readonly path: string }]>();
    expectTypeOf(createAccessLinkFile).returns.toEqualTypeOf<AccessLinkFile>();
    expectTypeOf<AccessLinkFile["write"]>().toEqualTypeOf<
      (link: string) => MoneyResult<null, AccessLinkFileError>
    >();
    expectTypeOf<AccessLinkFile["remove"]>().toEqualTypeOf<
      () => MoneyResult<null, AccessLinkFileError>
    >();
    const kinds: Record<AccessLinkFileError["kind"], true> = {
      "not-replaceable": true,
      "io-failed": true,
    };
    expect(Object.keys(kinds)).toHaveLength(2);
  });

  it("creating the object touches no disk", () => {
    const { dir } = place(null);
    const before = snapshot(dir);
    createAccessLinkFile({ path: join(dir, "missing", FILE) });
    expect(snapshot(dir)).toEqual(before);
  });
});

describe("AL2 write creates the file", () => {
  it("example 1: with mode 0600, exactly the link and a line break, and no other file in the directory", () => {
    const { dir, path } = place(null);
    expect(createAccessLinkFile({ path }).write(L1)).toStrictEqual(OK);
    expect(text(path)).toBe(`${L1}\n`);
    expect(modeOf(path)).toBe(0o600);
    expect(snapshot(dir).entries.map((e) => e.name)).toEqual([FILE]);
    expect(openFilesUnder(dir)).toEqual([]);
  });

  it("creates missing parent directories with mode 0700 and leaves the mode of an existing one", () => {
    const { dir } = place(null);
    chmodSync(dir, 0o755);
    const path = join(dir, "one", "two", FILE);
    expect(createAccessLinkFile({ path }).write(L1)).toStrictEqual(OK);
    expect(text(path)).toBe(`${L1}\n`);
    expect(modeOf(join(dir, "one"))).toBe(0o700);
    expect(modeOf(join(dir, "one", "two"))).toBe(0o700);
    expect(modeOf(dir)).toBe(0o755);
  });
});

describe("AL3 write replaces an access link", () => {
  it("a second write replaces the first link", () => {
    const { dir, path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(file.write(L1)).toStrictEqual(OK);
    expect(file.write(L2)).toStrictEqual(OK);
    expect(text(path)).toBe(`${L2}\n`);
    expect(snapshot(dir).entries.map((e) => e.name)).toEqual([FILE]);
  });

  it("example 2: replaces a link that an earlier process left, also one with another port", () => {
    for (const left of [
      L1,
      linkWith("_-".repeat(21) + "z", "65535"),
      linkWith("0".repeat(43), "1"),
    ]) {
      const { path } = place(`${left}\n`);
      expect(createAccessLinkFile({ path }).write(L2), left).toStrictEqual(OK);
      expect(text(path)).toBe(`${L2}\n`);
    }
  });

  it("the result has mode 0600 also when the old file had mode 0644", () => {
    const { path } = place(`${L1}\n`, 0o644);
    expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(OK);
    expect(modeOf(path)).toBe(0o600);
  });

  it("is atomic: the new text goes to a new file that takes the old one's place", () => {
    const { dir, path } = place(`${L1}\n`);
    const otherName = join(dir, "second-name-of-the-old-file");
    linkSync(path, otherName);
    expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(OK);
    expect(text(path)).toBe(`${L2}\n`);
    expect(text(otherName)).toBe(`${L1}\n`);
    expect(statSync(path).ino).not.toBe(statSync(otherName).ino);
  });
});

describe("AL4 write replaces nothing else", () => {
  it.each([
    ["example 3: another text", '{"_synthetic": true}'],
    ["an empty file", ""],
    ["a link without a line break", L1],
    ["a link followed by more text", `${L1}\nmore\n`],
    ["a link with two line breaks", `${L1}\n\n`],
    ["text before a link", `more\n${L1}\n`],
    ["a link with a short token", `${linkWith("A".repeat(42))}\n`],
    ["a link to another host", `${L1.replace("127.0.0.1", "app.example")}\n`],
  ])("%s gives not-replaceable and is unchanged", (_what, content) => {
    const { dir, path } = place(content, 0o644);
    const before = snapshot(dir);
    expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(failed("not-replaceable"));
    expect(snapshot(dir)).toEqual(before);
    expect(openFilesUnder(dir)).toEqual([]);
  });

  it("a symbolic link to a valid link file gives not-replaceable; the link and its target are unchanged", () => {
    const { dir, path } = place(null);
    const target = writeWithMode(join(dir, "target"), `${L1}\n`);
    symlinkSync(target, path);
    const before = snapshot(dir);
    expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(failed("not-replaceable"));
    expect(snapshot(dir)).toEqual(before);
    expect(readlinkSync(path)).toBe(target);
  });

  it("a symbolic link to nothing gives not-replaceable, and its target is not created", () => {
    const { dir, path } = place(null);
    symlinkSync(join(dir, "nowhere"), path);
    expect(createAccessLinkFile({ path }).write(L1)).toStrictEqual(failed("not-replaceable"));
    expect(existsSync(join(dir, "nowhere"))).toBe(false);
    expect(readlinkSync(path)).toBe(join(dir, "nowhere"));
  });

  it("a directory gives not-replaceable and is unchanged", () => {
    const { dir, path } = place(null);
    mkdirSync(path);
    const before = snapshot(dir);
    expect(createAccessLinkFile({ path }).write(L1)).toStrictEqual(failed("not-replaceable"));
    expect(snapshot(dir)).toEqual(before);
  });

  it("a named pipe gives not-replaceable without blocking, and is still a named pipe", () => {
    const { path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(withNamedPipe(path, () => file.write(L1))).toStrictEqual(failed("not-replaceable"));
    expect(statSync(path).isFIFO()).toBe(true);
  });

  it.skipIf(RUNS_AS_ROOT)(
    "a file that cannot be read gives not-replaceable and is unchanged",
    () => {
      const { path } = place(`${L1}\n`, 0o000);
      expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(failed("not-replaceable"));
      expect(modeOf(path)).toBe(0o000);
      chmodSync(path, 0o600);
      expect(text(path)).toBe(`${L1}\n`);
    },
  );
});

describe.skipIf(RUNS_AS_ROOT)("AL5 a directory without write permission", () => {
  it("write gives io-failed, the old file is unchanged, and no temporary file is left", () => {
    const { dir, path } = place(`${L1}\n`);
    chmodSync(dir, 0o500);
    const before = snapshot(dir);
    expect(createAccessLinkFile({ path }).write(L2)).toStrictEqual(failed("io-failed"));
    expect(snapshot(dir)).toEqual(before);
  });

  it("write without an old file gives io-failed and creates nothing", () => {
    const { dir, path } = place(null);
    chmodSync(dir, 0o500);
    expect(createAccessLinkFile({ path }).write(L1)).toStrictEqual(failed("io-failed"));
    expect(snapshot(dir).entries).toEqual([]);
  });

  it("remove (rule 4) gives io-failed, and the file is unchanged", () => {
    const { dir, path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(file.write(L1)).toStrictEqual(OK);
    chmodSync(dir, 0o500);
    expect(file.remove()).toStrictEqual(failed("io-failed"));
    expect(text(path)).toBe(`${L1}\n`);
  });
});

describe("AL6 remove", () => {
  it("example 4: after write, deletes the file; a second remove does nothing", () => {
    const { dir, path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(file.write(L1)).toStrictEqual(OK);
    expect(file.remove()).toStrictEqual(OK);
    expect(snapshot(dir).entries).toEqual([]);
    expect(file.remove()).toStrictEqual(OK);
  });

  it("example 5: before any write, leaves the link of another process", () => {
    const { dir, path } = place(`${L2}\n`);
    const before = snapshot(dir);
    expect(createAccessLinkFile({ path }).remove()).toStrictEqual(OK);
    expect(snapshot(dir)).toEqual(before);
  });

  it("with the file already gone, gives ok", () => {
    const { dir, path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(file.write(L1)).toStrictEqual(OK);
    rmSync(path);
    expect(file.remove()).toStrictEqual(OK);
    expect(snapshot(dir).entries).toEqual([]);
  });

  it("leaves another valid link, an earlier link of its own, and any other text", () => {
    for (const content of [`${linkWith("C".repeat(43))}\n`, `${L1}\n`, `${L2}\nmore\n`, "", "x"]) {
      const { dir, path } = place(null);
      const file = createAccessLinkFile({ path });
      expect(file.write(L1)).toStrictEqual(OK);
      expect(file.write(L2)).toStrictEqual(OK);
      writeWithMode(path, content);
      const before = snapshot(dir);
      expect(file.remove(), JSON.stringify(content)).toStrictEqual(OK);
      expect(snapshot(dir)).toEqual(before);
    }
  });

  it("leaves a symbolic link, also one to a file with its own last link", () => {
    const { dir, path } = place(null);
    const file = createAccessLinkFile({ path });
    expect(file.write(L1)).toStrictEqual(OK);
    rmSync(path);
    symlinkSync(writeWithMode(join(dir, "target"), `${L1}\n`), path);
    const before = snapshot(dir);
    expect(file.remove()).toStrictEqual(OK);
    expect(snapshot(dir)).toEqual(before);
  });
});

/** The RangeError that `call` throws. */
function rangeError(call: () => unknown): Error {
  try {
    call();
  } catch (error) {
    expect(error).toBeInstanceOf(RangeError);
    return error as Error;
  }
  throw new Error("expected a RangeError, but nothing was thrown");
}

describe("AL7 arguments and messages", () => {
  it.each([
    ["a relative path", `${MARKERS.path}/access-link`],
    ["a relative path with a dot", `./${MARKERS.path}`],
    ["a .. segment", `/run/${MARKERS.path}/../access-link`],
    ["a trailing .. segment", `/run/${MARKERS.path}/..`],
    ["an empty path", ""],
  ])("%s makes createAccessLinkFile throw RangeError without the path", (_what, path) => {
    const { message } = rangeError(() => createAccessLinkFile({ path }));
    expect(message).not.toContain(MARKERS.path);
  });

  const token = "tokenmarker-Zq9w".padEnd(43, "x");
  it.each([
    ["another host", `http://app.example:8790/login?token=${token}`],
    ["localhost", `http://localhost:8790/login?token=${token}`],
    ["no port", `http://127.0.0.1/login?token=${token}`],
    ["a port of six digits", linkWith(token, "123456")],
    ["another scheme", `https://127.0.0.1:8790/login?token=${token}`],
    ["another path", `http://127.0.0.1:8790/logout?token=${token}`],
    ["a token of 42 characters", linkWith(token.slice(1))],
    ["a token of 44 characters", linkWith(`${token}x`)],
    ["a character outside base64url", linkWith(`${token.slice(1)}=`)],
    ["a line break at the end", `${linkWith(token)}\n`],
    ["text before the link", ` ${linkWith(token)}`],
    ["an empty text", ""],
  ])(
    "a link with %s makes write throw RangeError without the link, and nothing is written",
    (_what, link) => {
      const { dir, path } = place(null);
      const file = createAccessLinkFile({ path });
      const { message } = rangeError(() => file.write(link));
      expect(message).not.toContain("tokenmarker");
      expect(message).not.toContain(MARKERS.path);
      expect(snapshot(dir).entries).toEqual([]);
    },
  );

  it("a refused link leaves an existing link file unchanged", () => {
    const { dir, path } = place(`${L1}\n`);
    const file = createAccessLinkFile({ path });
    const before = snapshot(dir);
    rangeError(() => file.write("no link"));
    expect(snapshot(dir)).toEqual(before);
  });
});

describe("property: content that is not exactly one access link and a line break is never changed", () => {
  const ONE_LINK = /^http:\/\/127\.0\.0\.1:[0-9]{1,5}\/login\?token=[A-Za-z0-9_-]{43}\n$/;
  const piece = fc.constantFrom(L1, L2, "\n", "\r\n", " ", "\0", "x", "\ufeff");
  const contentArb = fc
    .oneof(
      fc.string(),
      fc.array(piece, { maxLength: 4 }).map((parts) => parts.join("")),
    )
    .filter((content) => !ONE_LINK.test(content));

  it("write gives not-replaceable, remove gives ok, and the file keeps its bytes, mode and time", () => {
    const { dir, path } = place(null);
    fc.assert(
      fc.property(contentArb, (content) => {
        writeWithMode(path, content);
        const before = snapshot(dir);
        const file = createAccessLinkFile({ path });
        expect(file.write(L2)).toStrictEqual(failed("not-replaceable"));
        expect(snapshot(dir)).toEqual(before);
        expect(file.remove()).toStrictEqual(OK);
        expect(snapshot(dir)).toEqual(before);
      }),
      { seed: 32032, numRuns: 100 },
    );
  });

  it("remove after a write leaves any content but the link that was written", () => {
    const { dir, path } = place(null);
    fc.assert(
      fc.property(contentArb, (content) => {
        rmSync(path, { force: true });
        const file = createAccessLinkFile({ path });
        expect(file.write(L1)).toStrictEqual(OK);
        writeWithMode(path, content);
        const before = snapshot(dir);
        expect(file.remove()).toStrictEqual(OK);
        expect(snapshot(dir)).toEqual(before);
      }),
      { seed: 32033, numRuns: 100 },
    );
  });
});
