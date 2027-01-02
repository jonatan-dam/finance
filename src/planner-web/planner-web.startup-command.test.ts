// T032 planner-web Startup: the two commands as child processes (src/planner-web/SPEC.md § Startup;
// criterion W36, and the entry file of W45), both started with `--disable-sigusr1` (T063). The page runs with
// the repository's own `data` directory, so the synthetic config has an income year that is there. The demo
// runs from a copy of the repository's sources, because its port comes from the example config.
import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEMO_MAIN,
  FLAG,
  installCommandCleanup,
  MAIN,
  PATIENCE_MS,
  runCommand,
  setUpCommand,
} from "../../tests/helpers/planner-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEMO,
  freePort,
  installStartupGuards,
  linkInFile,
  logIn,
  requireFile,
} from "../../tests/helpers/startup.js";

installStartupGuards();
installCommandCleanup();

/** Node's options in every test here. */
const START = { nodeOptions: [FLAG] };

describe("W36 finance:web as a child process", { timeout: PATIENCE_MS }, () => {
  it.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "starts from another working directory, and %s stops it with exit code 0",
    async (signal) => {
      const setup = await setUpCommand();
      const command = runCommand(requireFile(MAIN), setup.env, START);
      await command.ready;
      await logIn(linkInFile(setup));
      command.child.kill(signal);
      expect(await command.exit).toBe(0);
      expect(command.output.out).toBe("");
      expect(existsSync(setup.linkPath)).toBe(false);
    },
  );

  it("without FINANCE_CONFIG it exits with code 1 and the message", async () => {
    const command = runCommand(requireFile(MAIN), {}, START);
    expect(await command.exit).toBe(1);
    expect(command.output.out).toBe("");
    expect(command.output.err).toContain("finance: FINANCE_CONFIG is not set\n");
  });

  it("a secrets directory inside the repository is refused, so the command passes the real repository path", async () => {
    const setup = await setUpCommand();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    const command = runCommand(requireFile(MAIN), env, START);
    expect(await command.exit).toBe(1);
    expect(command.output.err).toMatch(/^finance: secrets directory: /m);
    expect(command.output.out).toBe("");
  });
});

describe("W45 finance:demo as a child process", { timeout: PATIENCE_MS }, () => {
  it("shows a link that works, and SIGINT stops it with exit code 0 and an empty temporary directory", async () => {
    requireFile(DEMO_MAIN);
    const copy = tempDir();
    const tempRoot = tempDir();
    cpSync(repoPath("src"), join(copy, "src"), {
      recursive: true,
      filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
    });
    for (const name of ["data", "config/example.json", "package.json"])
      cpSync(repoPath(name), join(copy, name), { recursive: true });
    // The third source file, with the investment entries, since T214.
    for (const name of ["baseline-example.json", "investments-example.json"])
      cpSync(repoPath(`fixtures/planner-web/${name}`), join(copy, `fixtures/planner-web/${name}`));
    symlinkSync(repoPath("node_modules"), join(copy, "node_modules"));
    const config = readJson("config/example.json") as JsonObject;
    (config.planner_web as JsonObject).port = await freePort();
    writeWithMode(join(copy, "config/example.json"), JSON.stringify(config));

    const env = { TMPDIR: tempRoot, FINANCE_CONFIG: "/nonexistent/synthetic-config.json" };
    const command = runCommand(join(copy, DEMO_MAIN), env, START);
    await command.ready;
    expect(command.output.err).toContain(`${DEMO}\n`);
    expect(readdirSync(tempRoot)).toHaveLength(1);
    await logIn(command.output.out.trim());
    command.child.kill("SIGINT");
    expect(await command.exit).toBe(0);
    expect(readdirSync(tempRoot)).toEqual([]);
    expect(readFileSync(repoPath("config/example.json"), "utf8")).toContain('"_synthetic": true');
  });
});
