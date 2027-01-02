// T208 entry file of the tables command with a server of the test (src/tables-command/SPEC.md § Entry file, steps 2, 4 and
// 5; acceptance criteria TE5, TE6, TE7 and the first half of TE11). A copy of the program, whose synthetic facts name the
// test server on 127.0.0.1, makes a real TLS connection with the real `fetch`. Nothing here reaches another machine
// (tests/helpers/tables-entry.ts).
import { readFileSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { closedPort } from "../../tests/helpers/alert-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GONE_WITHIN_MS } from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { GENEROUS_MS } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { ID_MARKERS, namesIn, tree } from "../../tests/helpers/store-backup.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { flipped } from "../../tests/helpers/tables.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  alreadyPresent,
  downloaded,
  NO_ARGUMENTS,
  noTables,
  putFile,
  type World,
  zipPath,
} from "../../tests/helpers/tables-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ANSWER,
  type Answer,
  certificateFor,
  copyTables,
  type CopyStart,
  doneWith,
  entryWorld,
  failedWith,
  installTablesEntryCleanup,
  machine,
  type Machine,
  NETWORK,
  outcomeOf,
  refusedWith,
  runCopy,
  startCopy,
  startTablesServer,
  userAgentOfStore,
} from "../../tests/helpers/tables-entry.js";

installTablesEntryCleanup();

const PATH = "/2030/tables.zip";

/** The tables directory holds exactly the zip, as the file of the year. */
function expectStored(w: World): void {
  expect(namesIn(w.tablesDir)).toEqual(["withholding-tables-2030.zip"]);
  expect(readFileSync(zipPath(w.tablesDir)).equals(w.zip)).toBe(true);
}

describe("TE5 a download from the test server", { timeout: GENEROUS_MS }, () => {
  it("E15 and then E16: one connection and one request in all, and the directory holds only the zip, with the mode 0600", async () => {
    const { w, copy, server } = await machine();
    const first = startCopy(w, copy);
    expect(await first.outcome).toEqual(doneWith(downloaded(w.zip.length)));
    // The real `fetch` uses the lookup of the start file, so no copy can reach another machine.
    expect(first.lookups()).toEqual(["localhost"]);
    expectStored(w);
    expect(modeOf(zipPath(w.tablesDir))).toBe(0o600);
    const after = tree(w.base);

    const second = startCopy(w, copy);
    expect(await second.outcome).toEqual(doneWith(alreadyPresent(w.zip.length)));
    expect(second.lookups()).toEqual([]);
    expect(tree(w.base)).toEqual(after);
    expect(server.requests).toHaveLength(1);
    expect(server.connections()).toBe(1);
  });

  it("the request is a GET of the pinned path without a body, with the user-agent of src/store, and its headers name no machine, user, path or marker", async () => {
    const MARKER = "envmarker-h7s";
    const { w, copy, server } = await machine();
    const user = userInfo().username;
    const env = { SYNTHETIC_MARK: MARKER, USER: user, LOGNAME: user, HOSTNAME: hostname() };
    expect(await runCopy(w, copy, { env })).toEqual(doneWith(downloaded(w.zip.length)));

    const [request, ...more] = server.requests;
    if (request === undefined) throw new Error("the server got no request");
    expect(more).toEqual([]);
    expect([request.method, request.path, request.body]).toEqual(["GET", PATH, ""]);
    const { host, "user-agent": userAgent, ...others } = request.headers;
    expect(others).not.toHaveProperty("content-length");
    expect(others).not.toHaveProperty("transfer-encoding");
    // Compared as a whole, so nothing else can be in these two. Only the host holds a name: that of the test server.
    expect(host).toBe(`localhost:${String(server.port)}`);
    expect(userAgent).toBe(await userAgentOfStore());

    // The value of Accept and its relatives can hold a short user name by chance, so whole words are compared.
    const words = JSON.stringify(others)
      .toLowerCase()
      .split(/[^a-z0-9._-]+/);
    for (const name of [hostname(), user]) expect(words).not.toContain(name.toLowerCase());
    const text = JSON.stringify(others);
    for (const secret of [MARKER, ...Object.values(ID_MARKERS), w.base, w.configPath, copy.root])
      expect(text).not.toContain(secret);
  });
});

describe("TE6 the certificate of the test server", { timeout: GENEROUS_MS }, () => {
  /** Gives E17: the connection came, but no request. The directory stays empty. */
  async function expectRefusedCertificate(m: Machine, start: CopyStart = {}): Promise<void> {
    const { w, copy, server } = m;
    const before = tree(w.base);
    expect(await runCopy(w, copy, start)).toEqual(failedWith(noTables(NETWORK)));
    expect(server.connections()).toBeGreaterThan(0);
    expect(server.requests).toEqual([]);
    expect(namesIn(w.tablesDir)).toEqual([]);
    expect(tree(w.base)).toEqual(before);
  }

  it("E17 an authority that the copy does not know gives `network`, and the server gets no request; with that authority known, the same server gives E15", async () => {
    const m = await machine();
    await expectRefusedCertificate(m, { knowsAuthority: false });
    expect(await runCopy(m.w, m.copy)).toEqual(doneWith(downloaded(m.w.zip.length)));
  });

  it("the same for a certificate of the known authority for another name", async () => {
    await expectRefusedCertificate(await machine({ identity: certificateFor("other.example") }));
  });

  it("the same for a certificate of the known authority that has expired", async () => {
    await expectRefusedCertificate(
      await machine({ identity: certificateFor("localhost", "expired") }),
    );
  });
});

describe("TE7 the answers of the test server, with the real fetch", {
  timeout: GENEROUS_MS,
}, () => {
  it("a redirect to another path of the same server is followed and gives the line of E15", async () => {
    const { w, copy, server } = await machine();
    server.reply(({ path }) =>
      path === PATH ? ANSWER.redirect("/2030/moved.zip") : ANSWER.whole(w.zip),
    );
    expect(await runCopy(w, copy)).toEqual(doneWith(downloaded(w.zip.length)));
    expect(server.requests.map(({ path }) => path)).toEqual([PATH, "/2030/moved.zip"]);
    expectStored(w);
  });

  /**
   * Gives 2 and only this line, and leaves the directory as it was, with a file of the year that is not valid. The
   * process is gone within 5 s after the line.
   */
  async function expectError(
    { w, copy }: Pick<Machine, "w" | "copy">,
    rest: string,
  ): Promise<void> {
    putFile(w, Buffer.from("synthetic, not a zip"));
    const before = tree(w.base);
    const command = startCopy(w, copy);
    expect(await command.outcome).toEqual(failedWith(noTables(rest)));
    expect(command.lingered()).toBeLessThan(GONE_WITHIN_MS);
    expect(tree(w.base)).toEqual(before);
  }

  it.each<{
    readonly what: string;
    readonly answer: (zip: Buffer) => Answer;
    readonly line: (zipBytes: number) => string;
  }>([
    {
      what: "status 404",
      answer: () => ANSWER.status(404),
      line: () => "http-status, the server answered with status 404",
    },
    {
      what: "one changed byte",
      answer: (zip) => ANSWER.whole(flipped(zip, Math.floor(zip.length / 2))),
      line: () => "checksum-mismatch, the zip does not have the pinned checksum",
    },
    {
      what: "one byte more than the pinned size, without a content-length",
      answer: (zip) => ANSWER.withoutLength(Buffer.concat([zip, Buffer.from([0])])),
      line: (n) =>
        `size-mismatch, the zip does not have the pinned size: ${String(n)} bytes expected, ${String(n + 1)} found`,
    },
    {
      what: "a connection that the server closes in the middle of the body",
      answer: (zip) => ANSWER.cut(zip),
      line: () => NETWORK,
    },
  ])(
    "$what gives 2 and only its line, with the directory unchanged, and the process is gone within 5 s after it",
    async ({ answer, line }) => {
      const m = await machine();
      m.server.reply(() => answer(m.w.zip));
      await expectError(m, line(m.w.zip.length));
      expect(m.server.requests).toHaveLength(1);
    },
  );

  it("a port on which nothing listens gives 2 and only the line of `network`, with the directory unchanged", async () => {
    const w = entryWorld(await closedPort());
    await expectError({ w, copy: copyTables(w) }, NETWORK);
  });

  it("a redirect to a second server on another port gives 2 and only the line of `redirect-refused` with `host`, and that server gets no connection", async () => {
    const m = await machine();
    const second = await startTablesServer();
    second.reply(() => ANSWER.whole(m.w.zip));
    m.server.reply(() => ANSWER.redirect(`https://localhost:${String(second.port)}${PATH}`));
    await expectError(m, "redirect-refused, the server sent a redirect that is not followed: host");
    expect(m.server.requests).toHaveLength(1);
    expect(second.connections()).toBe(0);
  });
});

describe("TE11 nobody reads the output", { timeout: GENEROUS_MS }, () => {
  /** Starts the copy and closes the reading ends at once, so long before it can write a line. */
  async function runUnread({ w, copy }: Machine, start: CopyStart = {}) {
    const command = startCopy(w, copy, start);
    command.child.stdout?.destroy();
    command.child.stderr?.destroy();
    return command.outcome;
  }
  const endedWith = (exit: number) => outcomeOf({ out: [], err: [], exit });

  it("a download still gives 0, with the file stored", async () => {
    const m = await machine();
    expect(await runUnread(m)).toEqual(endedWith(0));
    expectStored(m.w);
  });

  it("status 404 gives 2, and nothing is stored", async () => {
    const m = await machine();
    m.server.reply(() => ANSWER.status(404));
    expect(await runUnread(m)).toEqual(endedWith(2));
    expect(m.server.requests).toHaveLength(1);
    expect(namesIn(m.w.tablesDir)).toEqual([]);
  });

  it("an argument gives 1; with a reader, the same start gives its line", async () => {
    const m = await machine();
    expect(await runUnread(m, { args: ["2030"] })).toEqual(endedWith(1));
    expect(await runCopy(m.w, m.copy, { args: ["2030"] })).toEqual(refusedWith(NO_ARGUMENTS));
    expect(m.server.connections()).toBe(0);
  });
});
