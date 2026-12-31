// T159 tables command: the download and the second command (src/tables-command/SPEC.md § Effect on the directory, § Output,
// § The tax card; criteria WT7 and WT8), on real files with a synthetic zip and an invented answer. The downloaded file is
// read as the planner page does: `loadWithholdingTables`, then `parseWithholdingTables`.
import { readdirSync, readFileSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { flipped, ok200, redirect } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alreadyPresent,
  command,
  configure,
  downloaded,
  type Edit,
  installCommandGuards,
  putFile,
  type Ran,
  withPercentCard,
  withTablesDir,
  world,
  type World,
  zipPath,
} from "../../tests/helpers/tables-command.js";
import { loadFacts, pinnedTables } from "../facts/index.js";
import { loadWithholdingTables } from "../store/index.js";
import { parseWithholdingTables } from "../tax/index.js";

installCommandGuards();

const FILE = "withholding-tables-2030.zip";

/** The one line `downloaded`, after one request; and `dir` holds the bytes of the zip. */
function expectDownloaded(w: World, ran: Ran, dir = w.tablesDir): void {
  expect([ran.code, ran.out, ran.err]).toEqual([0, [downloaded(w.zip.length)], []]);
  expect(ran.requests).toHaveLength(1);
  expect(readFileSync(join(dir, FILE)).equals(w.zip)).toBe(true);
}

/** Reads the stored file with the pinned values, and parses it. */
async function expectReadable(w: World, dir = w.tablesDir): Promise<void> {
  const facts = loadFacts(w.factsPath);
  if (!facts.ok) throw new Error("test setup: the facts are not valid");
  const pinned = pinnedTables(facts.value, 2030);
  if (!pinned.ok) throw new Error("test setup: no pinned values");
  const text = await loadWithholdingTables(dir, pinned.value);
  expect(text).toEqual({ ok: true, value: w.text });
  expect(parseWithholdingTables(text.ok ? text.value : "", 2030).ok).toBe(true);
}

const CARDS: readonly (readonly [string, readonly Edit[]])[] = [
  ["a table card", []],
  ["a percentage card", [withPercentCard]],
];

describe("WT7 a download", () => {
  it.each(CARDS)(
    "with %s: one new file in the empty directory, which can be parsed",
    async (_, card) => {
      const w = world();
      configure(w, ...card);
      expectDownloaded(w, await command(w));
      expect(readdirSync(w.tablesDir)).toEqual([FILE]);
      await expectReadable(w);
    },
  );

  it.each(CARDS)("with %s: a directory that does not exist is created", async (_, card) => {
    const w = world();
    rmdirSync(w.tablesDir);
    const dir = join(w.tablesDir, "more", "tables");
    configure(w, withTablesDir(dir), ...card);
    expectDownloaded(w, await command(w), dir);
    expect(readdirSync(dir)).toEqual([FILE]);
    await expectReadable(w, dir);
  });

  it("a file of another year stays as it is", async () => {
    const w = world();
    const other = flipped(w.zip, 0);
    putFile(w, other, 2029);
    expectDownloaded(w, await command(w));
    expect(readdirSync(w.tablesDir).sort()).toEqual(["withholding-tables-2029.zip", FILE]);
    expect(readFileSync(zipPath(w.tablesDir, 2029)).equals(other)).toBe(true);
  });

  it("three redirects on the same host are followed", async () => {
    const w = world();
    const next = redirect(302, "/next.zip");
    const ran = await command(w, { replies: [next, next, next, ok200(w.zip)] });
    expect([ran.code, ran.out]).toEqual([0, [downloaded(w.zip.length)]]);
    expect(ran.requests).toHaveLength(4);
  });
});

describe("WT8 a second command", () => {
  it("gives 0 and already present, without a request or a change", async () => {
    const w = world();
    await command(w);
    const names = readdirSync(w.tablesDir);
    const ran = await command(w);
    expect(ran).toEqual({ code: 0, out: [alreadyPresent(w.zip.length)], err: [], requests: [] });
    expect(readdirSync(w.tablesDir)).toEqual(names);
    expect(readFileSync(zipPath(w.tablesDir)).equals(w.zip)).toBe(true);
  });

  it.each([
    ["first", () => 0],
    ["middle", (n: number) => Math.floor(n / 2)],
    ["last", (n: number) => n - 1],
  ])("downloads again when the %s byte of the stored file was changed", async (_, at) => {
    const w = world();
    await command(w);
    putFile(w, flipped(w.zip, at(w.zip.length)));
    expectDownloaded(w, await command(w));
    expect(readdirSync(w.tablesDir)).toEqual([FILE]);
  });
});
