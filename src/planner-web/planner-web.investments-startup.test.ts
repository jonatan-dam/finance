// T214 planner-web: the investment entries of the open store on the pages, and those that the demo adds to its own store
// (src/planner-web/SPEC.md § Investments and § Demo with investments; criterion W126). Store's `openStore` is wrapped with
// `vi.mock`, so its calls can be seen; each wrapper calls the real function, unless a test says otherwise. That the demo
// refuses a third file without its mark is tested in planner-web.demo.test.ts. Every fund, day and amount is synthetic.
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder, tempDir, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type HtmlElement, textContent } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type Json, type JsonObject, readJson, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectedFund,
  expectedOverview,
  figures,
  fundPath,
  J1,
  marks,
  nb,
  OVERVIEW,
  tableOf,
  tables,
} from "../../tests/helpers/planner-web-investments.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectRefused,
  freePort,
  getPage,
  installStartupGuards,
  logIn,
  MARKERS,
  newestLink,
  setUpStartup,
  startDemo,
  startReady,
  UNEXPECTED,
  type Visitor,
} from "../../tests/helpers/startup.js";
import { investmentOverview, readInvestments } from "../investments/index.js";
import * as store from "../store/index.js";

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return { ...real, openStore: vi.fn(real.openStore) };
});

installStartupGuards();

const INVESTMENTS = "fixtures/planner-web/investments-example.json";
const FUND_IDS = ["fund-a", "fund-b", "fund-c"] as const;
const ZEROS = new Uint8Array(32);
/** The constants of step 7 of `runPlannerWeb`. */
const CONSTANTS = { busyTimeoutMs: 1_000, maxScenarioBytes: 262_144 };

const real = (): Promise<typeof store> => vi.importActual<typeof store>("../store/index.js");

/** What src/investments makes of these documents. */
function overviewOf(documents: readonly unknown[]) {
  const read = readInvestments(documents);
  if (!read.ok) throw new Error("test setup: the documents are not valid");
  return investmentOverview(read.value);
}

const documentsOfDemo = (): readonly unknown[] =>
  (readJson(INVESTMENTS) as JsonObject & { readonly documents: readonly Json[] }).documents;

// ---- runPlannerWeb ----

describe("W126 runPlannerWeb passes the entries of the open store on", () => {
  it("entries that were added before the start are on both pages, and the run adds none", async () => {
    const setup = await setUpStartup();
    const { openStore } = await real();
    const options = { path: setup.storePath, ...CONSTANTS };
    const open = async () => {
      const opened = await openStore({ ...options, key: Uint8Array.from(setup.storeKey) });
      if (!opened.ok) throw new Error(`test setup: ${opened.error.kind}`);
      return opened.value;
    };
    const before = await open();
    expect((await before.investmentEntries.add(J1)).ok).toBe(true);
    before.close();

    const run = await startReady(setup);
    const visitor = await logIn(newestLink(run));
    const expected = overviewOf(J1);
    const root = await getPage(visitor, OVERVIEW);
    expect(figures(root)).toEqual(expectedOverview(expected).figures);
    expect(figures(root)["total.value"]).toBe(nb("7 600,00 kr"));
    for (const f of expected.funds)
      expect(figures(await getPage(visitor, fundPath(f.fundId)))).toEqual(expectedFund(f).figures);
    expect(await run.stop()).toBe(0);

    const after = await open();
    const listed = await after.investmentEntries.list();
    after.close();
    expect(listed).toEqual({ ok: true, value: J1 });
  });

  it("with a new store no fund is entered, so the overview has no figure", async () => {
    const run = await startReady(await setUpStartup());
    const root = await getPage(await logIn(newestLink(run)), OVERVIEW);
    expect(textContent(root)).toContain("No funds are entered yet.");
    expect(figures(root)).toEqual({});
  });
});

// ---- The demo ----

type DemoFolders = {
  readonly dataDir: string;
  readonly repoDir: string;
  readonly tempRoot: string;
};

/** Copies of the demo's three source files in a directory of their own, with a free port in the config. */
async function setUpDemo(): Promise<DemoFolders> {
  const [repoDir, tempRoot, port] = [tempDir(), tempDir(), await freePort()];
  for (const file of [
    "config/example.json",
    "fixtures/planner-web/baseline-example.json",
    INVESTMENTS,
  ]) {
    const document = readJson(file) as JsonObject;
    if (file.startsWith("config/")) (document.planner_web as JsonObject).port = port;
    mkdirSync(join(repoDir, file, ".."), { recursive: true });
    writeWithMode(join(repoDir, file), JSON.stringify(document), 0o644);
  }
  return { dataDir: repoPath("data"), repoDir, tempRoot };
}

/** A demo that is ready, and a visitor with a session. */
async function visitDemo(): Promise<{ readonly io: DemoFolders; readonly visitor: Visitor }> {
  const io = await setUpDemo();
  const run = await startDemo(io);
  await run.ready;
  return { io, visitor: await logIn(newestLink(run)) };
}

const filesBelow = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());

const daysOn = (root: HtmlElement): string[] => textContent(root).match(/\d{4}-\d{2}-\d{2}/g) ?? [];

describe("W126 the demo's invented entries", () => {
  it("/investments shows three funds with the amounts of J1, and each fund has its page", async () => {
    const { visitor } = await visitDemo();
    const root = await getPage(visitor, OVERVIEW);
    const shown = figures(root);
    const expected = expectedOverview(overviewOf(J1));
    // The days are those of J1 in 2024 and 2025; every other text is the same.
    const inDemoYears = (texts: Readonly<Record<string, string>>) =>
      Object.fromEntries(
        Object.entries(texts).map(([path, text]) => [
          path,
          text.replaceAll("2030-", "2025-").replaceAll("2029-", "2024-"),
        ]),
      );
    expect(shown).toEqual(inDemoYears(expected.figures));
    expect(marks(root)).toEqual(inDemoYears(expected.marks));
    expect(shown).toMatchObject({
      "total.paidIn": nb("8 500,00 kr"),
      "total.received": nb("0,00 kr"),
      "total.value": nb("7 600,00 kr"),
      "total.gain": nb("+600,00 kr"),
      "funds.fund-a.day": "2025-02-28",
    });
    expect(tableOf(root, "Funds").rows.map(([name]) => name)).toEqual([
      "Example fund A",
      "Example fund B",
      "Example fund C",
    ]);
    for (const id of FUND_IDS)
      expect(tables(await getPage(visitor, fundPath(id))).length, id).toBeGreaterThan(0);
  });

  it("no entry has a day after 2025-12-31, in the file and on the pages", async () => {
    const inFile = JSON.stringify(documentsOfDemo()).match(/\d{4}-\d{2}-\d{2}/g) ?? [];
    const { visitor } = await visitDemo();
    const onPages = [];
    for (const target of [OVERVIEW, ...FUND_IDS.map(fundPath)])
      onPages.push(daysOn(await getPage(visitor, target)));
    for (const days of [inFile, ...onPages]) expect(days.length).toBeGreaterThan(0);
    for (const day of [...inFile, ...onPages.flat()]) expect(day <= "2025-12-31", day).toBe(true);
  });

  it("the third file is not copied: no file of the demo's own directory has its name or its text", async () => {
    const { io, visitor } = await visitDemo();
    await getPage(visitor, OVERVIEW);
    const files = filesBelow(io.tempRoot);
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const path of files) {
      expect(path).not.toContain("investments");
      const text = readFileSync(path, "latin1");
      for (const part of ["Example fund", "fund-a", "a-m1"])
        expect(text.includes(part), `${path}: ${part}`).toBe(false);
    }
  });
});

/** What the demo did with its store, in order. The first `openStore` is the demo's, the second that of `runPlannerWeb`. */
type Seen = {
  readonly calls: string[];
  readonly added: unknown[];
  readonly options: store.OpenStoreOptions[];
  /** The bytes of each key at the time of the call; `options` holds the arrays themselves. */
  readonly keys: Uint8Array[];
};

/** Watches every call of `openStore`. `add` may answer in place of the real one. */
async function watchStore(
  add?: () => ReturnType<store.InvestmentEntryRepository["add"]>,
): Promise<Seen> {
  const { openStore } = await real();
  const seen: Seen = { calls: [], added: [], options: [], keys: [] };
  const watched = async (options: store.OpenStoreOptions) => {
    seen.calls.push("open");
    seen.options.push(options);
    seen.keys.push(Uint8Array.from(options.key));
    const opened = await openStore(options);
    if (!opened.ok) return opened;
    const { investmentEntries: entries } = opened.value;
    return {
      ok: true as const,
      value: {
        ...opened.value,
        investmentEntries: {
          list: () => entries.list(),
          add: (documents: readonly unknown[]) => {
            seen.calls.push(
              `add, key ${options.key.every((byte) => byte === 0) ? "gone" : "kept"}`,
            );
            seen.added.push(documents);
            return add === undefined ? entries.add(documents) : add();
          },
        },
        close: () => {
          seen.calls.push("close");
          opened.value.close();
        },
      },
    };
  };
  vi.mocked(store.openStore).mockImplementationOnce(watched).mockImplementationOnce(watched);
  return seen;
}

/** Forgets the answers that a run without a second `openStore` left over. */
const forget = async (): Promise<void> => {
  const { openStore } = await real();
  vi.mocked(store.openStore).mockReset().mockImplementation(openStore);
};

describe("W126 how the demo adds its entries", () => {
  it("one call of add with every document, in a store opened as in step 7 and closed before the page starts", async () => {
    const seen = await watchStore();
    try {
      await visitDemo();
      expect(seen.calls).toEqual(["open", "add, key gone", "close", "open"]);
      expect(seen.added).toEqual([documentsOfDemo()]);
      const [own, page] = seen.options;
      expect(own).toMatchObject(CONSTANTS);
      expect(own?.path).toBe(page?.path);
      expect(seen.keys[0]).toEqual(seen.keys[1]);
      expect(seen.keys[0]).not.toEqual(ZEROS);
      expect(own?.key).toEqual(ZEROS);
    } finally {
      await forget();
    }
  });

  it.each<store.StoreOpenError>([
    { kind: "open-failed" },
    { kind: "schema-too-new", found: 99, supported: 1 },
    { kind: "wrong-key" },
    { kind: "corrupt", reason: "unknown-tables" },
  ])("openStore gives $kind: the message, the result 1 and an empty tempRoot", async (error) => {
    const io = await setUpDemo();
    const keys: Uint8Array[] = [];
    vi.mocked(store.openStore).mockImplementationOnce(({ key }) => {
      keys.push(key);
      return Promise.resolve({ ok: false, error });
    });
    await expectRefused(await startDemo(io), [`finance: store: ${error.kind}`]);
    expect(readdirSync(io.tempRoot)).toEqual([]);
    expect(keys).toEqual([ZEROS]);
  });

  it.each(["storage", "not-found", "already-exists", "revision-conflict"] as const)(
    "add gives %s: the message, the result 1, a closed store and an empty tempRoot",
    async (kind) => {
      const io = await setUpDemo();
      const seen = await watchStore(() => Promise.resolve({ ok: false, error: { kind } }));
      try {
        await expectRefused(await startDemo(io), [`finance: store: ${kind}`]);
        expect(seen.calls).toEqual(["open", "add, key gone", "close"]);
        expect(readdirSync(io.tempRoot)).toEqual([]);
        expect(openFilesUnder(io.tempRoot)).toEqual([]);
      } finally {
        await forget();
      }
    },
  );

  it("an exception of openStore gives the fixed message and the result 1, with the key overwritten and tempRoot empty", async () => {
    const io = await setUpDemo();
    const keys: Uint8Array[] = [];
    vi.mocked(store.openStore).mockImplementationOnce(({ key }) => {
      keys.push(key);
      return Promise.reject(new Error(`${MARKERS.exception} in a synthetic library`));
    });
    await expectRefused(await startDemo(io), [UNEXPECTED]);
    expect(keys).toEqual([ZEROS]);
    expect(readdirSync(io.tempRoot)).toEqual([]);
  });
});
