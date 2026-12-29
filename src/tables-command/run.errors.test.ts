// T159 tables command: the errors of `fetchWithholdingTables` in a whole command (src/tables-command/SPEC.md § Messages;
// criterion WT10), with invented answers. `expectError` checks the code 2, the one line, the number of requests, that the
// disk is unchanged and that no line holds a marker of the answer, an address, a checksum or a path. The texts of the
// kinds that no answer brings about are in output.test.ts.
import { readFileSync, rmdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  buildZip,
  deferred,
  ENTRY_NAME,
  flipped,
  MARKERS,
  never,
  ok200,
  redirect,
  statusReply,
  tableText,
} from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  command,
  configure,
  expectError,
  installCommandGuards,
  noTables,
  putFile,
  type Ran,
  type Reply,
  withTablesDir,
  world,
  type World,
  writePins,
} from "../../tests/helpers/tables-command.js";

installCommandGuards();

const wrongSize = (w: World, found: string): string =>
  `size-mismatch, the zip does not have the pinned size: ${String(w.zip.length)} bytes expected, ${found} found`;
const noRedirect = (reason: string): string =>
  `redirect-refused, the server sent a redirect that is not followed: ${reason}`;
const NETWORK = "network, the server cannot be reached, or the connection was lost";
const next = redirect(302, `/${MARKERS.location}.zip`);

type Case = {
  readonly name: string;
  readonly world?: () => World;
  readonly replies: (w: World) => readonly Reply[];
  readonly line: (w: World) => string;
  readonly requests?: number;
};
const CASES: readonly Case[] = [
  {
    name: "an answer that is one byte short",
    replies: (w) => [ok200(w.zip.subarray(0, -1))],
    line: (w) => wrongSize(w, String(w.zip.length - 1)),
  },
  {
    name: "an answer that is one byte too long",
    replies: (w) => [ok200(Buffer.concat([w.zip, Buffer.from([0])]))],
    line: (w) => wrongSize(w, String(w.zip.length + 1)),
  },
  {
    name: "a content-length that is no safe integer",
    replies: (w) => [ok200(w.zip, { "content-length": "9007199254740992" })],
    line: (w) => wrongSize(w, "more"),
  },
  {
    name: "one changed byte",
    replies: (w) => [ok200(flipped(w.zip, 40))],
    line: () => "checksum-mismatch, the zip does not have the pinned checksum",
  },
  {
    name: "a zip with two entries that has the pinned size and checksum",
    world: () => {
      const data = Buffer.from(tableText(), "utf8");
      const zip = buildZip([
        { name: ENTRY_NAME, data },
        { name: "second.txt", data: Buffer.from(MARKERS.body) },
      ]);
      return world({ zip });
    },
    replies: (w) => [ok200(w.zip)],
    line: () => "bad-zip, the zip cannot be used: entry-count",
  },
  {
    name: "status 404",
    replies: () => [statusReply(404)],
    line: () => "http-status, the server answered with status 404",
  },
  {
    name: "a redirect to another host",
    replies: (w) => [redirect(302, `https://other.example/${MARKERS.location}.zip`), ok200(w.zip)],
    line: () => noRedirect("host"),
  },
  {
    name: "a fourth redirect on the same host",
    replies: (w) => [next, next, next, next, ok200(w.zip)],
    line: () => noRedirect("too-many"),
    requests: 4,
  },
  {
    name: "an io.fetch that rejects",
    replies: () => [() => Promise.reject(new Error(MARKERS.library))],
    line: () => NETWORK,
  },
  {
    name: "an io.fetch that throws",
    replies: () => [
      () => {
        throw new Error(MARKERS.library);
      },
    ],
    line: () => NETWORK,
  },
];

/** What is in the tables directory before the command. */
const STATES: readonly (readonly [string, (w: World) => void])[] = [
  ["an empty directory", () => undefined],
  ["a stored file that is not valid", (w) => putFile(w, flipped(w.zip, 0))],
];

describe.each(STATES)("WT10 with %s", (_, prepare) => {
  it.each(CASES)("$name", async (c) => {
    const w = (c.world ?? world)();
    prepare(w);
    await expectError(w, noTables(c.line(w)), c.requests ?? 1, { replies: c.replies(w) });
  });

  it("an io.fetch that never answers: the timeout at 120000 ms, and not at 119999 ms", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const w = world();
    prepare(w);
    const asked = deferred();
    let ended: Ran | undefined;
    const running = command(w, {
      replies: [
        () => {
          asked.resolve();
          return never();
        },
      ],
    }).then((ran) => {
      ended = ran;
    });
    // The stored file is read before the time starts. A command that ends without a request fails here.
    await Promise.race([asked.promise, running]);
    await vi.advanceTimersByTimeAsync(119_999);
    // Several real turns of the event loop: a command that had ended would be seen.
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(ended).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await running;
    expect(ended).toMatchObject({
      code: 2,
      err: [noTables("timeout, the download took longer than 120 seconds")],
    });
  });

  it("a pinned address with http: gives invalid-source without a request", async () => {
    const w = world();
    prepare(w);
    writePins(w, { ...w.pins, url: "http://tables.example/2030/tables.zip" });
    await expectError(w, noTables("invalid-source, the pinned value url is not valid"), 0);
  });
});

describe("WT10 the directory", () => {
  it("a path with a backslash and .. gives invalid-dir without a request", async () => {
    const w = world();
    configure(w, withTablesDir("/srv/x\\..\\y"));
    await expectError(
      w,
      noTables("invalid-dir, store.tables_dir is not a valid directory path"),
      0,
    );
  });

  it("a file that stands where the directory should be gives write-failed and is unchanged", async () => {
    const w = world();
    rmdirSync(w.tablesDir);
    writeWithMode(w.tablesDir, "synthetic");
    await expectError(
      w,
      noTables("write-failed, the file could not be written to store.tables_dir"),
      1,
    );
    expect(readFileSync(w.tablesDir, "utf8")).toBe("synthetic");
  });
});
