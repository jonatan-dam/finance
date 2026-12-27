// T032 planner-web Startup: what stops the start (src/planner-web/SPEC.md § Startup; criteria W37–W40,
// examples Y2–Y8, and the two startup invariants). Each test changes the SPEC's valid setup. After every
// test, tests/helpers/startup.ts also checks W39 on all output: no marker, key or token on stderr, each
// line starts with "finance: " (or is the ready line or a log line), and stdout has nothing but links.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:net";
import { join } from "node:path";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { openFilesUnder, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  createScenario,
  editBaseline,
  editConfig,
  expectRefused,
  getPage,
  installStartupGuards,
  isListening,
  logIn,
  MARKERS,
  newestLink,
  occupy,
  putSecret,
  READY,
  release,
  SECRET_NAMES,
  type SecretName,
  setConfig,
  type Setup,
  setUpStartup,
  start,
  startReady,
  UNEXPECTED,
  useLinkFile,
  useTablesDir,
  writeFacts,
} from "../../tests/helpers/startup.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatFactsIssues, loadData } from "../facts/index.js";
import { formatSecretError, type SecretError } from "../secret-refs/index.js";
import { openStore } from "../store/index.js";

installStartupGuards();

/** One stderr line for each line of a formatted text. */
const asErrors = (text: string): string[] => text.split("\n").map((line) => `finance: ${line}`);

const NOT_CONFIGURED = "finance: FINANCE_CONFIG is not set";
const NO_PAGE = "finance: planner_web is not configured";
const NO_DESTINATION =
  "finance: stdout is not a terminal and planner_web.access_link_file is not set";
const NO_SECRETS_DIR = "finance: secrets directory: FINANCE_SECRETS_DIR is not set";
const WRONG_KEY = "finance: store: wrong-key";
const PORT_IN_USE = "finance: cannot listen on the configured port (EADDRINUSE)";

const secretLine = (kind: Exclude<SecretError["kind"], "invalid-ref">, name: string): string =>
  `finance: ${formatSecretError({ kind, name })}`;

/** What the SPEC wants on stderr for the setup's config, which must be invalid. */
function configErrors(setup: Setup): string[] {
  const loaded = loadConfig(setup.configPath);
  if (loaded.ok) throw new Error("test setup: the config is valid");
  return asErrors(formatConfigIssues(loaded.error));
}

const removePage = (setup: Setup): void => {
  editConfig(setup, (doc) => {
    delete doc.planner_web;
  });
};

/** A store file that was made with another key than the setup's. */
async function makeStoreWithOtherKey(setup: Setup): Promise<void> {
  const store = await openStore({
    path: setup.storePath,
    key: new Uint8Array(32).fill(7),
    busyTimeoutMs: 0,
    maxScenarioBytes: 1_000,
  });
  if (!store.ok) throw new Error("test setup: no store");
  store.value.close();
}

async function occupied(setup: Setup): Promise<Server> {
  const server = await occupy(setup.port);
  if (server === null) throw new Error("test setup: the port is in use already");
  return server;
}

/** W38: nothing was made where the store belongs. */
const expectNoStore = (setup: Setup): void => {
  expect(existsSync(setup.storePath), "a store file exists").toBe(false);
};

describe("W37 each startup error gives 1, the stated message and nothing on stdout", () => {
  it.each([["unset", undefined] as const, ["empty", ""] as const])(
    "Y2: FINANCE_CONFIG is %s",
    async (_what, value) => {
      const setup = await setUpStartup();
      const env = { ...setup.env, FINANCE_CONFIG: value };
      await expectRefused(await start(setup, { env }), [NOT_CONFIGURED]);
      expectNoStore(setup);
    },
  );

  it("the config file does not exist", async () => {
    const setup = await setUpStartup();
    rmSync(setup.configPath);
    await expectRefused(await start(setup), [`finance: ${setup.configPath}: file not found`]);
    expectNoStore(setup);
  });

  it("an invalid config: every issue is listed, one line each", async () => {
    const setup = await setUpStartup();
    setConfig(setup, "planner_web", "port", 80);
    setConfig(setup, "store", "path_ref", MARKERS.secret);
    setConfig(setup, "sync", "other_key", MARKERS.config);
    const lines = configErrors(setup);
    expect(lines).toHaveLength(3);
    for (const path of ["planner_web.port", "store.path_ref", "sync.other_key"])
      expect(lines.filter((line) => line.includes(`: ${path}: `))).toHaveLength(1);
    await expectRefused(await start(setup), lines);
    expectNoStore(setup);
  });

  it("Y3: the config has no planner_web", async () => {
    const setup = await setUpStartup();
    removePage(setup);
    await expectRefused(await start(setup), [NO_PAGE]);
    expectNoStore(setup);
  });

  it("Y4: no terminal and no access_link_file", async () => {
    const setup = await setUpStartup();
    await expectRefused(await start(setup, { stdoutIsTerminal: false }), [NO_DESTINATION]);
    expectNoStore(setup);
  });

  it("Y5: FINANCE_SECRETS_DIR is unset", async () => {
    const setup = await setUpStartup();
    const env = { FINANCE_CONFIG: setup.configPath };
    await expectRefused(await start(setup, { env }), [NO_SECRETS_DIR]);
    expectNoStore(setup);
  });

  it("the secrets directory is inside repoDir", async () => {
    const setup = await setUpStartup();
    const run = await start(setup, { repoDir: join(setup.secretsDir, "..") });
    await expectRefused(run, [`finance: ${formatSecretError({ kind: "dir-in-repository" })}`]);
    expect(run.err[0]).toMatch(/^finance: secrets directory: /);
    expectNoStore(setup);
  });

  it("a broken data directory: every issue is listed, one line each", async () => {
    const setup = await setUpStartup();
    rmSync(join(setup.dataDir, "facts.json"));
    writeFileSync(join(setup.dataDir, "tax", "2031.json"), "{");
    const loaded = loadData(setup.dataDir);
    if (loaded.ok) throw new Error("test setup: the data directory is valid");
    const lines = asErrors(formatFactsIssues(loaded.error));
    expect(lines).toHaveLength(2);
    await expectRefused(await start(setup), lines);
    expectNoStore(setup);
  });

  it("Y7: the store was made with another key", async () => {
    const setup = await setUpStartup();
    await makeStoreWithOtherKey(setup);
    await expectRefused(await start(setup), [WRONG_KEY]);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
    expect(isListening(setup.port)).toBe(false);
  });

  it("the store cannot be opened (a directory is at its path)", async () => {
    const setup = await setUpStartup();
    mkdirSync(setup.storePath);
    await expectRefused(await start(setup), ["finance: store: open-failed"]);
  });

  it("Y8: the port is in use; no link is shown, and the store is closed", async () => {
    const setup = await setUpStartup();
    const server = await occupied(setup);
    try {
      await expectRefused(await start(setup), [PORT_IN_USE]);
      expect(openFilesUnder(setup.storeDir)).toEqual([]);
    } finally {
      await release(server);
    }
  });
});

describe("W37 the steps run in the SPEC's order, and only the first one that fails reports", () => {
  it("with everything wrong, repairing one thing at a time shows the next step's message", async () => {
    const setup = await setUpStartup();
    const config = readFileSync(setup.configPath, "utf8");
    const keyText = readFileSync(join(setup.secretsDir, "store-key"), "utf8");
    const [env, stdout]: [Record<string, string>, { terminal: boolean }] = [
      {},
      { terminal: false },
    ];
    const lastRefusal = async (): Promise<readonly string[]> => {
      const run = await start(setup, { env, stdoutIsTerminal: stdout.terminal });
      expect(await run.result).toBe(1);
      expect(run.out).toEqual([]);
      return run.err;
    };
    // Everything wrong.
    writeWithMode(setup.configPath, "{");
    rmSync(join(setup.secretsDir, "store-key"));
    rmSync(join(setup.dataDir, "facts.json"));
    await makeStoreWithOtherKey(setup);
    const server = await occupied(setup);
    try {
      // Step 1: config
      expect(await lastRefusal()).toEqual([NOT_CONFIGURED]);
      env.FINANCE_CONFIG = setup.configPath;
      expect(await lastRefusal()).toEqual([`finance: ${setup.configPath}: not valid JSON`]);
      // Step 2: page settings
      writeWithMode(setup.configPath, config);
      removePage(setup);
      expect(await lastRefusal()).toEqual([NO_PAGE]);
      // Step 3: link destination
      writeWithMode(setup.configPath, config);
      expect(await lastRefusal()).toEqual([NO_DESTINATION]);
      // Step 4: secrets
      stdout.terminal = true;
      expect(await lastRefusal()).toEqual([NO_SECRETS_DIR]);
      env.FINANCE_SECRETS_DIR = setup.secretsDir;
      expect(await lastRefusal()).toEqual([secretLine("missing", "store-key")]);
      // Step 5: facts
      putSecret(setup, "store-key", keyText);
      expect(await lastRefusal()).toEqual([
        `finance: ${join(setup.dataDir, "facts.json")}: file not found`,
      ]);
      // Step 7: store
      writeFacts(setup);
      expect(await lastRefusal()).toEqual([WRONG_KEY]);
      // Step 9: server
      rmSync(setup.storePath);
      expect(await lastRefusal()).toEqual([PORT_IN_USE]);
    } finally {
      await release(server);
    }
    const run = await startReady(setup);
    expect(await run.stop()).toBe(0);
  }, 20_000);
});

describe("W38 secrets", () => {
  it("with all three missing, stderr has one line for each, in the order path, key, baseline", async () => {
    const setup = await setUpStartup();
    for (const name of SECRET_NAMES) rmSync(join(setup.secretsDir, name));
    await expectRefused(
      await start(setup),
      SECRET_NAMES.map((name) => secretLine("missing", name)),
    );
    expectNoStore(setup);
  });

  it("with all three bad in different ways, stderr has one line for each", async () => {
    const setup = await setUpStartup();
    putSecret(setup, "store-path", `store/${MARKERS.secret}.db`);
    putSecret(setup, "store-key", MARKERS.secret);
    putSecret(setup, "planner-baseline-path", "");
    await expectRefused(await start(setup), [
      secretLine("invalid-path", "store-path"),
      secretLine("invalid-key", "store-key"),
      secretLine("empty", "planner-baseline-path"),
    ]);
    expectNoStore(setup);
  });

  it("Y6: no store-key, and store-path with mode 0644", async () => {
    const setup = await setUpStartup();
    rmSync(join(setup.secretsDir, "store-key"));
    putSecret(setup, "store-path", setup.storePath, 0o644);
    const run = await start(setup);
    await expectRefused(run, [
      secretLine("permissions", "store-path"),
      secretLine("missing", "store-key"),
    ]);
    expect(run.err[0]).toMatch(/^finance: secret "store-path": /);
    expect(run.err[1]).toMatch(/^finance: secret "store-key": /);
    expectNoStore(setup);
  });

  it("a key of 31 and one of 33 bytes are refused", async () => {
    const setup = await setUpStartup();
    for (const bytes of [31, 33]) {
      putSecret(setup, "store-key", "07".repeat(bytes));
      await expectRefused(await start(setup), [secretLine("invalid-key", "store-key")]);
    }
    expectNoStore(setup);
  });

  type Defect = "none" | "missing" | "permissions" | "empty" | "malformed";
  const defectArb = fc.constantFrom<Defect>("none", "missing", "permissions", "empty", "malformed");
  const malformed: Readonly<Record<SecretName, "invalid-path" | "invalid-key">> = {
    "store-path": "invalid-path",
    "store-key": "invalid-key",
    "planner-baseline-path": "invalid-path",
  };
  const damage = (setup: Setup, name: SecretName, defect: Defect): string[] => {
    const path = join(setup.secretsDir, name);
    switch (defect) {
      case "none":
        return [];
      case "missing":
        rmSync(path);
        return [secretLine("missing", name)];
      case "permissions":
        putSecret(setup, name, readFileSync(path, "utf8"), 0o644);
        return [secretLine("permissions", name)];
      case "empty":
        putSecret(setup, name, "");
        return [secretLine("empty", name)];
      case "malformed":
        putSecret(setup, name, MARKERS.secret);
        return [secretLine(malformed[name], name)];
    }
  };

  it("property: for any subset that is missing or malformed, the result is 1 and stderr names exactly that subset", async () => {
    const setup = await setUpStartup();
    const valid = SECRET_NAMES.map(
      (name) => [name, readFileSync(join(setup.secretsDir, name), "utf8")] as const,
    );
    await fc.assert(
      fc.asyncProperty(
        fc
          .tuple(defectArb, defectArb, defectArb)
          .filter((defects) => defects.some((defect) => defect !== "none")),
        async (defects) => {
          for (const [name, content] of valid) putSecret(setup, name, content);
          const lines = SECRET_NAMES.flatMap((name, i) =>
            damage(setup, name, defects[i] ?? "none"),
          );
          const run = await start(setup);
          await expectRefused(run, lines);
          const output = [...run.out, ...run.err].join("\n");
          for (const [, content] of valid) expect(output).not.toContain(content.trim());
          expect(output).not.toContain(MARKERS.secret);
          expectNoStore(setup);
        },
      ),
      { seed: 32034, numRuns: 40 },
    );
  }, 20_000);
});

describe("W39 no value and no token on stderr", () => {
  // The helper checks every run of this file and of the other startup tests after each test. The tests
  // here put values in the places that the other tests leave out.
  it("the valid setup has the markers in the config, the secrets and the baseline", async () => {
    const setup = await setUpStartup();
    expect(readFileSync(setup.configPath, "utf8")).toContain(MARKERS.config);
    expect(readFileSync(setup.baselinePath, "utf8")).toContain(MARKERS.baseline);
    for (const name of ["store-path", "planner-baseline-path"])
      expect(readFileSync(join(setup.secretsDir, name), "utf8")).toContain(MARKERS.path);
    // The check itself needs a run, so this test starts one.
    const run = await startReady(setup);
    expect(await run.stop()).toBe(0);
  });

  it("a secret pasted into the config in place of a reference is not shown", async () => {
    const setup = await setUpStartup();
    setConfig(setup, "store", "key_ref", MARKERS.secret);
    setConfig(setup, "planner_web", "baseline_path_ref", `/${MARKERS.secret}/baseline.json`);
    const lines = configErrors(setup);
    expect(lines).toHaveLength(2);
    expect(lines.join("\n")).not.toContain(MARKERS.secret);
    await expectRefused(await start(setup), lines);
  });

  it("a normal run with a scenario, a broken baseline, refused requests and warnings shows no value", async () => {
    const setup = await setUpStartup();
    useLinkFile(setup);
    useTablesDir(setup);
    const run = await startReady(setup);
    const visitor = await logIn(newestLink(run));
    const path = await createScenario(visitor, MARKERS.scenario);
    await getPage(visitor, path);
    editBaseline(setup, (doc) => {
      const incomes = doc.incomes as JsonObject[];
      for (const income of incomes) income[MARKERS.baseline] = MARKERS.baseline;
    });
    await getPage(visitor, path);
    expect(await run.stop()).toBe(0);
    expect(run.err.length).toBeGreaterThan(5);
    const text = run.err.join("\n");
    for (const marker of Object.values(MARKERS)) expect(text).not.toContain(marker);
    for (const link of run.out)
      expect(text).not.toContain(new URL(link).searchParams.get("token") ?? "no token");
  });
});

describe("W40 an unexpected exception", () => {
  const boom = (): never => {
    throw new Error(`${MARKERS.exception} in a synthetic function`);
  };

  it("from randomBytes gives the fixed message and 1, and the store is closed", async () => {
    const setup = await setUpStartup();
    await expectRefused(await start(setup, { randomBytes: boom }), [UNEXPECTED]);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
    expect(isListening(setup.port)).toBe(false);
  });

  it("from reading the environment gives the fixed message and 1", async () => {
    const setup = await setUpStartup();
    const env = new Proxy({}, { get: boom });
    await expectRefused(await start(setup, { env }), [UNEXPECTED]);
    expectNoStore(setup);
  });

  it("from out, when the link is delivered, gives the message and 1; server and store are closed", async () => {
    const setup = await setUpStartup();
    const run = await start(setup, { out: boom });
    expect(await run.result).toBe(1);
    expect(run.err).toEqual([UNEXPECTED]);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
    expect(isListening(setup.port)).toBe(false);
  });

  it("from err at the ready line gives the message and 1; server and store are closed", async () => {
    const setup = await setUpStartup();
    const run = await start(setup, {
      err: (line) => {
        if (line === READY) boom();
      },
    });
    expect(await run.result).toBe(1);
    expect(run.err.at(-1)).toBe(UNEXPECTED);
    expect(openFilesUnder(setup.storeDir)).toEqual([]);
    expect(isListening(setup.port)).toBe(false);
  });
});
