// T032 planner-web Startup: the demo (src/planner-web/SPEC.md § Startup, Demo; criterion W45). The demo
// reads its three source files (the third since T214) from `repoDir`. Here that is a temporary directory with copies of the
// repository's own files, whose only change is a free port. The facts are the repository's `data`.
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { modeOf, tempDir, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readableText } from "../../tests/helpers/html.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { type JsonObject, readJson, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  DEMO,
  expectRefused,
  freePort,
  getPage,
  installStartupGuards,
  logIn,
  newestLink,
  occupy,
  READY,
  release,
  SECRET_NAMES,
  startDemo,
  UNEXPECTED,
} from "../../tests/helpers/startup.js";

installStartupGuards();

const CONFIG = "config/example.json";
const BASELINE = "fixtures/planner-web/baseline-example.json";
const INVESTMENTS = "fixtures/planner-web/investments-example.json";

type DemoSetup = {
  readonly port: number;
  readonly config: JsonObject;
  readonly baseline: JsonObject;
  readonly io: { readonly dataDir: string; readonly repoDir: string; readonly tempRoot: string };
};

/** `without` names a source file that loses its "_synthetic" marker. */
async function setUpDemo(
  without?: typeof CONFIG | typeof BASELINE | typeof INVESTMENTS,
): Promise<DemoSetup> {
  const [repoDir, tempRoot, port] = [tempDir(), tempDir(), await freePort()];
  const config = readJson(CONFIG) as JsonObject;
  (config.planner_web as JsonObject).port = port;
  const baseline = readJson(BASELINE) as JsonObject;
  for (const [file, doc] of [
    [CONFIG, config],
    [BASELINE, baseline],
    [INVESTMENTS, readJson(INVESTMENTS) as JsonObject],
  ] as const) {
    if (file === without) delete doc._synthetic;
    mkdirSync(join(repoDir, file, ".."), { recursive: true });
    writeWithMode(join(repoDir, file), JSON.stringify(doc), 0o644);
  }
  return { port, config, baseline, io: { dataDir: repoPath("data"), repoDir, tempRoot } };
}

/** The demo's own directory: the only entry of `tempRoot`. */
function demoDir(tempRoot: string): string {
  const [name, ...others] = readdirSync(tempRoot);
  if (name === undefined) throw new Error("the demo made no directory");
  expect(others).toEqual([]);
  return join(tempRoot, name);
}

/** Every file and directory below `dir`. */
const below = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).map((name) => join(dir, name));

/** The text of the one file below `dir` with this name. */
function secretText(dir: string, name: string): string {
  const [path, ...others] = below(dir).filter((file) => file.endsWith(`/${name}`));
  if (path === undefined || others.length > 0) throw new Error(`no single file ${name}`);
  return readFileSync(path, "utf8").trim();
}

/** The JSON objects among the files below `dir`. */
const jsonFiles = (dir: string): JsonObject[] =>
  below(dir)
    .filter((path) => statSync(path).isFile())
    .flatMap((path) => {
      try {
        const value: unknown = JSON.parse(readFileSync(path, "utf8"));
        return typeof value === "object" && value !== null ? [value as JsonObject] : [];
      } catch {
        return []; // a secret or the store
      }
    });

describe("W45 a demo run", () => {
  it("writes the demo line to stderr and one link to stdout, and the link works", async () => {
    const { io, port } = await setUpDemo();
    const run = await startDemo(io);
    await run.ready;
    expect(run.err).toEqual([DEMO, READY]);
    expect(run.out).toHaveLength(1);
    const visitor = await logIn(newestLink(run));
    expect(visitor.port).toBe(port);
    expect(readableText(await getPage(visitor, "/"))).toContain("Baseline loaded");
    expect(run.out).toHaveLength(2);
  });

  it("while it runs, tempRoot has one new directory; its files have mode 0600 and its directories 0700", async () => {
    const { io } = await setUpDemo();
    const run = await startDemo(io);
    await run.ready;
    const dir = demoDir(io.tempRoot);
    expect(dir).toMatch(/\/finance-demo-[^/]+$/);
    const entries = [dir, ...below(dir)];
    // The directory, the config, the baseline, the secrets directory with three files, and the store.
    expect(entries.length).toBeGreaterThanOrEqual(8);
    for (const path of entries)
      expect(modeOf(path), path).toBe(statSync(path).isDirectory() ? 0o700 : 0o600);
  });

  it("the config is the example without store.tables_dir, the baseline a copy, and both are marked synthetic", async () => {
    const { io, config, baseline } = await setUpDemo();
    const run = await startDemo(io);
    await run.ready;
    const files = jsonFiles(demoDir(io.tempRoot));
    const store = { ...(config.store as JsonObject) };
    delete store.tables_dir;
    expect(files).toContainEqual({ ...config, store });
    expect(files).toContainEqual(baseline);
    expect(files).toHaveLength(2);
    for (const file of files) expect(file._synthetic).toBe(true);
  });

  it("the three secrets are a store path and a baseline path inside the directory, and a key of 64 hex digits", async () => {
    const { io } = await setUpDemo();
    const run = await startDemo(io);
    await run.ready;
    const dir = demoDir(io.tempRoot);
    const [storePath, key, baselinePath] = SECRET_NAMES.map((name) => secretText(dir, name));
    for (const path of [storePath, baselinePath]) {
      expect(path?.startsWith(`${dir}/`)).toBe(true);
      expect(statSync(path ?? "").isFile()).toBe(true);
    }
    expect(key).toMatch(/^[0-9a-fA-F]{64}$/);
  });

  it("after the stop the result is 0 and tempRoot is empty", async () => {
    const { io } = await setUpDemo();
    const run = await startDemo(io);
    await run.ready;
    await logIn(newestLink(run));
    expect(await run.stop()).toBe(0);
    expect(readdirSync(io.tempRoot)).toEqual([]);
  });

  it("two runs use different keys", async () => {
    const { io } = await setUpDemo();
    const keys: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const run = await startDemo(io);
      await run.ready;
      keys.push(secretText(demoDir(io.tempRoot), "store-key").toLowerCase());
      await run.stop();
    }
    expect(new Set(keys).size).toBe(2);
  });

  it("does not use FINANCE_CONFIG or FINANCE_SECRETS_DIR, even when the process has them", async () => {
    const { io } = await setUpDemo();
    vi.stubEnv("FINANCE_CONFIG", "/nonexistent/synthetic-config.json");
    vi.stubEnv("FINANCE_SECRETS_DIR", "/nonexistent/synthetic-credentials");
    try {
      const run = await startDemo(io);
      await run.ready;
      expect(run.err).toEqual([DEMO, READY]);
      expect(await run.stop()).toBe(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("W45 a demo that cannot start", () => {
  it("with the port in use the result is 1, stdout gets nothing, and tempRoot is empty", async () => {
    const { io, port } = await setUpDemo();
    const server = await occupy(port);
    if (server === null) throw new Error("test setup: the port is in use already");
    try {
      await expectRefused(await startDemo(io), [
        DEMO,
        "finance: cannot listen on the configured port (EADDRINUSE)",
      ]);
      expect(readdirSync(io.tempRoot)).toEqual([]);
    } finally {
      await release(server);
    }
  });

  it.each([CONFIG, BASELINE, INVESTMENTS] as const)(
    'without "_synthetic": true in %s the result is 1, stdout gets nothing, and tempRoot is empty',
    async (file) => {
      const { io } = await setUpDemo(file);
      const run = await startDemo(io);
      expect(await run.result).toBe(1);
      expect(run.out).toEqual([]);
      expect(run.err).not.toContain(READY);
      // The SPEC gives no text for this message, only the prefix that every error has.
      expect(run.err.filter((line) => line.startsWith("finance: "))).not.toEqual([]);
      expect(readdirSync(io.tempRoot)).toEqual([]);
    },
  );

  it("without a directory to write in, the result is 1 with the fixed message", async () => {
    const { io } = await setUpDemo();
    const run = await startDemo({ ...io, tempRoot: join(io.tempRoot, "missing") });
    await expectRefused(run, [UNEXPECTED]);
  });
});

describe("W45 the commands", () => {
  it("package.json has finance:web and finance:demo as stated (no new dependency: see the W1 import checks)", () => {
    const { scripts } = readJson("package.json") as { scripts: Record<string, string> };
    // Amended by T063: both start Node.js with the flag.
    expect(scripts["finance:web"]).toBe("node --disable-sigusr1 src/planner-web/main.ts");
    expect(scripts["finance:demo"]).toBe("node --disable-sigusr1 src/planner-web/demo-main.ts");
  });
});
