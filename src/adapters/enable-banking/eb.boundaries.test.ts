// T021 Enable Banking adapter: module boundary (SPEC.md § Adapter interface, § Invariants; acceptance
// criteria A27 and A28). The module imports only src/core/index.ts and src/config/index.ts, has no
// disk access and does not use the global fetch. Checked statically over the module's source, and at
// run time: every node:fs call is recorded and the global fetch is replaced by a spy while every
// operation runs through the fake HTTP client.
import { readdirSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  FORBIDDEN_BUILTINS,
  hasComputedImport,
  importSpecifiers,
  moduleSources,
  stripComments,
} from "../../../tests/helpers/boundaries.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BANK,
  BAL_ROUTE,
  harness,
  item,
  LINK,
  page,
  PROFILE,
  PROFILE_ID,
  RAW_REF,
  rawBal,
  rawTx,
  reply,
  TX_ROUTE,
  WINDOW,
  X21_BALANCES,
} from "../../../tests/helpers/enable-banking.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson, repoPath } from "../../../tests/helpers/json.js";
import { checkBank, consentValidUntil, parseBalances, parseTransactions } from "./index.js";

const fsCalls = vi.hoisted(() => [] as string[]);

// Every function of node:fs is wrapped to record its name, then calls the real one.
vi.mock("node:fs", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(real)) {
    wrapped[name] =
      typeof value === "function" && /^[a-z]/.test(name)
        ? (...args: unknown[]) => {
            fsCalls.push(name);
            return (value as (...a: unknown[]) => unknown)(...args);
          }
        : value;
  }
  return { ...wrapped, default: wrapped };
});

const MODULE = "adapters/enable-banking";
const FIXTURE_DIR = "fixtures/adapters/enable-banking";

/** Own files ("./x.js"), core's and config's public index, and Node built-ins via "node:". */
function isAllowed(spec: string): boolean {
  return (
    /^\.\/[^/]+$/.test(spec) ||
    /^\.\.\/\.\.\/core\/index(\.js|\.ts)?$/.test(spec) ||
    /^\.\.\/\.\.\/config\/index(\.js|\.ts)?$/.test(spec) ||
    spec.startsWith("node:")
  );
}

describe("A27 (static): imports only core and config, no disk access, no global fetch", () => {
  const sources = moduleSources(MODULE);

  it("the module has source files to check", () => {
    expect(sources.map((s) => s.file)).toContain(`src/${MODULE}/index.ts`);
  });

  for (const { file, text } of sources) {
    it(`${file}: every import is the module's own file, ../../core/index.js, ../../config/index.js or a node: built-in`, () => {
      for (const spec of importSpecifiers(text))
        expect(isAllowed(spec), `import "${spec}"`).toBe(true);
    });

    it(`${file}: no computed import or require`, () => {
      expect(hasComputedImport(text)).toBe(false);
    });

    it(`${file}: no file-system, process or network built-in`, () => {
      for (const spec of importSpecifiers(text)) {
        expect(FORBIDDEN_BUILTINS, `import "${spec}"`).not.toContain(spec);
        expect(
          ["node:fs", "node:fs/promises", "fs", "fs/promises"],
          `import "${spec}"`,
        ).not.toContain(spec);
      }
    });

    it(`${file}: no global fetch, XMLHttpRequest or WebSocket, and no process.env`, () => {
      // The parameter type of createHttpClient (T070) names the global fetch without using it.
      const code = stripComments(text).replace(/:\s*typeof globalThis\.fetch\b/g, "");
      expect(code).not.toMatch(/(?<![\w$.])fetch\s*\(/);
      expect(code).not.toMatch(/\b(globalThis|window|self|global)\s*\.\s*fetch\b/);
      expect(code).not.toMatch(/\b(XMLHttpRequest|WebSocket|EventSource)\b/);
      expect(code).not.toMatch(/process\.env/);
    });
  }
});

describe("A27 (run time): no node:fs call and no global fetch while the module runs", () => {
  const fetchSpy = vi.fn(() => Promise.reject(new Error("global fetch must not be used")));

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchSpy);
    fetchSpy.mockClear();
    fsCalls.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("every adapter operation goes only through the injected HttpClient", async () => {
    const h = harness();
    h.http
      .on("POST /auth", reply(200, { url: "https://bank.example/authorize" }))
      .on(
        "POST /sessions",
        reply(200, {
          session_id: "sess-syn-1",
          access: { valid_until: "2026-05-30T10:00:00Z" },
          accounts: [{ uid: "uid-synth-1", currency: "NOK" }],
        }),
      )
      .on(
        "GET /sessions/sess-syn-1",
        reply(200, { status: "AUTHORIZED", access: { valid_until: "2026-05-30T10:00:00Z" } }),
      )
      .on("DELETE /sessions/sess-syn-1", reply(200, {}))
      .on(TX_ROUTE, reply(200, page([item()], null)))
      .on(BAL_ROUTE, reply(200, X21_BALANCES));
    fsCalls.length = 0;

    expect(
      (
        await h.adapter.startAuthorization({
          aspsp: { name: "Example Bank", country: "NO" },
          validUntil: new Date("2026-05-30T10:00:00Z"),
          redirectUrl: "https://app.example/consent/callback",
          state: "s-1",
        })
      ).ok,
    ).toBe(true);
    expect(
      (await h.adapter.completeAuthorization({ code: "c-1", state: "s-1", expectedState: "s-1" }))
        .ok,
    ).toBe(true);
    expect((await h.adapter.sessionStatus("sess-syn-1")).ok).toBe(true);
    expect((await h.adapter.revokeSession("sess-syn-1")).ok).toBe(true);
    const [fetched] = await h.adapter.fetchAccounts([LINK], WINDOW);
    expect(fetched?.transactions.ok).toBe(true);

    expect(h.http.requests).toHaveLength(6);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fsCalls).toEqual([]);
  });

  it("the setup checks and the parsers touch no file and no network", () => {
    fsCalls.length = 0;
    expect(checkBank(BANK, { [PROFILE_ID]: PROFILE }).ok).toBe(true);
    expect(consentValidUntil(new Date("2026-03-01T10:00:00Z"), 90, 180).ok).toBe(true);
    expect(parseTransactions(rawTx([page([item()], null)]), RAW_REF, PROFILE).ok).toBe(true);
    expect(parseBalances(rawBal(X21_BALANCES), RAW_REF, PROFILE).ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fsCalls).toEqual([]);
  });
});

describe('A28 every fixture of the module carries "_synthetic": true', () => {
  const files = readdirSync(repoPath(FIXTURE_DIR), { recursive: true, encoding: "utf8" }).filter(
    (f) => f.endsWith(".json"),
  );

  it("the module has fixtures", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${FIXTURE_DIR}/${file}`, () => {
      const json = readJson(`${FIXTURE_DIR}/${file}`) as Record<string, unknown>;
      expect(json._synthetic).toBe(true);
    });
  }
});
