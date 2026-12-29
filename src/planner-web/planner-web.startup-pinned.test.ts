// T159 planner-web Startup: the page takes the pinned values from `pinnedTables` of src/facts and has no reader of its own
// (src/planner-web/SPEC.md § Startup; src/tables-command/SPEC.md § The pinned values; criterion WT2). `pinnedTables` is
// wrapped with `vi.mock`: what it gives is what the page uses, whatever the facts file says. The behaviour itself is that
// of W43, whose approved tests stay as they are. No source file outside src/facts holds the ids: facts.pinned-tables.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installStartupGuards,
  installTables,
  pinsFor,
  READY,
  setUpStartup,
  startReady,
  TABLES_URL,
} from "../../tests/helpers/startup.js";
import * as facts from "../facts/index.js";

vi.mock("../facts/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof facts>();
  return { ...real, pinnedTables: vi.fn(real.pinnedTables) };
});
const spy = vi.mocked(facts.pinnedTables);

installStartupGuards();
beforeEach(() => {
  spy.mockClear();
});

const notLoaded = (reason: string): string =>
  `finance: warning: withholding tables not loaded (${reason})`;

describe("WT2 the planner page reads the pinned values with pinnedTables", () => {
  it("asks for the income year of the config, and an error gives (no-pinned-values), also when all six facts are there", async () => {
    const setup = await setUpStartup();
    installTables(setup);
    spy.mockReturnValueOnce({
      ok: false,
      error: { kind: "no-pinned-values", id: "tax.text_tables.2030.url" },
    });
    const run = await startReady(setup);
    expect(run.err).toEqual([notLoaded("no-pinned-values"), READY]);
    expect(spy.mock.calls.map(([, year]) => year)).toEqual([2030]);
  });

  it("loads the tables with the value that it gives", async () => {
    const setup = await setUpStartup();
    installTables(setup);
    const pins = pinsFor();
    spy.mockReturnValueOnce({
      ok: true,
      value: {
        year: 2030,
        url: TABLES_URL,
        // Not the checksum in the facts file, so the stored file does not match.
        zipSha256: "0".repeat(64),
        zipBytes: Number(pins.zip_bytes),
        entryName: pins.entry_name,
        entrySha256: pins.entry_sha256,
        entryBytes: Number(pins.entry_bytes),
      },
    });
    const run = await startReady(setup);
    expect(run.err).toEqual([notLoaded("checksum-mismatch"), READY]);
  });
});
