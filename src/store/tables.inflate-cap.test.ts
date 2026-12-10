// T009 withholding tables: a deflate stream that inflates beyond entryBytes gives an error without
// allocating more than entryBytes of output (src/store/SPEC.md § Withholding tables › Rules ›
// Verification, step 5: "Inflate with output capped at entryBytes (maxOutputLength)"; § Acceptance
// criteria › Verification, criterion 6). Every node:zlib decompression call is recorded: it must pass
// maxOutputLength ≤ entryBytes, and no buffer it returns may be longer than entryBytes.
import { beforeEach, describe, expect, it, vi } from "vitest";

type ZlibCall = { name: string; args: unknown[]; returned: number | null };
const zlibCalls = vi.hoisted(() => [] as ZlibCall[]);

/** Names of node:zlib functions that decompress. */
const DECOMPRESS =
  /^(inflate|unzip|gunzip|brotliDecompress|zstdDecompress|createInflate|createUnzip|createGunzip|createBrotliDecompress|createZstdDecompress)/;

vi.mock("node:zlib", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            const call: ZlibCall = { name, args, returned: null };
            zlibCalls.push(call);
            const out = (value as (...a: unknown[]) => unknown)(...args);
            if (out instanceof Uint8Array) call.returned = out.length;
            return out;
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

// Loaded after the mock, so the module under test and the helpers see the wrapped node:zlib.
const store = await import("./index.js");
const h = await import("../../tests/helpers/tables.js");

h.installGuards();

beforeEach(() => {
  zlibCalls.length = 0;
});

/** The decompression calls recorded since the last reset. */
function decompressCalls(): ZlibCall[] {
  return zlibCalls.filter((c) => DECOMPRESS.test(c.name));
}

/** The maxOutputLength option of a call (the options object is the second argument), or null. */
function maxOutputLength(call: ZlibCall): number | null {
  const options = call.args[1];
  if (options === null || typeof options !== "object") return null;
  const v = (options as { maxOutputLength?: unknown }).maxOutputLength;
  return typeof v === "number" ? v : null;
}

describe("Verification: inflating is capped at entryBytes", () => {
  it("a 4 MiB deflate bomb declared as entryBytes: error, and no decompression beyond entryBytes", () => {
    const text = h.tableText();
    const entryBytes = Buffer.byteLength(text, "utf8");
    const big = Buffer.alloc(4 * 1024 * 1024, 0x41);
    const zip = h.buildZip([{ name: h.ENTRY_NAME, data: big, declaredSize: entryBytes }]);
    const source = h.sourceFor(zip, text);
    zlibCalls.length = 0;

    const r = store.verifyWithholdingZip(zip, source);

    const error = h.errOf(r);
    expect(["size-mismatch", "bad-zip"]).toContain(error.kind);
    const calls = decompressCalls();
    expect(calls.length, "the entry is inflated with node:zlib").toBeGreaterThan(0);
    for (const call of calls) {
      const cap = maxOutputLength(call);
      expect(cap, `${call.name} passes maxOutputLength`).not.toBeNull();
      expect(cap ?? Number.POSITIVE_INFINITY, `${call.name} maxOutputLength`).toBeLessThanOrEqual(
        entryBytes,
      );
      if (call.returned !== null)
        expect(call.returned, `${call.name} output length`).toBeLessThanOrEqual(entryBytes);
    }
  });

  it("a valid zip is also inflated with maxOutputLength ≤ entryBytes", () => {
    const zip = h.zipOf();
    const source = h.sourceFor(zip);
    zlibCalls.length = 0;
    expect(store.verifyWithholdingZip(zip, source).ok).toBe(true);
    const calls = decompressCalls();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls)
      expect(maxOutputLength(call) ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
        source.entryBytes,
      );
  });
});
