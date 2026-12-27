// T015 baseline: createBaselineSource (src/store/SPEC.md § Acceptance criteria › Scenarios, Schema and
// Encryption (T015) › Baseline S31–S36, Errors and logs S37–S38; § Scenarios › Rules › Baseline;
// § Synthetic examples › Baseline rows 1–8; § Invariants, the baseline item). Every call is wrapped
// in a snapshot of the directory (names, kinds, contents, modes, modification times) taken before
// and after (S36). Every error is checked for exact fields and markers (S37); console is spied (S38).
// The argument checks (S5) are in scenarios.arguments.test.ts.
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { PIPE_TEST_MS, withUnwrittenPipe } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectError,
  IS_WINDOWS,
  installGuards,
  MARKERS,
  okOf,
  RUNS_AS_ROOT,
  removeTempDirs,
  snapshot,
  tempDir,
} from "../../tests/helpers/scenarios.js";
import type { BaselineReadError, BaselineSource } from "./index.js";
import { createBaselineSource } from "./index.js";

installGuards();

const MAX = 1_024;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const DOC = { version: 1, _synthetic: true };
const DOC_TEXT = '{"version":1,"_synthetic":true}';

type Read = Awaited<ReturnType<BaselineSource>>;

/** Q = D + "/baseline.json" and its source with maxBytes 1 024 (SPEC § Synthetic examples). */
function setup(maxBytes = MAX): { dir: string; Q: string; src: BaselineSource } {
  const dir = tempDir();
  const Q = join(dir, "baseline.json");
  return { dir, Q, src: createBaselineSource({ path: Q, maxBytes }) };
}

/** Calls the source and checks that the directory is unchanged by the call (S36). */
async function readChecked(dir: string, src: BaselineSource): Promise<Read> {
  const before = snapshot(dir);
  const r = await src();
  expect(snapshot(dir)).toEqual(before);
  return r;
}

async function expectBaselineError(
  dir: string,
  src: BaselineSource,
  error: BaselineReadError,
): Promise<void> {
  expectError(await readChecked(dir, src), error);
}

/** A JSON text of exactly `bytes` UTF-8 bytes. */
function jsonOfBytes(bytes: number): string {
  const base = '{"_synthetic":true,"t":""}';
  const text = `{"_synthetic":true,"t":"${"a".repeat(bytes - base.length)}"}`;
  if (Buffer.byteLength(text) !== bytes) throw new Error("jsonOfBytes: length mismatch");
  return text;
}

describe("S31 a synthetic JSON file is read and parsed", () => {
  it("gives ok: true with a deep-equal value (example 2)", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, DOC_TEXT);
    expect(await readChecked(dir, src)).toStrictEqual({ ok: true, value: DOC });
  });

  it("with a leading UTF-8 BOM, the same value (example 3)", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, Buffer.concat([BOM, Buffer.from(DOC_TEXT)]));
    expect(await readChecked(dir, src)).toStrictEqual({ ok: true, value: DOC });
  });

  it("multi-byte characters and surrounding whitespace are read as JSON.parse reads them", async () => {
    const { dir, Q, src } = setup();
    const text = '\n  {"name": "Synthetisk ø €", "list": [1, null, true], "_synthetic": true}\n';
    writeFileSync(Q, text);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(JSON.parse(text));
  });

  it("a symbolic link in a parent directory is followed", async () => {
    const dir = tempDir();
    mkdirSync(join(dir, "real"));
    writeFileSync(join(dir, "real", "baseline.json"), DOC_TEXT);
    symlinkSync(join(dir, "real"), join(dir, "link"));
    const src = createBaselineSource({ path: join(dir, "link", "baseline.json"), maxBytes: MAX });
    expect(await readChecked(dir, src)).toStrictEqual({ ok: true, value: DOC });
  });
});

describe("S32 missing", () => {
  it("no file gives missing (example 1)", async () => {
    const { dir, src } = setup();
    await expectBaselineError(dir, src, { kind: "missing" });
  });

  it("a missing parent directory gives missing, and the parent is not created", async () => {
    const dir = tempDir();
    const parent = join(dir, "not-there");
    const src = createBaselineSource({ path: join(parent, "baseline.json"), maxBytes: MAX });
    await expectBaselineError(dir, src, { kind: "missing" });
    expect(existsSync(parent)).toBe(false);
  });

  it("creating the source touches no disk; the file appearing later is read", async () => {
    const { dir, Q, src } = setup();
    expect(snapshot(dir).entries).toEqual([]);
    writeFileSync(Q, DOC_TEXT);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(DOC);
  });
});

describe("S33 unreadable", () => {
  it("a directory at the path (example 7)", async () => {
    const { dir, Q, src } = setup();
    mkdirSync(Q);
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });

  it.skipIf(IS_WINDOWS)("a symbolic link at the path to a valid file (example 5)", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(join(dir, "target.json"), DOC_TEXT);
    symlinkSync(join(dir, "target.json"), Q);
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });

  it.skipIf(IS_WINDOWS)("a dangling symbolic link at the path", async () => {
    const { dir, Q, src } = setup();
    symlinkSync(join(dir, "nowhere.json"), Q);
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });

  it("a file of maxBytes + 1 bytes of valid JSON (example 6)", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, jsonOfBytes(MAX + 1));
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });

  it("a file of exactly maxBytes is read", async () => {
    const { dir, Q, src } = setup();
    const text = jsonOfBytes(MAX);
    writeFileSync(Q, text);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(JSON.parse(text));
  });

  it("a file of exactly maxBytes including a leading BOM is read", async () => {
    const { dir, Q, src } = setup();
    const text = jsonOfBytes(MAX - BOM.length);
    writeFileSync(Q, Buffer.concat([BOM, Buffer.from(text)]));
    expect(okOf(await readChecked(dir, src))).toStrictEqual(JSON.parse(text));
  });

  it("maxBytes 1: a one-byte file is read, a two-byte file is unreadable", async () => {
    const one = setup(1);
    writeFileSync(one.Q, "7");
    expect(okOf(await readChecked(one.dir, one.src))).toBe(7);
    const two = setup(1);
    writeFileSync(two.Q, "42");
    await expectBaselineError(two.dir, two.src, { kind: "unreadable" });
  });

  it.skipIf(IS_WINDOWS || RUNS_AS_ROOT)("a file without read permission", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, DOC_TEXT);
    chmodSync(Q, 0o000);
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });

  it.skipIf(IS_WINDOWS)(
    "a named pipe that nobody writes to, without waiting for a writer; the pipe is still there (example 8)",
    async () => {
      const { dir, Q, src } = setup();
      const r = await withUnwrittenPipe(Q, () => readChecked(dir, src));
      expectError(r, { kind: "unreadable" });
      expect(lstatSync(Q).isFIFO()).toBe(true);
    },
    PIPE_TEST_MS,
  );

  it.skipIf(IS_WINDOWS)(
    "a named pipe that holds valid JSON, and nothing is read from it",
    async () => {
      const { dir, Q, src } = setup();
      await withUnwrittenPipe(Q, async () => {
        // Open for reading and writing, so the pipe keeps the text until someone reads it.
        const fd = openSync(Q, constants.O_RDWR | constants.O_NONBLOCK);
        try {
          writeSync(fd, DOC_TEXT);
          await expectBaselineError(dir, src, { kind: "unreadable" });
          const left = Buffer.alloc(DOC_TEXT.length + 1);
          const bytes = readSync(fd, left);
          expect(left.toString("utf8", 0, bytes)).toBe(DOC_TEXT);
        } finally {
          closeSync(fd);
        }
      });
    },
    PIPE_TEST_MS,
  );

  it.skipIf(IS_WINDOWS)("a path below a regular file (ENOTDIR)", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "file"), DOC_TEXT);
    const src = createBaselineSource({ path: join(dir, "file", "baseline.json"), maxBytes: MAX });
    await expectBaselineError(dir, src, { kind: "unreadable" });
  });
});

describe("S34 invalid-json", () => {
  const cases: [string, Buffer][] = [
    ["an empty file", Buffer.alloc(0)],
    ["{ (example 4)", Buffer.from("{")],
    ["invalid UTF-8 bytes inside a JSON string", Buffer.from([0x22, 0xff, 0xfe, 0x22])],
    ["a lone UTF-8 continuation byte", Buffer.from([0x5b, 0x80, 0x5d])],
    ["a BOM alone", BOM],
    ["a BOM followed by invalid UTF-8", Buffer.concat([BOM, Buffer.from([0x22, 0xc3, 0x22])])],
    ["two BOMs (only one is dropped)", Buffer.concat([BOM, BOM, Buffer.from(DOC_TEXT)])],
    ["trailing garbage after a value", Buffer.from(`${DOC_TEXT} x`)],
  ];

  for (const [name, bytes] of cases) {
    it(name, async () => {
      const { dir, Q, src } = setup();
      writeFileSync(Q, bytes);
      await expectBaselineError(dir, src, { kind: "invalid-json" });
    });
  }

  it("invalid JSON holding a document marker: the error carries no marker", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, `{"note":"${MARKERS.document}"`);
    await expectBaselineError(dir, src, { kind: "invalid-json" });
  });
});

describe("S35 nothing is cached between calls", () => {
  it("changing the file between two calls of the same source gives the new value", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, DOC_TEXT);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(DOC);
    writeFileSync(Q, '{"version":2,"_synthetic":true}');
    expect(okOf(await readChecked(dir, src))).toStrictEqual({ version: 2, _synthetic: true });
  });

  it("a file removed between calls gives missing on the second call, then the value again", async () => {
    const { dir, Q, src } = setup();
    writeFileSync(Q, DOC_TEXT);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(DOC);
    unlinkSync(Q);
    await expectBaselineError(dir, src, { kind: "missing" });
    writeFileSync(Q, DOC_TEXT);
    expect(okOf(await readChecked(dir, src))).toStrictEqual(DOC);
  });

  it("each call returns a fresh value", async () => {
    const { Q, src } = setup();
    writeFileSync(Q, DOC_TEXT);
    const a = okOf(await src());
    const b = okOf(await src());
    expect(a).toStrictEqual(b);
    expect(a).not.toBe(b);
  });
});

describe("S36 the source changes nothing on disk (modes included)", () => {
  it.skipIf(IS_WINDOWS)(
    "an unusual file mode (0o604) and directory mode (0o711) are kept",
    async () => {
      const { dir, Q, src } = setup();
      writeFileSync(Q, DOC_TEXT);
      chmodSync(Q, 0o604);
      chmodSync(dir, 0o711);
      try {
        expect(okOf(await readChecked(dir, src))).toStrictEqual(DOC);
      } finally {
        chmodSync(dir, 0o700);
      }
    },
  );
});

describe("Invariant: any JSON value within maxBytes, with or without a BOM, is read back", () => {
  it("deep-equal to JSON.parse of the written text; the directory is unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.jsonValue({ maxDepth: 3 }),
        fc.boolean(),
        fc.boolean(),
        async (value, withBom, pretty) => {
          try {
            const text = pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
            const bytes = Buffer.concat([withBom ? BOM : Buffer.alloc(0), Buffer.from(text)]);
            const maxBytes = Math.max(bytes.length, 1);
            const { dir, Q } = setup(maxBytes);
            writeFileSync(Q, bytes);
            const src = createBaselineSource({ path: Q, maxBytes });
            expect(await readChecked(dir, src)).toStrictEqual({
              ok: true,
              value: JSON.parse(text) as unknown,
            });
          } finally {
            removeTempDirs();
          }
        },
      ),
    );
  }, 60_000);
});
