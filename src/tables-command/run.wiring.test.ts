// T159 tables command: what the command gives `fetchWithholdingTables`, and what happens after an exception
// (src/tables-command/SPEC.md § Order of a command, § Failures; criterion WT11). `fetchWithholdingTables` is wrapped with
// `vi.mock`. The wrapper calls the real function, unless a test says otherwise. That no line holds a marker is checked by
// `command` after every run, in this file and in the tests of WT3 to WT10.
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { statusReply } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ADDRESS_MARKER,
  command,
  configLines,
  configure,
  downloaded,
  type Edit,
  expectNoSecretIn,
  expectRefused,
  installCommandGuards,
  invalidConfig,
  noTables,
  type Over,
  prepare,
  type Prepared,
  TEXT_MARKER,
  UNEXPECTED,
  withoutPrefix,
  withoutTablesDir,
  withTablesDir,
  world,
  type World,
  writePins,
} from "../../tests/helpers/tables-command.js";
import * as store from "../store/index.js";
import { runTablesCommand, type TablesCommandIo } from "./index.js";

vi.mock("../store/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof store>();
  return { ...real, fetchWithholdingTables: vi.fn(real.fetchWithholdingTables) };
});
const spy = vi.mocked(store.fetchWithholdingTables);
type Answer = typeof store.fetchWithholdingTables;

installCommandGuards();
beforeEach(() => {
  spy.mockClear();
});

describe("WT11 the call of fetchWithholdingTables", () => {
  it("is made once, with exactly the arguments of the SPEC", async () => {
    const w = world();
    // Not in its shortest form: the function gets the directory as it is in the config.
    const dir = `${w.base}//./tables/`;
    configure(w, withTablesDir(dir));
    const { io, out } = prepare(w);
    await expect(runTablesCommand(io)).resolves.toBe(0);
    expect(out).toEqual([downloaded(w.zip.length)]);
    expect(spy.mock.calls).toStrictEqual([
      [
        dir,
        {
          year: 2030,
          url: `https://tables.example/2030/${ADDRESS_MARKER}.zip`,
          zipSha256: w.pins.zip_sha256,
          zipBytes: w.zip.length,
          entryName: "tables.txt",
          entrySha256: w.pins.entry_sha256,
          entryBytes: Buffer.byteLength(w.text),
        },
        { fetch: io.fetch, timeoutMs: 120_000, maxRedirects: 3 },
      ],
    ]);
    expect(spy.mock.calls[0]?.[2].fetch).toBe(io.fetch);
  });

  it("is made once also when it gives an error: the command does not try again", async () => {
    const w = world();
    spy.mockResolvedValueOnce({ ok: false, error: { kind: "network", year: 2030 } });
    const { code, requests } = await command(w);
    expect([code, requests.length]).toEqual([2, 0]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  const REFUSALS: readonly (readonly [string, (w: World) => Over])[] = [
    ["an argument", () => ({ args: ["x"] })],
    ["no FINANCE_CONFIG", () => ({ env: {} })],
    ["a config that is not valid", (w) => edited(w, invalidConfig)],
    ["no directory", (w) => edited(w, withoutTablesDir)],
    ["a directory in the repository", (w) => edited(w, withTablesDir(join(w.repoDir, "tables")))],
    ["no facts", (w) => ({ factsPath: join(w.base, "no-facts.json") })],
    [
      "no pinned values",
      (w) => {
        writePins(w, {});
        return {};
      },
    ],
  ];
  function edited(w: World, edit: Edit): Over {
    configure(w, edit);
    return {};
  }
  it.each(REFUSALS)("is not made when the command is refused for %s", async (_, change) => {
    const w = world();
    expect((await command(w, change(w))).code).toBe(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("WT11 out and err that throw on every call do not change the code or the other lines", () => {
  it("a download", async () => {
    const w = world();
    const ran = await command(w, { deaf: true });
    expect([ran.code, ran.out, ran.err]).toEqual([0, [downloaded(w.zip.length)], []]);
  });

  it("a refusal of several lines", async () => {
    const w = world();
    configure(w, invalidConfig);
    const lines = configLines({ FINANCE_CONFIG: w.configPath });
    expect(lines.length).toBeGreaterThan(1);
    await expectRefused(w, lines, { deaf: true });
  });

  it("an error", async () => {
    const ran = await command(world(), { deaf: true, replies: [statusReply(404)] });
    expect([ran.code, ran.err]).toEqual([
      2,
      [noTables("http-status, the server answered with status 404")],
    ]);
  });
});

describe("WT11 an exception gives 1 and only unexpected error", () => {
  const thrown = (w: World): Error => new Error(`${TEXT_MARKER} ${w.tablesDir}`);

  /** The result is 1 with the one line, which holds nothing of the exception. */
  async function expectUnexpected(w: World, { out, err }: Prepared, io: TablesCommandIo) {
    await expect(runTablesCommand(io)).resolves.toBe(1);
    expect(out).toEqual([]);
    expect(withoutPrefix(err)).toEqual([UNEXPECTED]);
    expectNoSecretIn(err, w);
  }

  it.each(["args", "env"] as const)("reading io.%s throws", async (name) => {
    const w = world();
    const prepared = prepare(w);
    const io = Object.defineProperty({ ...prepared.io }, name, {
      get: () => {
        throw thrown(w);
      },
    });
    await expectUnexpected(w, prepared, io);
    expect(spy).not.toHaveBeenCalled();
  });

  const ANSWERS: readonly (readonly [string, (w: World) => Answer])[] = [
    [
      "throws",
      (w) => () => {
        throw thrown(w);
      },
    ],
    ["rejects", (w) => () => Promise.reject(thrown(w))],
  ];
  it.each(ANSWERS)("fetchWithholdingTables %s", async (_, answer) => {
    const w = world();
    spy.mockImplementationOnce(answer(w));
    const prepared = prepare(w);
    await expectUnexpected(w, prepared, prepared.io);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("also when err throws as well", async () => {
    const w = world();
    spy.mockImplementationOnce(() => Promise.reject(thrown(w)));
    const prepared = prepare(w, { deaf: true });
    await expectUnexpected(w, prepared, prepared.io);
  });
});
