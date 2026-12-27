// T009 withholding tables: property tests for the invariants of src/store/SPEC.md § Invariants ›
// Withholding tables. fast-check with a fixed seed (tests/helpers/tables.ts); temporary directories
// and a scripted fake fetch only.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildZip,
  flipped,
  installGuards,
  MARKERS,
  ok200,
  optionsWith,
  pulledStream,
  redirect,
  removeTempDirs,
  scriptedFetch,
  sha256,
  snapshot,
  sourceFor,
  statusReply,
  tableText,
  tempDir,
  zipOf,
} from "../../tests/helpers/tables.js";
import {
  fetchWithholdingTables,
  loadWithholdingTables,
  type PinnedTablesSource,
  verifyWithholdingZip,
} from "./index.js";

installGuards();

const T = tableText();
const Z = zipOf();
const S = sourceFor(Z);
const FILE = "withholding-tables-2026.zip";

/** A single-byte change of Z: position and a non-zero XOR mask. */
const byteChange = fc.record({
  index: fc.integer({ min: 0, max: Z.length - 1 }),
  mask: fc.integer({ min: 1, max: 255 }),
});

/** A synthetic entry: non-empty text (whole graphemes, so UTF-8 round-trips), a name, a method. */
const entryArb = fc.record({
  text: fc.string({ unit: "grapheme", minLength: 1, maxLength: 200 }),
  name: fc.stringMatching(/^[a-z0-9][a-z0-9._-]{0,19}$/),
  method: fc.constantFrom(0, 8),
});

describe("Invariant: verify returns text only when length and SHA-256 equal the pinned values", () => {
  it("changing any single byte of a valid zip never returns ok: true (checksum-mismatch zip)", () => {
    fc.assert(
      fc.property(byteChange, ({ index, mask }) => {
        const r = verifyWithholdingZip(flipped(Z, index, mask), S);
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.error).toMatchObject({ kind: "checksum-mismatch", part: "zip" });
      }),
    );
  });

  it("any other length never returns ok: true (size-mismatch zip)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 * Z.length }), (length) => {
        fc.pre(length !== Z.length);
        const bytes = Buffer.alloc(length);
        Z.copy(bytes, 0, 0, Math.min(length, Z.length));
        const r = verifyWithholdingZip(bytes, S);
        expect(r.ok).toBe(false);
        if (!r.ok)
          expect(r.error).toEqual({
            kind: "size-mismatch",
            year: 2026,
            part: "zip",
            expected: Z.length,
            actual: length,
          });
      }),
    );
  });

  it("random bytes of the pinned length never return ok: true", () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: Z.length, maxLength: Z.length }), (bytes) => {
        fc.pre(!Buffer.from(bytes).equals(Z));
        expect(verifyWithholdingZip(bytes, S).ok).toBe(false);
      }),
    );
  });
});

describe("Invariant: whenever verify returns ok, the text has length entryBytes and SHA-256 entrySha256", () => {
  it("any synthetic entry, stored or deflated, round-trips with the pinned entry size and digest", () => {
    fc.assert(
      fc.property(entryArb, ({ text, name, method }) => {
        const zip = buildZip([{ name, data: Buffer.from(text, "utf8"), method }]);
        const source = sourceFor(zip, text, { entryName: name });
        const r = verifyWithholdingZip(zip, source);
        expect(r).toEqual({ ok: true, value: text });
        if (r.ok) {
          const encoded = Buffer.from(r.value, "utf8");
          expect(encoded.length).toBe(source.entryBytes);
          expect(sha256(encoded)).toBe(source.entrySha256);
        }
      }),
    );
  });

  it("an entry pinned to other text never returns ok", () => {
    fc.assert(
      fc.property(entryArb, fc.string({ minLength: 1 }), ({ text, name, method }, other) => {
        fc.pre(other !== text);
        const zip = buildZip([{ name, data: Buffer.from(text, "utf8"), method }]);
        const pinned = sourceFor(zip, text, { entryName: name, entrySha256: sha256(other) });
        expect(verifyWithholdingZip(zip, pinned).ok).toBe(false);
      }),
    );
  });
});

describe("Invariant: verify is deterministic and does not mutate its arguments", () => {
  it("two calls give equal results; bytes and source are unchanged", () => {
    fc.assert(
      fc.property(fc.option(byteChange, { nil: undefined }), (change) => {
        const bytes = change === undefined ? Buffer.from(Z) : flipped(Z, change.index, change.mask);
        const copy = Buffer.from(bytes);
        const source: PinnedTablesSource = Object.freeze({ ...S });
        const first = verifyWithholdingZip(bytes, source);
        const second = verifyWithholdingZip(bytes, source);
        expect(second).toEqual(first);
        expect(bytes.equals(copy)).toBe(true);
        expect(source).toEqual(S);
      }),
    );
  });
});

describe("Invariant: load never writes, never calls the network, and is deterministic", () => {
  /** What is stored at the target path before a load. */
  const storedArb = fc.oneof(
    fc.constant({ kind: "valid" as const }),
    fc.constant({ kind: "absent" as const }),
    byteChange.map((c) => ({ kind: "flipped" as const, ...c })),
    fc.integer({ min: 0, max: Z.length - 1 }).map((length) => ({ kind: "short" as const, length })),
  );

  it("any stored state: the directory is unchanged, two loads agree, ok only for the valid zip", async () => {
    await fc.assert(
      fc.asyncProperty(storedArb, async (stored) => {
        const dir = tempDir();
        if (stored.kind === "valid") writeFileSync(join(dir, FILE), Z);
        if (stored.kind === "flipped")
          writeFileSync(join(dir, FILE), flipped(Z, stored.index, stored.mask));
        if (stored.kind === "short") writeFileSync(join(dir, FILE), Z.subarray(0, stored.length));
        const before = snapshot(dir);
        const first = await loadWithholdingTables(dir, S);
        const second = await loadWithholdingTables(dir, S);
        expect(snapshot(dir)).toEqual(before);
        expect(second).toEqual(first);
        expect(first.ok).toBe(stored.kind === "valid");
        if (first.ok) expect(first.value).toBe(T);
        removeTempDirs();
      }),
      { numRuns: 40 },
    );
  });
});

/** One scripted reply for the fetch properties, with whether it leads to a valid download. */
type Reply = { name: string; make: () => () => Promise<Response>; valid: boolean };

const REPLIES: Reply[] = [
  { name: "200 Z", make: () => ok200(Z), valid: true },
  { name: "200 Z flipped", make: () => ok200(flipped(Z, 10)), valid: false },
  { name: "200 short", make: () => ok200(Z.subarray(0, Z.length - 1)), valid: false },
  { name: "200 long", make: () => ok200(Buffer.concat([Z, Z])), valid: false },
  {
    name: "200 content-length too big",
    make: () => ok200(Z, { "content-length": String(Z.length + 1) }),
    valid: false,
  },
  { name: "404", make: () => statusReply(404), valid: false },
  { name: "500", make: () => statusReply(500), valid: false },
  {
    name: "rejects",
    make: () => () => Promise.reject(new Error(MARKERS.library)),
    valid: false,
  },
  {
    name: "302 other host",
    make: () => redirect(302, "https://other.example/tables.zip"),
    valid: false,
  },
  { name: "302 http", make: () => redirect(302, "http://tables.example/tables.zip"), valid: false },
  { name: "302 no location", make: () => redirect(302, undefined), valid: false },
];

describe("Invariant: fetch never leaves an unverified file at the target, nor a temporary file", () => {
  const priorArb = fc.constantFrom("absent", "valid", "flipped", "no-dir");

  it("any prior state and reply: the target is Z, or what was there before; dir holds only the target", async () => {
    await fc.assert(
      fc.asyncProperty(priorArb, fc.constantFrom(...REPLIES), async (prior, reply) => {
        const parent = tempDir();
        const dir = prior === "no-dir" ? join(parent, "tables") : parent;
        const path = join(dir, FILE);
        const before = prior === "valid" ? Z : prior === "flipped" ? flipped(Z, 10) : null;
        if (before !== null) writeFileSync(path, before);
        const { fetch, calls } = scriptedFetch(reply.make());

        const r = await fetchWithholdingTables(dir, S, optionsWith(fetch));

        const after = existsSync(path) ? readFileSync(path) : null;
        if (prior === "valid") {
          // Invariant: fetch with a valid file present makes no request.
          expect(r).toMatchObject({ ok: true, value: { status: "already-present" } });
          expect(calls).toHaveLength(0);
          expect(after).toEqual(Z);
        } else if (reply.valid) {
          expect(r).toMatchObject({ ok: true, value: { status: "fetched", path } });
          expect(after).toEqual(Z);
        } else {
          expect(r.ok).toBe(false);
          expect(after).toEqual(before);
        }
        const names = existsSync(dir) ? readdirSync(dir) : [];
        expect(names).toEqual(after === null ? [] : [FILE]);
        removeTempDirs();
      }),
      { numRuns: 60 },
    );
  });
});

describe("Invariant: every request goes to source.url or https: on the same host and port; at most maxRedirects + 1", () => {
  /** A redirect location of one of the kinds the rules distinguish. */
  const locationArb = fc.oneof(
    fc.constant("/2026/moved.zip"),
    fc.constant("moved.zip"),
    fc.constant("https://tables.example/elsewhere.zip"),
    fc.constant("https://TABLES.example/upper.zip"),
    fc.constant("https://other.example/tables.zip"),
    fc.constant("https://tables.example:8443/port.zip"),
    fc.constant("http://tables.example/plain.zip"),
  );
  const stepArb = fc.oneof(
    fc.record({ status: fc.constantFrom(301, 302, 303, 307, 308), location: locationArb }),
    fc.constant({ status: 302, location: undefined }),
  );

  it("any redirect chain and maxRedirects 0–3", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(stepArb, { maxLength: 5 }),
        fc.integer({ min: 0, max: 3 }),
        async (steps, maxRedirects) => {
          const { fetch, calls } = scriptedFetch(
            ...steps.map((s) => redirect(s.status, s.location)),
            ok200(Z),
          );
          await fetchWithholdingTables(tempDir(), S, optionsWith(fetch, { maxRedirects }));
          expect(calls.length).toBeGreaterThan(0);
          expect(calls.length).toBeLessThanOrEqual(maxRedirects + 1);
          expect(calls[0]?.url).toBe(S.url);
          for (const call of calls) {
            const u = new URL(call.url);
            expect(u.protocol).toBe("https:");
            expect(u.hostname).toBe("tables.example");
            expect(u.port).toBe("");
          }
          removeTempDirs();
        },
      ),
      { numRuns: 80 },
    );
  });
});

describe("Invariant: no more than zipBytes plus one chunk is read from any response body", () => {
  it("an endless body in chunks of any size: bytes pulled ≤ zipBytes + chunk size", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 2 * Z.length }), async (chunk) => {
        const { stream, stats } = pulledStream((n) =>
          n > 10_000 ? null : Buffer.alloc(chunk, 0x5a),
        );
        const { fetch } = scriptedFetch(() =>
          Promise.resolve(new Response(stream, { status: 200 })),
        );
        const dir = tempDir();
        const r = await fetchWithholdingTables(dir, S, optionsWith(fetch));
        expect(r.ok).toBe(false);
        expect(stats.bytes).toBeLessThanOrEqual(S.zipBytes + chunk);
        expect(readdirSync(dir)).toEqual([]);
        removeTempDirs();
      }),
      { numRuns: 60 },
    );
  });
});
