// T078 entry file of the consent command: starting it (src/consent-command/SPEC.md § Entry file, steps 1, 2, 4 and 6,
// § Messages; acceptance criteria CC19, CC32, CC33 and the last sentence of CC34; examples E1 to E5). Each test starts
// main.ts as a child process from a new, unrelated working directory, with pipes, and compares the whole output. The
// repository's own main.ts, whose facts name the real aggregator, is only started for a command that sends no request.
// T082 adds the refusal of an unsafe environment: CC19 as amended, examples E8 to E10.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  callLines,
  consentMain,
  copyConsent,
  E3,
  E5,
  MAIN,
  refusedWith,
  runConsent,
  setUpConsent,
  setUpEntry,
  startConsent,
} from "../../tests/helpers/consent-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { UNEXPECTED } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ALL_UNSAFE,
  closingServer,
  copyOnlyMain,
  EACH_UNSAFE,
  installTcpCleanup,
  NEEDS_FLAG,
  UNSET,
  writeFactsFor,
} from "../../tests/helpers/import-entry.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { repoPath } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { FLAG, GENEROUS_MS, installEntryCleanup } from "../../tests/helpers/push-entry.js";

installEntryCleanup();
installTcpCleanup();

const STATUS = ["status"];
const CHECK = ["status", "--check"];
const REVOKE = ["revoke", "bank-b"];

describe("CC19 started without --disable-sigusr1", { timeout: GENEROUS_MS }, () => {
  const ONLY_NEEDS_FLAG = refusedWith(NEEDS_FLAG);
  const STARTS: readonly { readonly how: string; readonly env: Record<string, string> }[] = [
    { how: "E1 no flag", env: {} },
    { how: "E2 the flag only in NODE_OPTIONS", env: { NODE_OPTIONS: FLAG } },
  ];

  for (const { how, env } of STARTS) {
    it(`${how}: \`status\` gives 1, an empty stdout and on stderr only the line about the flag`, async () => {
      const setup = setUpEntry();
      const start = { nodeOptions: [], env: { ...setup.env, ...env }, args: STATUS };
      expect(await runConsent(setup, start)).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same with a wrong argument, so the check comes first`, async () => {
      const setup = setUpEntry();
      const start = { nodeOptions: [], env: { ...setup.env, ...env }, args: ["--now"] };
      expect(await runConsent(setup, start)).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: the same without FINANCE_CONFIG, so the check comes first`, async () => {
      const start = { nodeOptions: [], env, args: STATUS };
      expect(await runConsent(setUpEntry(), start)).toEqual(ONLY_NEEDS_FLAG);
    });

    it(`${how}: it has loaded no other file of the app: a copy with only main.ts gives the same`, async () => {
      const setup = setUpEntry();
      const root = tempDir();
      mkdirSync(join(root, "src/consent-command"), { recursive: true });
      cpSync(consentMain(), join(root, MAIN));
      cpSync(repoPath("package.json"), join(root, "package.json"));
      const ran = await runConsent(setup, {
        main: join(root, MAIN),
        nodeOptions: [],
        env: { ...setup.env, ...env },
        args: STATUS,
      });
      expect(ran).toEqual(ONLY_NEEDS_FLAG);
    });
  }

  it("the flag after the program file is an argument of the command and does not count", async () => {
    for (const args of [[FLAG], [FLAG, ...STATUS], [...STATUS, FLAG]])
      expect(await runConsent(setUpEntry(), { nodeOptions: [], args })).toEqual(ONLY_NEEDS_FLAG);
  });
});

describe("CC19 as amended by T082: started with an unsafe environment", {
  timeout: GENEROUS_MS,
}, () => {
  for (const { how, env } of ALL_UNSAFE) {
    it(`${how}: \`status\` with the flag gives 1, an empty stdout and on stderr only the line that names both variables`, async () => {
      const setup = setUpEntry();
      const ran = await runConsent(setup, { env: { ...setup.env, ...env }, args: STATUS });
      expect(ran).toEqual(refusedWith(UNSET));
    });
  }

  for (const { how, env } of EACH_UNSAFE) {
    it(`${how}: the same with a wrong argument, so the check comes first`, async () => {
      const setup = setUpEntry();
      const ran = await runConsent(setup, { env: { ...setup.env, ...env }, args: ["--now"] });
      expect(ran).toEqual(refusedWith(UNSET));
    });

    it(`${how}: the same without FINANCE_CONFIG, so the check comes first`, async () => {
      const ran = await runConsent(setUpEntry(), { env, args: STATUS });
      expect(ran).toEqual(refusedWith(UNSET));
    });

    it(`${how}: it has loaded no other file of the app: a copy with only main.ts gives the same`, async () => {
      const setup = setUpEntry();
      const start = { main: copyOnlyMain(MAIN), env: { ...setup.env, ...env }, args: STATUS };
      expect(await runConsent(setup, start)).toEqual(refusedWith(UNSET));
    });

    it(`E10 ${how}, without --disable-sigusr1: only the line about the flag`, async () => {
      const setup = setUpEntry();
      const start = { nodeOptions: [], env: { ...setup.env, ...env }, args: STATUS };
      expect(await runConsent(setup, start)).toEqual(refusedWith(NEEDS_FLAG));
    });
  }
});

describe("CC32 the repository's own main.ts, started from another working directory", {
  timeout: GENEROUS_MS,
}, () => {
  it("E3 `status` with an empty store gives 0 and three lines, with a pipe and with /dev/null as standard input", async () => {
    for (const stdin of ["pipe", "ignore"] as const)
      expect(await runConsent(setUpEntry(), { args: STATUS, stdin }), stdin).toEqual(E3);
  });

  it("with the reading end of stdout closed before the first line, `status` still gives 0", async () => {
    const command = startConsent(setUpEntry(), { args: STATUS });
    // At once, so long before Node.js has started and the command can write a line.
    command.child.stdout?.destroy();
    expect(await command.outcome).toEqual({ code: 0, signal: null, out: "", err: "" });
  });

  it("E4 `give bank-b` with pipes gives 1 and `give needs a terminal`", async () => {
    const ran = await runConsent(setUpEntry(), { args: ["give", "bank-b"] });
    expect(ran).toEqual(refusedWith("give needs a terminal"));
  });

  it("a wrong argument gives 1 with the usage, which does not repeat it", async () => {
    const usage = "usage: give <bank> | status [--check] | revoke [--forget] <bank>";
    for (const args of [[], ["--now"], ["status", "bank-b"]])
      expect(await runConsent(setUpEntry(), { args })).toEqual(refusedWith(usage));
  });

  it("an unset FINANCE_CONFIG gives 1 with its message", async () => {
    const setup = setUpEntry();
    const env = { FINANCE_SECRETS_DIR: setup.secretsDir };
    expect(await runConsent(setup, { env, args: STATUS })).toEqual(
      refusedWith("FINANCE_CONFIG is not set"),
    );
  });

  it("`revoke bank-b` with a secrets directory inside the repository gives 1 and only its message, so the repository's own facts were found and are of the right form", async () => {
    const setup = setUpEntry();
    const env = { ...setup.env, FINANCE_SECRETS_DIR: repoPath("fixtures") };
    expect(await runConsent(setup, { env, args: REVOKE })).toEqual(
      refusedWith("secrets directory: must be outside this repository"),
    );
  });
});

describe("CC33 a copy of the program with the closing server", { timeout: GENEROUS_MS }, () => {
  it("E5 `revoke bank-b` gives 2, and the server got one connection", async () => {
    const server = await closingServer();
    const { main } = copyConsent(server);
    const ran = await runConsent(await setUpConsent(), { main, args: REVOKE });
    expect(ran).toEqual(E5);
    expect(callLines(ran.err)).toHaveLength(1);
    expect(server.connections()).toBe(1);
  });

  it("without data/facts.json it gives 1 and `facts: cannot be read`, also when the working directory has a valid one", async () => {
    const server = await closingServer();
    const { main } = copyConsent(server, { facts: false });
    const setup = await setUpConsent();
    const refused = refusedWith("facts: cannot be read");
    expect(await runConsent(setup, { main, args: REVOKE })).toEqual(refused);

    const cwd = tempDir();
    writeFactsFor(server, cwd);
    expect(await runConsent(setup, { main, args: REVOKE, cwd })).toEqual(refused);
    expect(server.connections()).toBe(0);
  });

  it("without the link to the packages, and without src/store: 1, an empty stdout and only `unexpected error`, with no path", async () => {
    const server = await closingServer();
    const setup = await setUpConsent();
    const withoutPackages = copyConsent(server, { packages: false });
    const withoutStore = copyConsent(server);
    rmSync(join(withoutStore.root, "src/store"), { recursive: true });
    for (const { main } of [withoutPackages, withoutStore])
      expect(await runConsent(setup, { main, args: REVOKE })).toEqual(refusedWith(UNEXPECTED));
    expect(server.connections()).toBe(0);
  });
});

describe("CC34 a stop signal while the files are loaded", { timeout: GENEROUS_MS }, () => {
  it("gives 1, an empty stdout, `stopped by a signal` and no connection", async () => {
    // Its own listener shows that the signal has arrived. It must not be the only one: then the command would run.
    // The timer keeps the process alive until then, because a listener for a signal does not.
    const index = `
const alive = setInterval(() => {}, 1_000);
await new Promise((resolve) => {
  process.once("SIGTERM", resolve);
  process.kill(process.pid, "SIGTERM");
});
clearInterval(alive);
export { runConsentCommand } from "./command.js";
`;
    const server = await closingServer();
    const { main } = copyConsent(server, { index });
    const ran = await runConsent(await setUpConsent(), { main, args: CHECK });
    expect(ran).toEqual(refusedWith("stopped by a signal"));
    expect(server.connections()).toBe(0);
  });
});
