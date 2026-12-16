// T032 planner-web Startup: what `run.ts` passes to src/store, and when (src/planner-web/SPEC.md
// § Startup, Steps 6–10 and Stop, and § Constants; criteria W35, W40 and W43). Store's functions are
// wrapped with `vi.mock`, so their arguments can be seen. Each wrapper calls the real function, unless a
// test says otherwise.
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectRefused,
  installStartupGuards,
  installTables,
  isListening,
  MARKERS,
  pinsFor,
  setUpStartup,
  start,
  startReady,
  TABLES_URL,
  UNEXPECTED,
  useLinkFile,
} from "../../tests/helpers/startup.js";
import * as store from "../store/index.js";

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return {
    ...real,
    openStore: vi.fn(real.openStore),
    createBaselineSource: vi.fn(real.createBaselineSource),
    createAccessLinkFile: vi.fn(real.createAccessLinkFile),
    loadWithholdingTables: vi.fn(real.loadWithholdingTables),
    fetchWithholdingTables: vi.fn(real.fetchWithholdingTables),
  };
});

installStartupGuards();

const real = (): Promise<typeof store> => vi.importActual<typeof store>("../store/index.js");

/** Keeps the key array that `openStore` gets, and a copy of its bytes at the time of the call. */
async function watchKey(
  answer?: () => ReturnType<typeof store.openStore>,
): Promise<{ given: Uint8Array[]; copies: Uint8Array[] }> {
  const { openStore } = await real();
  const seen = { given: [] as Uint8Array[], copies: [] as Uint8Array[] };
  vi.mocked(store.openStore).mockImplementationOnce((options) => {
    seen.given.push(options.key);
    seen.copies.push(Uint8Array.from(options.key));
    return answer === undefined ? openStore(options) : answer();
  });
  return seen;
}

const ZEROS = new Uint8Array(32);

describe("step 7 and 8: the arguments for the store and the baseline", () => {
  it("openStore gets the resolved path and the SPEC's constants; the baseline source its path and limit", async () => {
    vi.mocked(store.openStore).mockClear();
    vi.mocked(store.createBaselineSource).mockClear();
    const setup = await setUpStartup();
    await startReady(setup);
    expect(vi.mocked(store.openStore).mock.calls).toHaveLength(1);
    expect(vi.mocked(store.openStore).mock.calls[0]?.[0]).toMatchObject({
      path: setup.storePath,
      busyTimeoutMs: 1_000,
      maxScenarioBytes: 262_144,
    });
    expect(vi.mocked(store.createBaselineSource).mock.calls).toEqual([
      [{ path: setup.baselinePath, maxBytes: 1_048_576 }],
    ]);
  });
});

describe("step 7: the key array is overwritten with zeros once openStore has settled", () => {
  it("after the store was opened", async () => {
    const setup = await setUpStartup();
    const { given, copies } = await watchKey();
    await startReady(setup);
    expect(copies).toEqual([setup.storeKey]);
    expect(given).toEqual([ZEROS]);
  });

  it("after openStore gave an error", async () => {
    const setup = await setUpStartup();
    const { given, copies } = await watchKey(() =>
      Promise.resolve({ ok: false, error: { kind: "wrong-key" } }),
    );
    await expectRefused(await start(setup), ["finance: store: wrong-key"]);
    expect(copies).toEqual([setup.storeKey]);
    expect(given).toEqual([ZEROS]);
  });

  it("W40: after openStore rejected, which gives the fixed message and 1", async () => {
    const setup = await setUpStartup();
    const { given, copies } = await watchKey(() =>
      Promise.reject(new Error(`${MARKERS.exception} in a synthetic library`)),
    );
    await expectRefused(await start(setup), [UNEXPECTED]);
    expect(copies).toEqual([setup.storeKey]);
    expect(given).toEqual([ZEROS]);
  });
});

describe("step 6: the pinned source (W43)", () => {
  it("is built from the six facts, the URL without the text after the first white space; nothing is downloaded", async () => {
    vi.mocked(store.loadWithholdingTables).mockClear();
    vi.mocked(store.fetchWithholdingTables).mockClear();
    const setup = await setUpStartup();
    installTables(setup);
    await startReady(setup);
    const pins = pinsFor();
    expect(vi.mocked(store.loadWithholdingTables).mock.calls).toEqual([
      [
        setup.tablesDir,
        {
          year: 2030,
          url: TABLES_URL,
          zipSha256: pins.zip_sha256,
          zipBytes: Number(pins.zip_bytes),
          entryName: pins.entry_name,
          entrySha256: pins.entry_sha256,
          entryBytes: Number(pins.entry_bytes),
        },
      ],
    ]);
    expect(store.fetchWithholdingTables).not.toHaveBeenCalled();
  });
});

describe("the order of the link file, the server and the store", () => {
  it("the link is written once the server listens; at the stop the server closes first, then the file goes, then the store closes", async () => {
    const setup = await setUpStartup();
    useLinkFile(setup);
    const { createAccessLinkFile } = await real();
    const events: string[] = [];
    const note = (call: string): void => {
      const server = isListening(setup.port) ? "listening" : "closed";
      const open = openFilesUnder(setup.storeDir).length > 0 ? "open" : "closed";
      events.push(`${call}: server ${server}, store ${open}`);
    };
    vi.mocked(store.createAccessLinkFile).mockImplementationOnce((options) => {
      const file = createAccessLinkFile(options);
      return {
        write: (link) => {
          note("write");
          return file.write(link);
        },
        remove: () => {
          note("remove");
          return file.remove();
        },
      };
    });
    const run = await startReady(setup, { stdoutIsTerminal: false });
    expect(await run.stop()).toBe(0);
    expect(events).toEqual([
      "write: server listening, store open",
      "remove: server closed, store open",
    ]);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
  });
});
