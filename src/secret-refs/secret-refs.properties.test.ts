// T032 secret-refs: the SPEC's invariants as property tests (src/secret-refs/SPEC.md § Invariants), and
// the part of SR7 that says no file is opened for an invalid reference. `node:fs` is replaced by itself
// with a record of every path that is opened or read, so the real file system is still used.
import type * as Fs from "node:fs";
import { chmodSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { snapshot } from "../../tests/helpers/scenarios.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { envFor, MARKERS, places, secretsWith, valueOf } from "../../tests/helpers/secret-refs.js";
import { formatSecretError, openSecrets } from "./index.js";

const opened = vi.hoisted((): string[] => []);

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof Fs>();
  const recorded = (
    name: "openSync" | "readFileSync" | "createReadStream" | "open" | "readFile",
  ) => {
    const original = actual[name] as (...args: unknown[]) => unknown;
    return (...args: unknown[]): unknown => {
      // A number is a file that is already open.
      if (typeof args[0] !== "number") opened.push(String(args[0]));
      return original(...args);
    };
  };
  const mocked = {
    ...actual,
    openSync: recorded("openSync"),
    readFileSync: recorded("readFileSync"),
    createReadStream: recorded("createReadStream"),
    open: recorded("open"),
    readFile: recorded("readFile"),
  };
  return { ...mocked, default: mocked };
});

/** The paths opened by `call`. */
function openedBy(call: () => void): string[] {
  opened.length = 0;
  call();
  return opened.splice(0);
}

const consoleSpies = (["log", "info", "warn", "error", "debug"] as const).map(
  (name) => [name, vi.fn()] as const,
);
beforeEach(() => {
  for (const [name, spy] of consoleSpies) vi.spyOn(console, name).mockImplementation(spy);
});
afterEach(() => {
  for (const [name, spy] of consoleSpies) expect(spy, `console.${name}`).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  removeTempDirs();
});

const RUNS = { seed: 32132, numRuns: 100 };
const REFERENCE = /^secret:[a-z0-9][a-z0-9-]*$/;

const nameArb = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,30}$/);
/** Any text, references of the right form, and references that are nearly right. */
const refArb = fc.oneof(
  fc.string({ unit: "binary" }),
  nameArb.map((name) => `secret:${name}`),
  fc.string().map((name) => `secret:${name}`),
  fc
    .array(fc.constantFrom("..", "/", ".", "a", "-", "A", "\0", "%2e", "\n"), { maxLength: 6 })
    .map((parts) => `secret:${parts.join("")}`),
);

describe("SR7, invariant: which files are opened", () => {
  it("no file for an invalid reference", () => {
    const { secrets, put } = secretsWith();
    for (const name of ["abc123token", "Upper", "a"]) put(name, MARKERS.value);
    for (const ref of ["abc123token", "secret:", "secret:Upper", "secret:../x", "secret:a/b", ""])
      expect(
        openedBy(() => {
          secrets.text(ref);
          secrets.path(ref);
          secrets.key(ref, 32);
        }),
        JSON.stringify(ref),
      ).toEqual([]);
    expect(openedBy(() => secrets.text("secret:a")).length, "the record works").toBeGreaterThan(0);
  });

  it("for any reference no call throws, and every file opened is a direct child of the directory", () => {
    const { secrets, dir } = secretsWith({ a: "synthetic" });
    fc.assert(
      fc.property(refArb, (ref) => {
        const paths = openedBy(() => {
          const results = [secrets.text(ref), secrets.path(ref), secrets.key(ref, 32)];
          if (!REFERENCE.test(ref))
            for (const result of results)
              expect(result).toStrictEqual({ ok: false, error: { kind: "invalid-ref" } });
        });
        for (const path of paths) {
          expect(dirname(path)).toBe(dir);
          expect(resolve(path)).toBe(join(dir, ref.slice("secret:".length)));
        }
      }),
      { ...RUNS, numRuns: 500 },
    );
  });
});

describe("invariant: no directory at or below repoDir is ever opened as a secrets directory", () => {
  it("at any depth, under any name, directly or through a symbolic link", () => {
    const segment = fc.oneof(nameArb, fc.constantFrom("secrets", ".private", "..keys", "a b", "æ"));
    fc.assert(
      fc.property(
        fc.array(segment, { maxLength: 4 }),
        fc.constantFrom(0o700, 0o755),
        fc.boolean(),
        (parts, mode, throughLink) => {
          const { base, repo } = places();
          const inside = join(repo, ...parts);
          mkdirSync(inside, { recursive: true });
          chmodSync(inside, mode);
          const link = join(base, "link");
          symlinkSync(inside, link);
          expect(openSecrets(envFor(throughLink ? link : inside), repo)).toStrictEqual({
            ok: false,
            error: { kind: "dir-in-repository" },
          });
        },
      ),
      RUNS,
    );
  });
});

describe("invariant: file modes", () => {
  it("a file gives its value exactly when no bit of 0027 is set (and its owner may read it)", () => {
    const { secrets, dir, put } = secretsWith();
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0o777 }), (bits) => {
        const mode = bits | 0o400;
        // The previous run's file may be read-only for its owner, so it cannot be written again.
        rmSync(join(dir, "a"), { force: true });
        put("a", "synthetic", mode);
        expect(secrets.text("secret:a"), mode.toString(8)).toStrictEqual(
          (mode & 0o027) === 0
            ? { ok: true, value: "synthetic" }
            : { ok: false, error: { kind: "permissions", name: "a" } },
        );
      }),
      RUNS,
    );
  });
});

describe("invariant: key round trip", () => {
  it("key(ref, n) of a file with the hex form of n bytes returns these bytes", () => {
    const { secrets, put } = secretsWith();
    fc.assert(
      fc.property(
        nameArb,
        fc.uint8Array({ minLength: 1, maxLength: 200 }),
        fc.boolean(),
        fc.constantFrom("", "\n", "\r\n"),
        (name, bytes, upper, end) => {
          const hex = Buffer.from(bytes).toString("hex");
          put(name, `${upper ? hex.toUpperCase() : hex}${end}`);
          const key = valueOf(secrets.key(`secret:${name}`, bytes.length));
          expect(Array.from(key)).toEqual(Array.from(bytes));
        },
      ),
      RUNS,
    );
  });
});

describe("invariant: no part of a secret in an error, and no write", () => {
  it("for a marker in any content, with any mode, the errors and messages of every call are free of it", () => {
    const { secrets, dir, put } = secretsWith();
    const around = fc.string({ unit: "binary", maxLength: 20 });
    fc.assert(
      fc.property(
        nameArb,
        around,
        around,
        fc.constantFrom(0o600, 0o640, 0o644),
        (name, left, right, mode) => {
          put(name, `${left}${MARKERS.value}${right}`, mode);
          const before = snapshot(dir);
          const ref = `secret:${name}`;
          for (const result of [secrets.text(ref), secrets.path(ref), secrets.key(ref, 32)])
            if (!result.ok) {
              expect(JSON.stringify(result.error)).not.toContain(MARKERS.value);
              expect(formatSecretError(result.error)).not.toContain(MARKERS.value);
            }
          expect(secrets.key(ref, 32).ok).toBe(false);
          expect(snapshot(dir)).toEqual(before);
        },
      ),
      RUNS,
    );
  });
});
