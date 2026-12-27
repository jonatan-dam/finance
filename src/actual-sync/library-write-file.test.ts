// T058 Writing files without fsync: `withoutFlush` and `removeFlush` with a recorded `writeFile` (src/actual-sync/
// SPEC.md § The client › Library calls, "Writing files without fsync"; ADR 0018; acceptance criterion B17, the
// invariant on `withoutFlush`, examples W18 and W19). The test under the limits of § Library process (W20) and the
// order in library-main.ts are in library-write-file.limits.test.ts.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { typeErrors } from "../../tests/helpers/type-check.js";

/** `FilePromises["writeFile"]` of the SPEC. */
type WriteFile = (file: unknown, data: unknown, ...rest: unknown[]) => Promise<unknown>;

// The file is not part of the module's public API, and does not exist before the implementation.
// `import.meta.glob` is declared in tests/helpers/library.ts.
const FILES = import.meta.glob(["./library-write-file.ts"]);
const writeFileModule = ((await FILES["./library-write-file.ts"]?.()) ?? {}) as Record<
  string,
  unknown
>;

/** The app's function of that name, or a test failure when it does not exist yet. */
function app(name: string): (...args: unknown[]) => unknown {
  const found = writeFileModule[name];
  if (typeof found !== "function") throw new Error(`src/actual-sync has no ${name} yet`);
  return found as (...args: unknown[]) => unknown;
}

const withoutFlush = (writeFile: WriteFile): WriteFile =>
  app("withoutFlush")(writeFile) as WriteFile;
const removeFlush = (fs: { readonly promises: { writeFile: WriteFile } }): void => {
  app("removeFlush")(fs);
};

/** A `writeFile` that records every call and gives back `promise`. */
type Recorded = {
  readonly calls: unknown[][];
  readonly writeFile: WriteFile;
  readonly promise: Promise<unknown>;
};

function recorded(promise: Promise<unknown> = Promise.resolve(undefined)): Recorded {
  const calls: unknown[][] = [];
  return {
    calls,
    promise,
    writeFile: (...args: unknown[]) => {
      calls.push(args);
      return promise;
    },
  };
}

/** The arguments of the only call to the recorded `writeFile`. */
function onlyCall({ calls }: Recorded): unknown[] {
  expect(calls).toHaveLength(1);
  return calls[0] ?? [];
}

/** Invented data, as in the examples of the SPEC. */
const DATA = Buffer.from('{"_synthetic": true}');

describe("B17 withoutFlush passes on file, data and every other argument unchanged, in the same number", () => {
  it("file and data reach writeFile as the same values, and with two arguments it gets two", async () => {
    const rec = recorded();
    const file = new URL("file:///W/metadata.json");
    await withoutFlush(rec.writeFile)(file, DATA);
    const args = onlyCall(rec);
    expect(args).toHaveLength(2);
    expect(args[0]).toBe(file);
    expect(args[1]).toBe(DATA);
  });

  it("arguments after the options are passed on as the same values, also when flush is left out", async () => {
    const extra = { _synthetic: true };
    for (const options of [{ flush: true }, { encoding: "utf8" }, "utf8"]) {
      const rec = recorded();
      await withoutFlush(rec.writeFile)("W/a.json", DATA, options, extra, 7);
      const args = onlyCall(rec);
      expect(args).toHaveLength(5);
      expect(args[3]).toBe(extra);
      expect(args[4]).toBe(7);
    }
  });

  it("an options argument of undefined or null is passed on as it is and still counts", async () => {
    for (const options of [undefined, null]) {
      const rec = recorded();
      await withoutFlush(rec.writeFile)("W/a.json", DATA, options);
      expect(onlyCall(rec)).toStrictEqual(["W/a.json", DATA, options]);
    }
  });

  it("making the wrapper calls nothing; each call of it calls writeFile exactly once", async () => {
    const rec = recorded();
    const wrapped = withoutFlush(rec.writeFile);
    expect(rec.calls).toHaveLength(0);
    await wrapped("W/a.json", DATA, { flush: true });
    await wrapped("W/b.json", DATA);
    expect(rec.calls.map((args) => args[0])).toStrictEqual(["W/a.json", "W/b.json"]);
  });
});

describe("B17 withoutFlush leaves flush out when it is true, false or undefined, and keeps the other options", () => {
  for (const flush of [true, false, undefined]) {
    it(`flush: ${String(flush)} is left out, and encoding, mode and signal are kept`, async () => {
      const rec = recorded();
      const signal = new AbortController().signal;
      await withoutFlush(rec.writeFile)("W/a.json", DATA, {
        encoding: "utf8",
        mode: 0o600,
        flush,
        signal,
      });
      const [, , options] = onlyCall(rec);
      expect(options).toStrictEqual({ encoding: "utf8", mode: 0o600, signal });
      expect(Object.hasOwn(options as object, "flush")).toBe(false);
      expect((options as { signal: unknown }).signal).toBe(signal);
    });
  }

  it("an options object with only flush comes through as an empty object", async () => {
    const rec = recorded();
    await withoutFlush(rec.writeFile)("W/a.json", DATA, { flush: true });
    expect(onlyCall(rec)).toStrictEqual(["W/a.json", DATA, {}]);
  });
});

describe("B17 withoutFlush passes an options text and an object without flush on as they are", () => {
  it("an options text is passed on as it is", async () => {
    for (const text of ["utf8", "base64", ""]) {
      const rec = recorded();
      await withoutFlush(rec.writeFile)("W/a.txt", DATA, text);
      expect(onlyCall(rec)).toStrictEqual(["W/a.txt", DATA, text]);
    }
  });

  it("an options object without flush reaches writeFile as the same object", async () => {
    const rec = recorded();
    const options = { encoding: "utf8", mode: 0o600 };
    await withoutFlush(rec.writeFile)("W/a.json", DATA, options);
    expect(onlyCall(rec)[2]).toBe(options);
    expect(options).toStrictEqual({ encoding: "utf8", mode: 0o600 });
  });

  it("an object whose flush is only inherited is not an own property, so it is passed on as it is", async () => {
    const rec = recorded();
    const options = Object.create({ flush: true }) as object;
    await withoutFlush(rec.writeFile)("W/a.json", DATA, options);
    expect(onlyCall(rec)[2]).toBe(options);
  });
});

describe("B17 withoutFlush never changes the caller's object", () => {
  it("the caller's object keeps flush and every other property, and writeFile gets another object", async () => {
    const rec = recorded();
    const options = { encoding: "utf8", flush: true };
    await withoutFlush(rec.writeFile)("W/a.json", DATA, options);
    expect(options).toStrictEqual({ encoding: "utf8", flush: true });
    expect(onlyCall(rec)[2]).not.toBe(options);
  });

  it("a frozen options object with flush works and stays as it was", async () => {
    const rec = recorded();
    const options = Object.freeze({ mode: 0o600, flush: true });
    await withoutFlush(rec.writeFile)("W/a.json", DATA, options);
    expect(onlyCall(rec)[2]).toStrictEqual({ mode: 0o600 });
    expect(options).toStrictEqual({ mode: 0o600, flush: true });
  });
});

describe("B17 withoutFlush gives back the same promise, also a rejected one", () => {
  it("the promise that writeFile returns is returned itself", async () => {
    const rec = recorded(Promise.resolve("written"));
    const result = withoutFlush(rec.writeFile)("W/a.json", DATA, { flush: true });
    expect(result).toBe(rec.promise);
    await expect(result).resolves.toBe("written");
  });

  it("a rejected promise is returned itself, and the caller gets the same error", async () => {
    const error = Object.assign(new Error("synthetic"), { code: "ERR_ACCESS_DENIED" });
    const rejected = Promise.reject(error);
    rejected.catch(() => undefined); // handled here; the test still sees the rejection
    for (const options of [{ flush: true }, "utf8", undefined]) {
      const rec = recorded(rejected);
      const result = withoutFlush(rec.writeFile)("W/a.json", DATA, options);
      expect(result).toBe(rejected);
      await expect(result).rejects.toBe(error);
    }
  });
});

describe("B17 removeFlush replaces only fs.promises.writeFile, on an object with other properties", () => {
  /** An invented `fs` with the callback and sync writers and other properties next to `promises`. */
  function fakeFs() {
    const rec = recorded();
    const promises = {
      writeFile: rec.writeFile,
      readFile: () => Promise.resolve(DATA),
      appendFile: () => Promise.resolve(undefined),
      constants: { _synthetic: true },
    };
    const fs = {
      promises,
      writeFile: () => undefined,
      writeFileSync: () => undefined,
      appendFile: () => undefined,
      fsyncSync: () => undefined,
      version: 1,
    };
    return { rec, promises, fs, before: { fs: { ...fs }, promises: { ...promises } } };
  }

  it("fs.promises.writeFile is another function afterwards; every other property of fs and fs.promises is the same", () => {
    const { rec, promises, fs, before } = fakeFs();
    removeFlush(fs);
    expect(fs.promises).toBe(promises);
    expect(typeof fs.promises.writeFile).toBe("function");
    expect(fs.promises.writeFile).not.toBe(rec.writeFile);
    expect(Object.keys(fs)).toStrictEqual(Object.keys(before.fs));
    for (const [key, value] of Object.entries(before.fs))
      expect(fs[key as keyof typeof fs], key).toBe(value);
    expect(Object.keys(promises)).toStrictEqual(Object.keys(before.promises));
    for (const [key, value] of Object.entries(before.promises))
      if (key !== "writeFile") expect(promises[key as keyof typeof promises], key).toBe(value);
    expect(rec.calls).toHaveLength(0);
  });

  it("the new fs.promises.writeFile is withoutFlush of the old one", async () => {
    const { rec, fs } = fakeFs();
    removeFlush(fs);
    const options = { encoding: "utf8", flush: true };
    const result = fs.promises.writeFile("W/metadata.json", DATA, options);
    expect(result).toBe(rec.promise);
    await result;
    expect(onlyCall(rec)).toStrictEqual(["W/metadata.json", DATA, { encoding: "utf8" }]);
    expect(options).toStrictEqual({ encoding: "utf8", flush: true });
  });
});

describe("B17 the types of library-write-file.ts", () => {
  it("removeFlush type-checks with the node:fs module as fs, without a cast, and withoutFlush gives a FilePromises writeFile", () => {
    const source = `
import * as fs from "node:fs";
import { type FilePromises, removeFlush, withoutFlush } from "./library-write-file.js";
removeFlush(fs);
const wrapped: FilePromises["writeFile"] = withoutFlush(async (file: unknown, data: unknown) => [file, data]);
const written: Promise<unknown> = wrapped("W/a.txt", "data", "utf8", 1);
// @ts-expect-error an object without promises is not an fs
removeFlush({});
// @ts-expect-error a text is not a writeFile
withoutFlush("writeFile");
export { written };
`;
    expect(typeErrors("src/actual-sync/library-write-file.virtual.ts", source)).toStrictEqual([]);
  }, 60_000);
});

describe("Invariant: for any arguments, withoutFlush calls writeFile once with the same file, data and number of arguments", () => {
  /** Property names other than flush; `__proto__` would change the prototype of the object it is spread into. */
  const key = fc.string({ maxLength: 8 }).filter((k) => k !== "flush" && k !== "__proto__");

  it("any arguments: one call with the same values in the same number, unless the third is an object with an own flush", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.anything(),
        fc.anything(),
        fc.array(fc.anything(), { maxLength: 4 }),
        async (file, data, rest) => {
          const hasOwnFlush =
            typeof rest[0] === "object" && rest[0] !== null && Object.hasOwn(rest[0], "flush");
          fc.pre(!hasOwnFlush);
          const rec = recorded();
          await withoutFlush(rec.writeFile)(file, data, ...rest);
          const args = onlyCall(rec);
          expect(args).toHaveLength(2 + rest.length);
          const given = [file, data, ...rest];
          for (const [i, arg] of args.entries()) expect(arg).toBe(given[i]);
        },
      ),
    );
  });

  it("an options object comes through equal to the input without flush, and the input is unchanged afterwards", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.anything(),
        fc.anything(),
        fc.dictionary(key, fc.anything(), { maxKeys: 5 }),
        fc.option(fc.oneof(fc.boolean(), fc.constant(undefined)), { nil: null }),
        fc.array(fc.anything(), { maxLength: 2 }),
        async (file, data, others, flush, after) => {
          // flush null stands for "no flush property".
          const options: Record<string, unknown> =
            flush === null ? { ...others } : { ...others, flush };
          const before = Object.entries(options);
          const rec = recorded();
          await withoutFlush(rec.writeFile)(file, data, options, ...after);
          const args = onlyCall(rec);
          expect(args).toHaveLength(3 + after.length);
          expect(args[0]).toBe(file);
          expect(args[1]).toBe(data);
          if (flush === null) expect(args[2]).toBe(options);
          else {
            expect(args[2]).toStrictEqual({ ...others });
            expect(Object.hasOwn(args[2] as object, "flush")).toBe(false);
          }
          for (const [i, arg] of after.entries()) expect(args[3 + i]).toBe(arg);
          expect(Object.entries(options)).toStrictEqual(before);
        },
      ),
    );
  });
});

describe("Synthetic examples W18 and W19", () => {
  it("W18 flush removed: writeFile gets the options without flush, the result is its promise, and the caller's object still has flush: true", () => {
    const rec = recorded();
    const options = { encoding: "utf8", mode: 0o644, flush: true };
    const result = withoutFlush(rec.writeFile)("W/metadata.json", DATA, options);
    expect(rec.calls).toStrictEqual([["W/metadata.json", DATA, { encoding: "utf8", mode: 0o644 }]]);
    expect(result).toBe(rec.promise);
    expect(options).toStrictEqual({ encoding: "utf8", mode: 0o644, flush: true });
  });

  it("W19 options text: writeFile gets the same three arguments, and the result is its promise", () => {
    const rec = recorded();
    const result = withoutFlush(rec.writeFile)("W/a.txt", DATA, "utf8");
    expect(rec.calls).toStrictEqual([["W/a.txt", DATA, "utf8"]]);
    expect(result).toBe(rec.promise);
  });
});
