// T032 planner-web Startup: the access link in a private file (src/planner-web/SPEC.md § Startup, Access
// link; criteria W41 and W42). The file's own rules are tested in src/store/access-link-file.test.ts.
import { chmodSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf, openFilesUnder, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { RUNS_AS_ROOT } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  expectRefused,
  get,
  installStartupGuards,
  isListening,
  linkInFile,
  logIn,
  MARKERS,
  newestLink,
  READY,
  type Setup,
  setUpStartup,
  start,
  startReady,
  useLinkFile,
  warnings,
} from "../../tests/helpers/startup.js";

installStartupGuards();

const NO_TERMINAL = { stdoutIsTerminal: false };
const OTHER_CONTENT = `{"_synthetic": true, "text": "${MARKERS.secret}"}\n`;

async function setUpWithLinkFile(): Promise<Setup> {
  const setup = await setUpStartup();
  useLinkFile(setup);
  return setup;
}

describe("W41 without a terminal, the link goes to access_link_file", () => {
  it("the file has mode 0600 and a link that works, and stdout stays empty", async () => {
    const setup = await setUpWithLinkFile();
    const run = await startReady(setup, NO_TERMINAL);
    expect(modeOf(setup.linkPath)).toBe(0o600);
    expect(linkInFile(setup)).toMatch(
      new RegExp(`^http://127\\.0\\.0\\.1:${String(setup.port)}/login\\?token=[A-Za-z0-9_-]{43}$`),
    );
    expect(run.err).toEqual([READY]);
    await logIn(linkInFile(setup));
    expect(run.out).toEqual([]);
  });

  it("after a login the file holds the next link, which works too, with the same mode", async () => {
    const setup = await setUpWithLinkFile();
    const run = await startReady(setup, NO_TERMINAL);
    const first = linkInFile(setup);
    await logIn(first);
    const second = linkInFile(setup);
    expect(second).not.toBe(first);
    expect(modeOf(setup.linkPath)).toBe(0o600);
    await logIn(second);
    expect(run.out).toEqual([]);
  });

  it("the file is gone after the stop, with no warning and the result 0", async () => {
    const setup = await setUpWithLinkFile();
    const run = await startReady(setup, NO_TERMINAL);
    await logIn(linkInFile(setup));
    expect(await run.stop()).toBe(0);
    expect(readdirSync(setup.linkDir)).toEqual([]);
    expect(warnings(run)).toEqual([]);
    expect(run.out).toEqual([]);
  });

  it("on a terminal the link goes to stdout, and access_link_file is not used", async () => {
    const setup = await setUpWithLinkFile();
    const run = await startReady(setup);
    await logIn(newestLink(run));
    expect(run.out).toHaveLength(2);
    expect(readdirSync(setup.linkDir)).toEqual([]);
    expect(await run.stop()).toBe(0);
  });
});

describe("W42 what the link file never replaces", () => {
  it("a second run on the same port gives 1 and leaves the first run's link, which still works", async () => {
    const setup = await setUpWithLinkFile();
    const first = await startReady(setup, NO_TERMINAL);
    const link = linkInFile(setup);
    await expectRefused(await start(setup, NO_TERMINAL), [
      "finance: cannot listen on the configured port (EADDRINUSE)",
    ]);
    expect(linkInFile(setup)).toBe(link);
    await logIn(link);
    expect(await first.stop()).toBe(0);
  });

  it("a file with other content gives 1 and not-replaceable; it is unchanged, and the port is free again", async () => {
    const setup = await setUpWithLinkFile();
    writeWithMode(setup.linkPath, OTHER_CONTENT, 0o644);
    await expectRefused(await start(setup, NO_TERMINAL), [
      "finance: access link file: not-replaceable",
    ]);
    expect(readFileSync(setup.linkPath, "utf8")).toBe(OTHER_CONTENT);
    expect(modeOf(setup.linkPath)).toBe(0o644);
    expect(isListening(setup.port)).toBe(false);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
  });

  it("if the file gets other content during a run, the next login gives 303 and a warning, and sessions go on", async () => {
    const setup = await setUpWithLinkFile();
    const run = await startReady(setup, NO_TERMINAL);
    const link = linkInFile(setup);
    writeWithMode(setup.linkPath, OTHER_CONTENT);
    const visitor = await logIn(link); // checks the 303
    expect(warnings(run)).toEqual(["finance: warning: access link file: not-replaceable"]);
    expect((await get(visitor, "/")).status).toBe(200);
    expect(await run.stop()).toBe(0);
    expect(readFileSync(setup.linkPath, "utf8")).toBe(OTHER_CONTENT);
    expect(warnings(run)).toHaveLength(1);
    expect(run.out).toEqual([]);
  });

  it.skipIf(RUNS_AS_ROOT)(
    "if the file cannot be removed at the stop, there is a warning and the result is still 0",
    async () => {
      const setup = await setUpWithLinkFile();
      const run = await startReady(setup, NO_TERMINAL);
      chmodSync(setup.linkDir, 0o500);
      expect(await run.stop()).toBe(0);
      expect(warnings(run)).toEqual(["finance: warning: access link file: io-failed"]);
      expect(existsSync(setup.linkPath)).toBe(true);
      expect(openFilesUnder(setup.storeDir)).toEqual([]);
    },
  );
});
