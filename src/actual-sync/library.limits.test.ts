// T054 Library process: what the process is given and what it may do (src/actual-sync/SPEC.md § The client ›
// Library process, "What the process gets"; acceptance criteria L11 and L12). Real processes with a stand-in
// that tries things; all values are invented.
import { readFileSync, realpathSync } from "node:fs";
import { createServer } from "node:net";
import { basename, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  installLibraryCleanup,
  LATER_CALLS,
  OPEN,
  openReal,
  openSession,
  probe,
  reportOf,
  runFolder,
  settle,
  startApp,
  success,
} from "../../tests/helpers/library.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CALLS_FILE, type Probe } from "../../tests/helpers/library-stand-in.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  LOCK,
  makePlace,
  PATIENCE_MS,
  put,
  tree,
  without,
} from "../../tests/helpers/work-folder.js";

installLibraryCleanup();

const DENIED = "ERR_ACCESS_DENIED";

describe("L11 what the process is given", () => {
  it(
    "no option value and nothing of the app's environment or Node.js options; it runs in the work folder",
    async () => {
      const place = makePlace();
      const app = await startApp(
        place,
        {},
        {
          env: {
            SYNTHETIC_VARIABLE: "MARK-variable",
            HOME: "/MARK-home",
            NODE_OPTIONS: "--title=MARK-node-options --stack-trace-limit=7",
            NODE_TLS_REJECT_UNAUTHORIZED: "0",
            NODE_EXTRA_CA_CERTS: "/MARK-certificates.pem",
          },
          nodeOptions: ["--title=MARK-argument", "--expose-gc"],
        },
      );
      expect(await app.call("open")).toStrictEqual(success(OPEN.value));
      const report = await reportOf(app.client);
      expect(report.cwd).toBe(runFolder(place));
      expect(report.execPath).toBe(realpathSync(process.execPath));
      expect(Object.keys(report.env).filter((name) => !name.startsWith("NODE_CHANNEL_"))).toEqual(
        [],
      );
      expect(JSON.stringify(report)).not.toMatch(/mark-/i);
      expect(report.execArgv.join(" ")).not.toMatch(/--title|--expose-gc|--stack-trace-limit/);

      // The same as the system sees it, so also what Node.js took out of `process.env` at the start.
      const seen = (what: string) =>
        readFileSync(`/proc/${String(report.pid)}/${what}`, "utf8")
          .split("\0")
          .filter((text) => text !== "");
      expect(seen("environ").filter((text) => !text.startsWith("NODE_CHANNEL_"))).toEqual([]);
      expect(seen("cmdline").join(" ")).not.toMatch(/mark-/i);

      // Nothing turns certificate checks off.
      const given = [...seen("environ"), ...seen("cmdline")].join(" ");
      expect(given).not.toMatch(/REJECT_UNAUTHORIZED|--insecure|--tls-/);
    },
    PATIENCE_MS,
  );

  it("only the open message holds the key or the password, and no file holds them", async () => {
    vi.useFakeTimers();
    const place = makePlace();
    const { client, process } = await openSession(place);
    for (const call of LATER_CALLS) {
      void call.make(client);
      await settle();
      process.answer(success(call.value));
      await settle();
    }
    const [first, ...later] = process.sent.map((message) => JSON.stringify(message));
    expect(first).toMatch(/MARK-key.*MARK-password/);
    expect(later).toHaveLength(LATER_CALLS.length);
    expect(later.join("\n")).not.toMatch(/mark-/i);
    expect(JSON.stringify(tree(place.root))).not.toMatch(/mark-/i);
  });
});

describe("L12 what the process may do", () => {
  it(
    "reads and writes in the work folder, also in a directory there",
    async () => {
      const place = makePlace();
      const client = await openReal(place);
      const folder = runFolder(place);
      put(folder, { "budget/data.txt": "invented" });
      const allowed: readonly Probe[] = [
        { try: "list", path: folder },
        { try: "read", path: join(folder, "budget/data.txt") },
        { try: "write", path: join(folder, "new.txt") },
        { try: "read", path: join(folder, "new.txt") },
        { try: "write", path: join(folder, "budget/data.txt") },
      ];
      for (const what of allowed)
        expect(await probe(client, what), JSON.stringify(what)).toBe("ok");
    },
    PATIENCE_MS,
  );

  it(
    "reads a file in readable, but cannot write there",
    async () => {
      const place = makePlace();
      put(join(place.root, "program"), { "library/data.txt": "invented" });
      const client = await openReal(place);
      const path = join(place.root, "program/library/data.txt");
      expect(await probe(client, { try: "read", path })).toBe("ok");
      expect(await probe(client, { try: "write", path })).toBe(DENIED);
      const beside = join(place.root, "program/new.txt");
      expect(await probe(client, { try: "write", path: beside })).toBe(DENIED);
      expect(readFileSync(path, "utf8")).toBe("invented");
    },
    PATIENCE_MS,
  );

  it(
    "cannot read or write anything elsewhere",
    async () => {
      const place = makePlace();
      put(place.root, { "outside.txt": "invented", "program-2/data.txt": "invented" });
      put(place.workDir, { "neighbour.txt": "invented" });
      const client = await openReal(place);
      const folder = runFolder(place);
      put(`${folder}-2`, { "data.txt": "invented" });
      // Everything but the stand-in's own list of calls, which grows with each attempt.
      const others = () => without(tree(place.root), `work/${basename(folder)}/${CALLS_FILE}`);
      const before = others();
      const read = [
        join(place.workDir, "neighbour.txt"),
        join(place.workDir, LOCK),
        `${folder}-2/data.txt`,
        join(place.root, "outside.txt"),
        join(place.root, "program-2/data.txt"),
        join(place.repoDir, "readme.txt"),
        "/proc/self/environ",
        "/etc/passwd",
      ];
      const write = [
        join(place.workDir, "neighbour.txt"),
        join(place.workDir, "new.txt"),
        `${folder}-2/data.txt`,
        `${folder}.txt`,
        join(place.root, "outside.txt"),
        join(place.root, "new.txt"),
        join(place.repoDir, "readme.txt"),
      ];
      for (const path of read)
        expect(await probe(client, { try: "read", path }), path).toBe(DENIED);
      for (const path of write)
        expect(await probe(client, { try: "write", path }), path).toBe(DENIED);
      for (const path of [place.workDir, place.root, "/"])
        expect(await probe(client, { try: "list", path }), path).toBe(DENIED);
      expect(others()).toEqual(before);
    },
    PATIENCE_MS,
  );

  it(
    "cannot start a process or a worker thread",
    async () => {
      const client = await openReal(makePlace());
      expect(await probe(client, { try: "start-process" })).toBe(DENIED);
      expect(await probe(client, { try: "start-worker" })).toBe(DENIED);
    },
    PATIENCE_MS,
  );

  it(
    "may use the network and native add-ons, which the library needs",
    async () => {
      const server = createServer((socket) => socket.end());
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      try {
        const address = server.address();
        if (address === null || typeof address === "string") throw new Error("no port");
        const client = await openReal(makePlace());
        expect(await probe(client, { try: "connect", port: address.port })).toBe("ok");
        // There is no such add-on: loading it was tried and not refused.
        expect(await probe(client, { try: "load-addon" })).toBe("ERR_DLOPEN_FAILED");
      } finally {
        server.close();
      }
    },
    PATIENCE_MS,
  );

  it(
    "has the options --permission and --use-system-ca, and no permission that the SPEC does not name",
    async () => {
      const { execArgv } = await reportOf(await openReal(makePlace()));
      expect(execArgv).toContain("--permission");
      expect(execArgv).toContain("--use-system-ca");
      const allowed = execArgv
        .filter((option) => option.startsWith("--allow-"))
        .map((option) => option.replace(/=.*$/s, ""));
      expect([...new Set(allowed)].sort()).toEqual([
        "--allow-addons",
        "--allow-fs-read",
        "--allow-fs-write",
        "--allow-net",
      ]);
      expect(execArgv.filter((option) => option.includes("*"))).toEqual([]);
    },
    PATIENCE_MS,
  );
});
