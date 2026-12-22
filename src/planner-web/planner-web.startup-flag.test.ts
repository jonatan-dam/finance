// T063 planner-web Startup: the check of the start and SIGUSR1 (src/planner-web/SPEC.md § Startup, "Check of the
// start"; ADR 0017; criteria W104 to W106; examples Y11 to Y13). Every test runs an entry file as a child process.
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Command,
  DEMO_MAIN,
  FLAG,
  installCommandCleanup,
  MAIN,
  PATIENCE_MS,
  runCommand,
  setUpCommand,
} from "../../tests/helpers/planner-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { listeningPorts, pause, waitUntil } from "../../tests/helpers/push-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  getPage,
  installStartupGuards,
  linkInFile,
  logIn,
  requireFile,
  type Setup,
} from "../../tests/helpers/startup.js";

installStartupGuards();
installCommandCleanup();

const NEEDS_FLAG = "finance: start Node.js with --disable-sigusr1";

/** The ways to start without the flag on Node's command line, each with what it adds to the environment. */
const STARTS: readonly { readonly how: string; readonly added: Record<string, string> }[] = [
  { how: "without the flag", added: {} },
  { how: "with the flag only in NODE_OPTIONS", added: { NODE_OPTIONS: FLAG } },
];

/** The command ends by itself with exit code 1, an empty stdout and only the line about the flag on stderr. */
async function expectNeedsFlag(command: Command): Promise<void> {
  // A page that does start would run until the time limit of the test.
  const started = await command.ready.then(
    () => true,
    () => false,
  );
  expect(started, "the page started without the flag").toBe(false);
  expect(await command.exit).toBe(1);
  expect(command.output).toEqual({ out: "", err: `${NEEDS_FLAG}\n` });
}

function expectNoLinkAndNoStore(setup: Setup): void {
  expect(existsSync(setup.linkPath), "the link file").toBe(false);
  expect(readdirSync(setup.storeDir), "the store's directory").toEqual([]);
}

/** Copies only this entry file, with no other file of the app, and gives the path of the copy. */
function copyAlone(entry: string): string {
  const copy = tempDir();
  mkdirSync(dirname(join(copy, entry)), { recursive: true });
  cpSync(requireFile(entry), join(copy, entry));
  cpSync(repoPath("package.json"), join(copy, "package.json"));
  return join(copy, entry);
}

describe("W104 main.ts without --disable-sigusr1 on the command line", {
  timeout: PATIENCE_MS,
}, () => {
  for (const { how, added } of STARTS) {
    it(`${how}: exit code 1, only the line about the flag, no link file and no store file (Y11, Y12)`, async () => {
      const setup = await setUpCommand();
      const env = { ...setup.env, ...added };
      await expectNeedsFlag(runCommand(requireFile(MAIN), env, { nodeOptions: [] }));
      expectNoLinkAndNoStore(setup);
    });

    it(`${how}: the same without FINANCE_CONFIG, so this check comes first`, async () => {
      await expectNeedsFlag(runCommand(requireFile(MAIN), added, { nodeOptions: [] }));
    });
  }

  it("the flag after the program is not an option of Node.js, so the start is refused too", async () => {
    const setup = await setUpCommand();
    const start = { nodeOptions: [], args: [FLAG] };
    await expectNeedsFlag(runCommand(requireFile(MAIN), setup.env, start));
    expectNoLinkAndNoStore(setup);
  });

  it("no other file of the app has been loaded: a copy of main.ts alone gives the same", async () => {
    const setup = await setUpCommand();
    await expectNeedsFlag(runCommand(copyAlone(MAIN), setup.env, { nodeOptions: [] }));
  });
});

describe("W105 demo-main.ts without --disable-sigusr1 on the command line", {
  timeout: PATIENCE_MS,
}, () => {
  for (const { how, added } of STARTS)
    it(`${how}: exit code 1, only the line about the flag, and the temporary root stays empty (Y13)`, async () => {
      const tempRoot = tempDir();
      const env = { TMPDIR: tempRoot, ...added };
      await expectNeedsFlag(runCommand(requireFile(DEMO_MAIN), env, { nodeOptions: [] }));
      expect(readdirSync(tempRoot)).toEqual([]);
    });

  it("no other file of the app has been loaded: a copy of demo-main.ts alone gives the same", async () => {
    const env = { TMPDIR: tempDir() };
    await expectNeedsFlag(runCommand(copyAlone(DEMO_MAIN), env, { nodeOptions: [] }));
  });
});

describe("W106 SIGUSR1 while the page of main.ts runs with --disable-sigusr1", {
  timeout: 3 * PATIENCE_MS,
}, () => {
  /** Port 0 lets the system choose a free one, so that tests at the same time do not disturb each other. */
  const FREE_INSPECTOR_PORT = "--inspect-port=0";
  const LISTENING = "Debugger listening";

  it("opens no inspector, the page still answers, and SIGTERM gives exit code 0; a program without the flag does open one", async () => {
    // First a small program without the flag: this check can see an inspector, and how long one takes.
    const program = join(tempDir(), "waits.mjs");
    writeFileSync(program, 'setInterval(() => {}, 1_000);\nconsole.log("running");\n');
    const other = runCommand(program, {}, { nodeOptions: [FREE_INSPECTOR_PORT] });
    await waitUntil("the program runs", () => other.output.out === "running\n");
    expect(listeningPorts(other.pid)).toEqual([]);
    const asked = performance.now();
    other.child.kill("SIGUSR1");
    await waitUntil("it has an inspector", () => other.output.err.includes(LISTENING));
    const taken = performance.now() - asked;
    expect(listeningPorts(other.pid)).toHaveLength(1);

    const setup = await setUpCommand();
    const nodeOptions = [FREE_INSPECTOR_PORT, FLAG];
    const page = runCommand(requireFile(MAIN), setup.env, { nodeOptions });
    await page.ready;
    const visitor = await logIn(linkInFile(setup));
    page.child.kill("SIGUSR1");
    await pause(Math.max(1_000, 5 * taken));
    expect(page.output.err).not.toContain(LISTENING);
    expect(listeningPorts(page.pid)).toEqual([setup.port]);
    await getPage(visitor, "/");

    page.child.kill("SIGTERM");
    expect(await page.exit).toBe(0);
    expect(page.output.err).not.toContain(LISTENING);
  });
});
