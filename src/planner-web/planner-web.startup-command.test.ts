// T032 planner-web Startup: the two commands as child processes (src/planner-web/SPEC.md § Startup;
// criterion W36, and the entry file of W45). The page runs with the repository's own `data` directory, so
// the synthetic config has an income year that is there. The demo runs from a copy of the repository's
// sources, because its port comes from the example config.
import { type ChildProcess, spawn } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEMO,
  freePort,
  installStartupGuards,
  linkInFile,
  logIn,
  READY,
  requireFile,
  setConfig,
  type Setup,
  setUpStartup,
  useLinkFile,
} from "../../tests/helpers/startup.js";

installStartupGuards();

const PATIENCE_MS = 20_000;
const children: ChildProcess[] = [];

afterEach(() => {
  for (const child of children.splice(0)) child.kill("SIGKILL");
});

type Command = {
  readonly child: ChildProcess;
  readonly output: { out: string; err: string };
  /** The exit code; null when a signal ended the process. */
  readonly exit: Promise<number | null>;
  readonly ready: Promise<void>;
};

/** Runs an entry file with `node`, with no environment but `env`, from an unrelated working directory. */
function runCommand(entry: string, env: Readonly<Record<string, string | undefined>>): Command {
  const child = spawn(process.execPath, [entry], {
    cwd: tempDir(),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  const output = { out: "", err: "" };
  child.stdout.setEncoding("utf8").on("data", (text: string) => (output.out += text));
  const exit = new Promise<number | null>((resolve) => {
    child.on("close", resolve);
  });
  const ready = new Promise<void>((resolve, reject) => {
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      output.err += text;
      if (output.err.includes(`${READY}\n`)) resolve();
    });
    child.on("close", () => {
      reject(new Error(`the command ended before it was ready:\n${output.err}`));
    });
  });
  ready.catch(() => undefined);
  return { child, output, exit, ready };
}

/** The valid setup with a link file, for an income year in the repository's `data`. */
async function setUpCommand(): Promise<Setup> {
  const setup = await setUpStartup();
  useLinkFile(setup);
  setConfig(setup, "tax", "income_year", 2026);
  return setup;
}

describe("W36 finance:web as a child process", { timeout: PATIENCE_MS }, () => {
  it.each(["SIGTERM", "SIGINT", "SIGHUP"] as const)(
    "starts from another working directory, and %s stops it with exit code 0",
    async (signal) => {
      const setup = await setUpCommand();
      const command = runCommand(requireFile("src/planner-web/main.ts"), setup.env);
      await command.ready;
      await logIn(linkInFile(setup));
      command.child.kill(signal);
      expect(await command.exit).toBe(0);
      expect(command.output.out).toBe("");
      expect(existsSync(setup.linkPath)).toBe(false);
    },
  );

  it("without FINANCE_CONFIG it exits with code 1 and the message", async () => {
    const command = runCommand(requireFile("src/planner-web/main.ts"), {});
    expect(await command.exit).toBe(1);
    expect(command.output.out).toBe("");
    expect(command.output.err).toContain("finance: FINANCE_CONFIG is not set\n");
  });

  it("a secrets directory inside the repository is refused, so the command passes the real repository path", async () => {
    const setup = await setUpCommand();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    const command = runCommand(requireFile("src/planner-web/main.ts"), env);
    expect(await command.exit).toBe(1);
    expect(command.output.err).toMatch(/^finance: secrets directory: /m);
    expect(command.output.out).toBe("");
  });
});

describe("W45 finance:demo as a child process", { timeout: PATIENCE_MS }, () => {
  it("shows a link that works, and SIGINT stops it with exit code 0 and an empty temporary directory", async () => {
    requireFile("src/planner-web/demo-main.ts");
    const copy = tempDir();
    const tempRoot = tempDir();
    cpSync(repoPath("src"), join(copy, "src"), {
      recursive: true,
      filter: (path) => !path.endsWith(".test.ts") && !path.includes("/.claude"),
    });
    for (const name of ["data", "config/example.json", "package.json"])
      cpSync(repoPath(name), join(copy, name), { recursive: true });
    const baseline = "fixtures/planner-web/baseline-example.json";
    cpSync(repoPath(baseline), join(copy, baseline));
    symlinkSync(repoPath("node_modules"), join(copy, "node_modules"));
    const config = readJson("config/example.json") as JsonObject;
    (config.planner_web as JsonObject).port = await freePort();
    writeWithMode(join(copy, "config/example.json"), JSON.stringify(config));

    const command = runCommand(join(copy, "src/planner-web/demo-main.ts"), {
      TMPDIR: tempRoot,
      FINANCE_CONFIG: "/nonexistent/synthetic-config.json",
    });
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
