// T081 entry file of the import command: starting it (src/import-command/SPEC.md § Entry file, steps 1, 4, 5 and 6,
// § Messages; acceptance criteria IE2, IE3, IE7 and IE10; examples E1 to E3). Each test starts main.ts as a child
// process from a new, unrelated working directory and compares the whole output. The repository's own main.ts, whose
// facts name the real aggregator, is only started where the command ends before the store is opened.
// T082 adds the refusal of an unsafe environment: IE13 and IE14, examples E8 to E10.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Edit,
  NO_ACCOUNT,
  UNEXPECTED,
  withBankA,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_UNSAFE,
  closingServer,
  copyOnlyMain,
  copyProgram,
  EACH_UNSAFE,
  installTcpCleanup,
  MAIN,
  mainFile,
  NEEDS_FLAG,
  outText,
  refusedWith,
  runImportEntry,
  setUpDue,
  setUpEntry,
  UNSET,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { clone, type JsonObject, repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installTcpCleanup();

describe("IE2 started without --disable-sigusr1", { timeout: GENEROUS_MS }, () => {
  const ONLY_NEEDS_FLAG = refusedWith(NEEDS_FLAG);
  const STARTS: readonly { readonly how: string; readonly env: Record<string, string> }[] = [
    { how: "E1 no flag", env: {} },
    { how: "E2 the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG } },
  ];

  for (const { how, env } of STARTS) {
    it(`${how}: gives 1, an empty stdout and on stderr only the line about the flag`, async () => {
      const setup = setUpEntry();
      const ran = await runImportEntry(setup, { nodeOptions: [], env: { ...setup.env, ...env } });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same with an argument, so the check comes first`, async () => {
      const setup = setUpEntry();
      const ran = await runImportEntry(setup, {
        nodeOptions: [],
        env: { ...setup.env, ...env },
        args: ["--now"],
      });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same without FINANCE_CONFIG, so the check comes first`, async () => {
      const ran = await runImportEntry(setUpEntry(), { nodeOptions: [], env });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: it has loaded no other file of the app: a copy with only main.ts gives the same`, async () => {
      const setup = setUpEntry();
      const root = tempDir();
      mkdirSync(join(root, "src/import-command"), { recursive: true });
      cpSync(mainFile(), join(root, MAIN));
      cpSync(repoPath("package.json"), join(root, "package.json"));
      const ran = await runImportEntry(setup, {
        main: join(root, MAIN),
        nodeOptions: [],
        env: { ...setup.env, ...env },
      });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });
  }

  it("the flag after the program file is an argument of the command and does not count", async () => {
    const ran = await runImportEntry(setUpEntry(), { nodeOptions: [], args: [FLAG] });
    expect(ran).toEqual(ONLY_NEEDS_FLAG);
  });
});

/** Without an account, the command ends before the store is opened even if the check of the environment is missing. */
const setUpNoAccount = () => setUpEntry((doc) => (doc.accounts = []));

describe("IE13 started with the flag and with an unsafe environment", {
  timeout: GENEROUS_MS,
}, () => {
  for (const { how, env } of ALL_UNSAFE) {
    it(`${how}: gives 1, an empty stdout and on stderr only the line that names both variables`, async () => {
      const setup = setUpNoAccount();
      const ran = await runImportEntry(setup, { env: { ...setup.env, ...env } });
      expect(ran).toEqual(refusedWith(UNSET));
    });
  }
});

describe("IE14 the place of the check of the environment", { timeout: GENEROUS_MS }, () => {
  for (const { how, env } of EACH_UNSAFE) {
    it(`${how}: the same with an argument, so the check comes first`, async () => {
      const setup = setUpNoAccount();
      const ran = await runImportEntry(setup, { env: { ...setup.env, ...env }, args: ["--now"] });
      expect(ran).toEqual(refusedWith(UNSET));
    });

    it(`${how}: the same without FINANCE_CONFIG, so the check comes first`, async () => {
      expect(await runImportEntry(setUpNoAccount(), { env })).toEqual(refusedWith(UNSET));
    });

    it(`${how}: it has loaded no other file of the app: a copy with only main.ts gives the same`, async () => {
      const setup = setUpNoAccount();
      const start = { main: copyOnlyMain(), env: { ...setup.env, ...env } };
      expect(await runImportEntry(setup, start)).toEqual(refusedWith(UNSET));
    });

    it(`E10 ${how}, without --disable-sigusr1: only the line about the flag`, async () => {
      const setup = setUpNoAccount();
      const ran = await runImportEntry(setup, { nodeOptions: [], env: { ...setup.env, ...env } });
      expect(ran).toEqual(refusedWith(NEEDS_FLAG));
    });
  }
});

describe("IE3 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it("a config without any account gives 0 and `no account is configured`", async () => {
    const setup = setUpEntry((doc) => (doc.accounts = []));
    expect(await runImportEntry(setup)).toEqual({
      code: 0,
      signal: null,
      out: outText(NO_ACCOUNT),
      err: "",
    });
  });

  it("with accounts only at an SB1 bank, a secrets directory inside the repository gives 1 and only its message, so the two facts of the run are of the right form there too", async () => {
    const secondAtBankA: Edit = (doc) => {
      const accounts = doc.accounts as JsonObject[];
      accounts.push({ ...clone(accounts[0] as JsonObject), id: "acc-002" });
    };
    const setup = setUpEntry(withBankA, withoutBankB, secondAtBankA);
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    expect(await runImportEntry(setup, { env })).toEqual(
      refusedWith("secrets directory: must be outside this repository"),
    );
  });

  it("E3 an argument gives 1 with its message, which does not repeat it", async () => {
    const ran = await runImportEntry(setUpEntry(), { args: ["--now"] });
    expect(ran).toEqual(refusedWith("the command takes no arguments"));
  });

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    const setup = setUpEntry();
    const env = { FINANCE_SECRETS_DIR: setup.secretsDir };
    expect(await runImportEntry(setup, { env })).toEqual(refusedWith("FINANCE_CONFIG is not set"));
  });

  it("with accounts on the route, a secrets directory inside the repository gives 1 and only its message, so the repository's own facts were found and are of the right form", async () => {
    const setup = setUpEntry();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    expect(await runImportEntry(setup, { env })).toEqual(
      refusedWith("secrets directory: must be outside this repository"),
    );
  });
});

describe("IE7 a stop signal while the files are loaded", { timeout: GENEROUS_MS }, () => {
  it("gives 1, an empty stdout, `stopped by a signal before the run` and no connection", async () => {
    // Its own listener shows that the signal has arrived. It must not be the only one: then the command would run.
    // The timer keeps the process alive until then, because a listener for a signal does not.
    const index = `
const alive = setInterval(() => {}, 1_000);
await new Promise((resolve) => {
  process.once("SIGTERM", resolve);
  process.kill(process.pid, "SIGTERM");
});
clearInterval(alive);
export { runImportCommand } from "./command.js";
`;
    const server = await closingServer();
    const { main } = copyProgram(server, { index });
    const ran = await runImportEntry(await setUpDue(), { main });
    expect(ran).toEqual(refusedWith("stopped by a signal before the run"));
    expect(server.connections()).toBe(0);
  });
});

describe("IE10 a file or package that the command needs is missing", {
  timeout: GENEROUS_MS,
}, () => {
  it("without the link to the packages: 1, an empty stdout and only `unexpected error`, with no path", async () => {
    const server = await closingServer();
    const { main } = copyProgram(server, { packages: false });
    expect(await runImportEntry(await setUpDue(), { main })).toEqual(refusedWith(UNEXPECTED));
    expect(server.connections()).toBe(0);
  });

  it("without src/ingest: the same", async () => {
    const server = await closingServer();
    const { root, main } = copyProgram(server);
    rmSync(join(root, "src/ingest"), { recursive: true });
    expect(await runImportEntry(await setUpDue(), { main })).toEqual(refusedWith(UNEXPECTED));
    expect(server.connections()).toBe(0);
  });
});
