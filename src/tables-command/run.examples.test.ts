// T159 tables command: the examples E1 to E12 of src/tables-command/SPEC.md § Synthetic examples (criterion WT12). The
// lines are written out as in that table; those on stderr are shown without `finance tables: `, which `command` checks. It
// also checks that the tables directory is unchanged after a refusal or an error, so `<D>` stays empty there.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { flipped, ok200, redirect, statusReply } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  installCommandGuards,
  withoutTablesDir,
  withTablesDir,
  withYear,
  world,
  type World,
  writePins,
} from "../../tests/helpers/tables-command.js";

installCommandGuards();

/** The setup of the SPEC. */
const setup = (): World => world({ url: "https://tables.example/2030/tables.zip" });

/** What a row says when stdout has nothing. */
const failed = (code: 1 | 2, line: string, requests: readonly string[] = []) => ({
  code,
  out: [],
  err: [line],
  requests,
});
const ASKED = ["https://tables.example/2030/tables.zip"];

describe("WT12 the examples of the SPEC", () => {
  it("E1 a download, and E2 once more", async () => {
    const w = setup();
    const n = String(w.zip.length);
    expect(await command(w)).toEqual({
      code: 0,
      out: [`withholding tables for 2030: downloaded, ${n} bytes`],
      err: [],
      requests: ASKED,
    });
    expect(await command(w)).toEqual({
      code: 0,
      out: [`withholding tables for 2030: already present and valid, ${n} bytes`],
      err: [],
      requests: [],
    });
  });

  it("E3 an argument", async () => {
    expect(await command(setup(), { args: ["2030"] })).toEqual(
      failed(1, "the command takes no arguments"),
    );
  });

  it("E4 no directory", async () => {
    const w = setup();
    configure(w, withoutTablesDir);
    expect(await command(w)).toEqual(failed(1, "the config has no store.tables_dir"));
  });

  it("E5 in the repository", async () => {
    const w = setup();
    configure(w, withTablesDir(join(w.repoDir, "tables")));
    expect(await command(w)).toEqual(failed(1, "store.tables_dir is inside this repository"));
  });

  it("E6 another year", async () => {
    const w = setup();
    configure(w, withYear(2031));
    expect(await command(w)).toEqual(
      failed(
        1,
        "no pinned values for 2031: the fact tax.text_tables.2031.url is missing, unknown or malformed",
      ),
    );
  });

  it("E7 an unknown fact", async () => {
    const w = setup();
    writePins(w, { ...w.pins, zip_sha256: null });
    expect(await command(w)).toEqual(
      failed(
        1,
        "no pinned values for 2030: the fact tax.text_tables.2030.zip_sha256 is missing, unknown or malformed",
      ),
    );
  });

  it("E8 not found", async () => {
    expect(await command(setup(), { replies: [statusReply(404)] })).toEqual(
      failed(
        2,
        "no withholding tables for 2030: http-status, the server answered with status 404",
        ASKED,
      ),
    );
  });

  it("E9 a changed file", async () => {
    const w = setup();
    expect(await command(w, { replies: [ok200(flipped(w.zip, 50))] })).toEqual(
      failed(
        2,
        "no withholding tables for 2030: checksum-mismatch, the zip does not have the pinned checksum",
        ASKED,
      ),
    );
    expect(readdirSync(w.tablesDir)).toEqual([]);
  });

  it("E10 a shorter file", async () => {
    const w = setup();
    const n = w.zip.length;
    expect(await command(w, { replies: [ok200(w.zip.subarray(0, n - 1))] })).toEqual(
      failed(
        2,
        `no withholding tables for 2030: size-mismatch, the zip does not have the pinned size: ${String(n)} bytes expected, ${String(n - 1)} found`,
        ASKED,
      ),
    );
    expect(readdirSync(w.tablesDir)).toEqual([]);
  });

  it("E11 another host", async () => {
    const w = setup();
    const replies = [redirect(302, "https://other.example/tables.zip"), ok200(w.zip)];
    expect(await command(w, { replies })).toEqual(
      failed(
        2,
        "no withholding tables for 2030: redirect-refused, the server sent a redirect that is not followed: host",
        ASKED,
      ),
    );
  });

  it("E12 no connection", async () => {
    const replies = [() => Promise.reject(new Error("synthetic"))];
    expect(await command(setup(), { replies })).toEqual(
      failed(
        2,
        "no withholding tables for 2030: network, the server cannot be reached, or the connection was lost",
        ASKED,
      ),
    );
  });
});
