// T009 withholding tables: fetchWithholdingTables (src/store/SPEC.md § Withholding tables › Rules ›
// Fetch; § Acceptance criteria › Withholding tables (T009) › Fetch; synthetic examples 8–15).
// A scripted fake FetchLike answers every request; no test touches the network. Every failed fetch
// is checked to leave the target path as it was and no temporary file in dir.
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildZip,
  deferred,
  errOf,
  type FetchCall,
  flipped,
  installGuards,
  IS_WINDOWS,
  MARKERS,
  never,
  ok200,
  okOf,
  optionsWith,
  pulledStream,
  RUNS_AS_ROOT,
  redirect,
  scriptedFetch,
  sha256,
  sourceFor,
  statusReply,
  tableText,
  tempDir,
  YEAR,
  zipOf,
} from "../../tests/helpers/tables.js";
import {
  type FetchTablesOptions,
  fetchWithholdingTables,
  loadWithholdingTables,
  type PinnedTablesSource,
  type TablesError,
  withholdingTablesPath,
} from "./index.js";

installGuards();

const T = tableText();
const Z = zipOf();
const S = sourceFor(Z);
const FILE = "withholding-tables-2026.zip";

/** The listing of dir (sorted), or null when dir does not exist. */
function listing(dir: string): string[] | null {
  return existsSync(dir) ? readdirSync(dir).sort() : null;
}

/** The bytes at the target path, or null when there is no file. */
function target(dir: string): Buffer | null {
  const p = join(dir, FILE);
  return existsSync(p) ? readFileSync(p) : null;
}

/**
 * Runs a fetch that must fail and returns its error. Asserts the SPEC's after-failure state: the
 * target is absent if it was absent, or byte-identical to before; dir lists exactly what it listed
 * before (so no temporary file is left).
 */
async function failedFetch(
  dir: string,
  options: FetchTablesOptions,
  source: PinnedTablesSource = S,
): Promise<TablesError> {
  const before = { listing: listing(dir), target: target(dir) };
  const error = errOf(await fetchWithholdingTables(dir, source, options));
  expect(listing(dir), "dir listing after a failed fetch").toEqual(before.listing);
  expect(target(dir), "target after a failed fetch").toEqual(before.target);
  return error;
}

describe("Fetch: into an empty dir, a 200 with Z is fetched and stored byte for byte", () => {
  it("example 8: { status: fetched, path }; F called once; the file equals Z", async () => {
    const dir = tempDir();
    const { fetch, calls } = scriptedFetch(ok200(Z));
    const r = await fetchWithholdingTables(dir, S, optionsWith(fetch));
    expect(r).toEqual({
      ok: true,
      value: { status: "fetched", path: withholdingTablesPath(dir, YEAR) },
    });
    expect(calls).toHaveLength(1);
    expect(readFileSync(join(dir, FILE))).toEqual(Z);
    expect(readdirSync(dir), "only the target file, no temporary file").toEqual([FILE]);
  });

  it("example 9: a following load returns { ok: true, value: T }", async () => {
    const dir = tempDir();
    const { fetch } = scriptedFetch(ok200(Z));
    okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
    expect(await loadWithholdingTables(dir, S)).toEqual({ ok: true, value: T });
  });

  it("a body delivered in many small chunks is stored whole", async () => {
    const dir = tempDir();
    const { stream } = pulledStream((n) => {
      const start = (n - 1) * 7;
      return start >= Z.length ? null : Z.subarray(start, start + 7);
    });
    const { fetch } = scriptedFetch(() => Promise.resolve(new Response(stream, { status: 200 })));
    okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
    expect(readFileSync(join(dir, FILE))).toEqual(Z);
  });

  it("a content-length equal to zipBytes is accepted", async () => {
    const dir = tempDir();
    const { fetch } = scriptedFetch(ok200(Z, { "content-length": String(Z.length) }));
    expect(okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch))).status).toBe("fetched");
  });
});

describe.skipIf(IS_WINDOWS)("Fetch: modes of a new dir (0o700) and the stored file (0o600)", () => {
  it("a dir that does not exist is created with mode 0o700; the file has mode 0o600", async () => {
    const dir = join(tempDir(), "private", "tables");
    const { fetch } = scriptedFetch(ok200(Z));
    okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(dir, FILE)).mode & 0o777).toBe(0o600);
  });

  it("the mode of an existing dir is left as it is", async () => {
    const dir = tempDir();
    chmodSync(dir, 0o750);
    const { fetch } = scriptedFetch(ok200(Z));
    okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
    expect(statSync(dir).mode & 0o777).toBe(0o750);
    expect(statSync(join(dir, FILE)).mode & 0o777).toBe(0o600);
  });
});

describe("Fetch: an existing file", () => {
  it("example 10: a valid file present → already-present, and F is called zero times", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, FILE), Z);
    const { fetch, calls } = scriptedFetch(ok200(Z));
    expect(await fetchWithholdingTables(dir, S, optionsWith(fetch))).toEqual({
      ok: true,
      value: { status: "already-present", path: withholdingTablesPath(dir, YEAR) },
    });
    expect(calls).toHaveLength(0);
    expect(readFileSync(join(dir, FILE))).toEqual(Z);
  });

  it("examples 8 and 10: fetch, then fetch again → fetched, then already-present; F called once", async () => {
    const dir = tempDir();
    const { fetch, calls } = scriptedFetch(ok200(Z), ok200(Z));
    expect(okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch))).status).toBe("fetched");
    expect(okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch))).status).toBe(
      "already-present",
    );
    expect(calls).toHaveLength(1);
  });

  it("an invalid file (a flipped byte) → downloaded, replaced with Z, fetched", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, FILE), flipped(Z, 10));
    const { fetch, calls } = scriptedFetch(ok200(Z));
    expect(okOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)))).toEqual({
      status: "fetched",
      path: withholdingTablesPath(dir, YEAR),
    });
    expect(calls).toHaveLength(1);
    expect(readFileSync(join(dir, FILE))).toEqual(Z);
    expect(readdirSync(dir)).toEqual([FILE]);
  });

  it("an invalid file stays byte-identical when the download fails", async () => {
    const dir = tempDir();
    const bad = flipped(Z, 10);
    writeFileSync(join(dir, FILE), bad);
    const { fetch } = scriptedFetch(statusReply(404));
    expect((await failedFetch(dir, optionsWith(fetch))).kind).toBe("http-status");
    expect(readFileSync(join(dir, FILE))).toEqual(bad);
  });
});

describe("Fetch: the request", () => {
  it("is GET to source.url with redirect manual, an AbortSignal, and only a user-agent header", async () => {
    const { fetch, calls } = scriptedFetch(ok200(Z));
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    const [call] = calls;
    expect(call?.url).toBe(S.url);
    expect(call?.init.method).toBe("GET");
    expect(call?.init.redirect).toBe("manual");
    expect(call?.init.signal).toBeInstanceOf(AbortSignal);
    const headers = call?.init.headers ?? {};
    expect(Object.keys(headers).map((k) => k.toLowerCase())).toEqual(["user-agent"]);
    const agent = Object.values(headers)[0] ?? "";
    expect(agent.length).toBeGreaterThan(0);
  });

  it("the user-agent is a fixed generic string: the same for another source and names no host", async () => {
    const agents: string[] = [];
    for (const url of [S.url, "https://other-tables.example/y.zip"]) {
      const { fetch, calls } = scriptedFetch(ok200(Z));
      okOf(await fetchWithholdingTables(tempDir(), { ...S, url }, optionsWith(fetch)));
      const agent = Object.values(calls[0]?.init.headers ?? {})[0] ?? "";
      expect(agent).not.toMatch(/tables\.example|@/);
      agents.push(agent);
    }
    expect(agents[1]).toBe(agents[0]);
  });

  it("the init object has no other keys (no credentials, cookies, body)", async () => {
    const { fetch, calls } = scriptedFetch(ok200(Z));
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(Object.keys(calls[0]?.init ?? {}).sort()).toEqual([
      "headers",
      "method",
      "redirect",
      "signal",
    ]);
  });
});

describe("Fetch: redirects", () => {
  it("a 302 to an https: URL on the same host is followed; the second request goes there", async () => {
    const moved = "https://tables.example/2026/moved.zip";
    const { fetch, calls } = scriptedFetch(redirect(302, moved), ok200(Z));
    expect(okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch))).status).toBe(
      "fetched",
    );
    expect(calls.map((c) => c.url)).toEqual([S.url, moved]);
  });

  it("example 11: location /2026/moved.zip resolves against the current URL", async () => {
    const { fetch, calls } = scriptedFetch(redirect(302, "/2026/moved.zip"), ok200(Z));
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(calls[1]?.url).toBe("https://tables.example/2026/moved.zip");
  });

  it("a relative location without a slash resolves against the current URL's directory", async () => {
    const { fetch, calls } = scriptedFetch(
      redirect(302, "a/first.zip"),
      redirect(302, "second.zip"),
      ok200(Z),
    );
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(calls.map((c) => c.url)).toEqual([
      S.url,
      "https://tables.example/2026/a/first.zip",
      "https://tables.example/2026/a/second.zip",
    ]);
  });

  for (const status of [301, 302, 303, 307, 308]) {
    it(`a ${String(status)} on the same host is followed with the same request shape`, async () => {
      const { fetch, calls } = scriptedFetch(redirect(status, "/2026/moved.zip"), ok200(Z));
      okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
      expect(calls).toHaveLength(2);
      expect(calls[1]?.init.method).toBe("GET");
      expect(calls[1]?.init.redirect).toBe("manual");
      expect(Object.keys(calls[1]?.init.headers ?? {}).map((k) => k.toLowerCase())).toEqual([
        "user-agent",
      ]);
    });
  }

  it("the host is compared case-insensitively: an upper-case host is the same host", async () => {
    const { fetch, calls } = scriptedFetch(
      redirect(302, "https://TABLES.EXAMPLE/2026/moved.zip"),
      ok200(Z),
    );
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(calls).toHaveLength(2);
  });

  it("the explicit default port 443 is the same host and port", async () => {
    const { fetch, calls } = scriptedFetch(
      redirect(302, "https://tables.example:443/2026/moved.zip"),
      ok200(Z),
    );
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(calls).toHaveLength(2);
  });

  it("the body of a followed redirect is not read", async () => {
    const { stream, stats } = pulledStream(() => Buffer.from(MARKERS.body));
    const { fetch } = scriptedFetch(
      () =>
        Promise.resolve(
          new Response(stream, { status: 302, headers: { location: "/2026/moved.zip" } }),
        ),
      ok200(Z),
    );
    okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch)));
    expect(stats.pulls).toBe(0);
  });

  const refused: [string, () => Promise<Response>, TablesError["kind"], string][] = [
    [
      "example 12: another host → host",
      redirect(302, `https://other.example/${MARKERS.location}.zip`),
      "redirect-refused",
      "host",
    ],
    [
      "the same host name on another port → host",
      redirect(302, `https://tables.example:8443/${MARKERS.location}.zip`),
      "redirect-refused",
      "host",
    ],
    [
      "a sub-domain of the host → host",
      redirect(302, `https://cdn.tables.example/${MARKERS.location}.zip`),
      "redirect-refused",
      "host",
    ],
    [
      "an http: URL on the same host → scheme",
      redirect(302, `http://tables.example/${MARKERS.location}.zip`),
      "redirect-refused",
      "scheme",
    ],
    [
      "a protocol-relative location keeps https: and is checked for host",
      redirect(302, `//other.example/${MARKERS.location}.zip`),
      "redirect-refused",
      "host",
    ],
    [
      "a non-http scheme → scheme",
      redirect(302, `ftp://tables.example/${MARKERS.location}.zip`),
      "redirect-refused",
      "scheme",
    ],
    [
      "a 302 without location → no-location",
      redirect(302, undefined),
      "redirect-refused",
      "no-location",
    ],
    [
      "a 307 without location → no-location",
      redirect(307, undefined),
      "redirect-refused",
      "no-location",
    ],
  ];

  for (const [what, reply, kind, reason] of refused) {
    it(`${what}; one request, nothing written`, async () => {
      const dir = tempDir();
      const { fetch, calls } = scriptedFetch(reply, ok200(Z));
      expect(await failedFetch(dir, optionsWith(fetch))).toEqual({ kind, year: YEAR, reason });
      expect(calls).toHaveLength(1);
      expect(listing(dir)).toEqual([]);
    });
  }

  it("exactly maxRedirects (2) redirects are followed: three requests, fetched", async () => {
    const { fetch, calls } = scriptedFetch(
      redirect(302, "/r1.zip"),
      redirect(302, "/r2.zip"),
      ok200(Z),
    );
    expect(okOf(await fetchWithholdingTables(tempDir(), S, optionsWith(fetch))).status).toBe(
      "fetched",
    );
    expect(calls).toHaveLength(3);
  });

  it("one redirect more than maxRedirects (2) → too-many after three requests", async () => {
    const { fetch, calls } = scriptedFetch(
      redirect(302, "/r1.zip"),
      redirect(302, "/r2.zip"),
      redirect(302, "/r3.zip"),
      ok200(Z),
    );
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "redirect-refused",
      year: YEAR,
      reason: "too-many",
    });
    expect(calls).toHaveLength(3);
  });

  it("maxRedirects 0: any redirect → too-many after one request", async () => {
    const { fetch, calls } = scriptedFetch(redirect(302, "/2026/moved.zip"), ok200(Z));
    expect(await failedFetch(tempDir(), optionsWith(fetch, { maxRedirects: 0 }))).toEqual({
      kind: "redirect-refused",
      year: YEAR,
      reason: "too-many",
    });
    expect(calls).toHaveLength(1);
  });
});

describe("Fetch: final status", () => {
  for (const status of [404, 500, 503, 204, 206, 304]) {
    it(`a final ${String(status)} → { kind: http-status, year, status }, nothing written`, async () => {
      const dir = tempDir();
      const { fetch } = scriptedFetch(statusReply(status));
      expect(await failedFetch(dir, optionsWith(fetch))).toEqual({
        kind: "http-status",
        year: YEAR,
        status,
      });
      expect(listing(dir)).toEqual([]);
    });
  }

  it("a 404 after a followed redirect → http-status 404", async () => {
    const { fetch } = scriptedFetch(redirect(302, "/2026/moved.zip"), statusReply(404));
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "http-status",
      year: YEAR,
      status: 404,
    });
  });
});

describe("Fetch: network errors and timeouts", () => {
  it("a fake fetch that rejects → network", async () => {
    const { fetch } = scriptedFetch(() => Promise.reject(new TypeError(MARKERS.library)));
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "network",
      year: YEAR,
    });
  });

  it("a fake fetch that never resolves → timeout after timeoutMs (fake timers)", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    const dir = tempDir();
    const reached = deferred();
    const { fetch } = scriptedFetch(() => {
      reached.resolve();
      return never<Response>();
    });
    const timeoutMs = 60_000;
    let settled = false;
    const pending = fetchWithholdingTables(dir, S, optionsWith(fetch, { timeoutMs })).finally(
      () => {
        settled = true;
      },
    );
    await reached.promise;
    await vi.advanceTimersByTimeAsync(timeoutMs - 1);
    expect(settled, "settled before timeoutMs").toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(errOf(await pending)).toEqual({ kind: "timeout", year: YEAR });
    expect(listing(dir)).toEqual([]);
  });

  it("the signal passed to fetch is aborted when the timeout fires", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    const reached = deferred<FetchCall>();
    const { fetch } = scriptedFetch((call) => {
      reached.resolve(call);
      return never<Response>();
    });
    const pending = fetchWithholdingTables(tempDir(), S, optionsWith(fetch, { timeoutMs: 60_000 }));
    const call = await reached.promise;
    expect(call.init.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(call.init.signal.aborted).toBe(true);
    expect(errOf(await pending).kind).toBe("timeout");
  });

  it("a body stream that stalls after the headers → timeout", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    const dir = tempDir();
    const pulled = deferred();
    const { stream } = pulledStream((n) => {
      if (n === 1) return Z.subarray(0, 10);
      pulled.resolve();
      return never<Uint8Array>();
    });
    const { fetch } = scriptedFetch(() => Promise.resolve(new Response(stream, { status: 200 })));
    const timeoutMs = 60_000;
    const pending = fetchWithholdingTables(dir, S, optionsWith(fetch, { timeoutMs }));
    await pulled.promise;
    await vi.advanceTimersByTimeAsync(timeoutMs);
    expect(errOf(await pending)).toEqual({ kind: "timeout", year: YEAR });
    expect(listing(dir)).toEqual([]);
  });

  it("one timeout covers all redirects: a slow chain hits timeoutMs in total", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    const second = deferred();
    const { fetch } = scriptedFetch(redirect(302, "/2026/moved.zip"), () => {
      second.resolve();
      return never<Response>();
    });
    const pending = fetchWithholdingTables(tempDir(), S, optionsWith(fetch, { timeoutMs: 60_000 }));
    await second.promise;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(errOf(await pending)).toEqual({ kind: "timeout", year: YEAR });
  });
});

describe("Fetch: size cap", () => {
  it("example 13: content-length above zipBytes → size-mismatch zip, body not read", async () => {
    const dir = tempDir();
    const { stream, stats } = pulledStream(() => Z);
    const { fetch } = scriptedFetch(() =>
      Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "content-length": String(Z.length + 1) },
        }),
      ),
    );
    expect(await failedFetch(dir, optionsWith(fetch))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length + 1,
    });
    expect(stats.pulls, "body chunks pulled").toBe(0);
  });

  it("a body that streams past zipBytes is cancelled: no chunk is pulled after the crossing one", async () => {
    const dir = tempDir();
    const chunk = 16;
    // The chunk that takes the count above zipBytes is pull number `crossing`.
    const crossing = Math.floor(Z.length / chunk) + 1;
    const { stream, stats } = pulledStream((n) =>
      n > crossing + 50 ? null : Buffer.alloc(chunk, 0x5a),
    );
    const { fetch } = scriptedFetch(() => Promise.resolve(new Response(stream, { status: 200 })));
    expect(await failedFetch(dir, optionsWith(fetch))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: crossing * chunk,
    });
    expect(stats.pulls, "chunks pulled").toBe(crossing);
    expect(stats.cancelled, "the stream is cancelled").toBe(true);
  });

  it("one byte too many (Z plus one byte, no content-length) → size-mismatch with actual Z.length + 1", async () => {
    const { fetch } = scriptedFetch(ok200(Buffer.concat([Z, Buffer.from([0])])));
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length + 1,
    });
  });

  it("a short body → size-mismatch zip with the received length", async () => {
    const { fetch } = scriptedFetch(ok200(Z.subarray(0, Z.length - 1)));
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: Z.length - 1,
    });
  });

  it("an empty body → size-mismatch zip with actual 0", async () => {
    const { fetch } = scriptedFetch(ok200(new Uint8Array(0)));
    expect(await failedFetch(tempDir(), optionsWith(fetch))).toEqual({
      kind: "size-mismatch",
      year: YEAR,
      part: "zip",
      expected: Z.length,
      actual: 0,
    });
  });
});

describe("Fetch: a download that fails verification is not written", () => {
  it("example 15: Z flipped at byte 10 → checksum-mismatch zip; dir stays empty", async () => {
    const dir = tempDir();
    const bad = flipped(Z, 10);
    const { fetch } = scriptedFetch(ok200(bad));
    expect(await failedFetch(dir, optionsWith(fetch))).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "zip",
      expected: S.zipSha256,
      actual: sha256(bad),
    });
    expect(listing(dir)).toEqual([]);
  });

  it("a bad entry (zip pinned to itself, other entry name) → bad-zip entry-name; nothing written", async () => {
    const dir = tempDir();
    const zip = buildZip([{ name: "other.txt", data: Buffer.from(T, "utf8") }]);
    const { fetch } = scriptedFetch(ok200(zip));
    expect(await failedFetch(dir, optionsWith(fetch), sourceFor(zip))).toEqual({
      kind: "bad-zip",
      year: YEAR,
      reason: "entry-name",
    });
    expect(listing(dir)).toEqual([]);
  });

  it("a wrong entry digest → checksum-mismatch entry; a missing dir is not left with a file", async () => {
    const dir = join(tempDir(), "new");
    const other = sha256("different synthetic text\r\n");
    const { fetch } = scriptedFetch(ok200(Z));
    const error = errOf(
      await fetchWithholdingTables(dir, { ...S, entrySha256: other }, optionsWith(fetch)),
    );
    expect(error).toEqual({
      kind: "checksum-mismatch",
      year: YEAR,
      part: "entry",
      expected: other,
      actual: sha256(T),
    });
    expect(existsSync(join(dir, FILE))).toBe(false);
    expect(listing(dir) ?? []).toEqual([]);
  });
});

describe.skipIf(IS_WINDOWS || RUNS_AS_ROOT)(
  "Fetch: write errors give write-failed (POSIX, not root)",
  () => {
    it("dir is read-only → write-failed with the target path; no temporary file left", async () => {
      const dir = tempDir();
      chmodSync(dir, 0o500);
      const { fetch } = scriptedFetch(ok200(Z));
      expect(await failedFetch(dir, optionsWith(fetch))).toEqual({
        kind: "write-failed",
        year: YEAR,
        path: withholdingTablesPath(dir, YEAR),
      });
      expect(listing(dir)).toEqual([]);
    });

    it("a file stands where dir should be → write-failed; the file is unchanged", async () => {
      const parent = tempDir();
      const dir = join(parent, "not-a-dir");
      writeFileSync(dir, "synthetic placeholder file");
      const { fetch } = scriptedFetch(ok200(Z));
      const error = errOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
      expect(error).toEqual({
        kind: "write-failed",
        year: YEAR,
        path: withholdingTablesPath(dir, YEAR),
      });
      expect(readFileSync(dir, "utf8")).toBe("synthetic placeholder file");
      expect(readdirSync(parent)).toEqual(["not-a-dir"]);
    });

    it("a read-only dir with an invalid file: write-failed, the invalid file is byte-identical", async () => {
      const dir = tempDir();
      const bad = flipped(Z, 10);
      writeFileSync(join(dir, FILE), bad);
      chmodSync(dir, 0o500);
      const { fetch } = scriptedFetch(ok200(Z));
      expect((await failedFetch(dir, optionsWith(fetch))).kind).toBe("write-failed");
      expect(readFileSync(join(dir, FILE))).toEqual(bad);
    });

    it("a parent that cannot be written: dir is not created → write-failed", async () => {
      const parent = tempDir();
      mkdirSync(join(parent, "locked"));
      chmodSync(join(parent, "locked"), 0o500);
      const dir = join(parent, "locked", "tables");
      const { fetch } = scriptedFetch(ok200(Z));
      const error = errOf(await fetchWithholdingTables(dir, S, optionsWith(fetch)));
      expect(error).toEqual({
        kind: "write-failed",
        year: YEAR,
        path: withholdingTablesPath(dir, YEAR),
      });
      expect(existsSync(dir)).toBe(false);
    });
  },
);
