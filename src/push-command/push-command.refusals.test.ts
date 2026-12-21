// T061 push command: nothing to do, and the refusals of the config, the secrets and the store
// (src/push-command/SPEC.md § Order of a command steps 2 and 4 to 7, § Messages; acceptance criterion PC4).
// Each refusal gives 1 with the message of § Messages, prints nothing on stdout and makes no client.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { putListRow } from "../../tests/helpers/pushed-lists.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsIn,
  NOTHING_MAPPED,
  PREFIX,
  putSecret,
  type Ran,
  runCommand,
  rowsOf,
  saveList,
  setUp,
  usePassword,
  writeConfig,
} from "../../tests/helpers/push-command.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

/** Refused with exactly these lines (each after the prefix); no client and nothing on stdout. */
function expectRefused(ran: Ran, lines: readonly string[]): void {
  expect(ran.code).toBe(1);
  expect(ran.err).toEqual(lines.map((l) => `${PREFIX}${l}`));
  expect(ran.out).toEqual([]);
  expect(ran.created).toEqual([]);
  expect(ran.trace).toEqual([]);
}

const missing = (name: string) => formatSecretError({ kind: "missing", name });

describe("PC4 no mapped account: no account is mapped to Actual, 0", () => {
  const unmapAll = (setup: ReturnType<typeof setUp>) => {
    writeConfig(setup, (doc) => {
      for (const a of accountsIn(doc)) delete a.actual;
    });
  };

  it("prints the line, gives 0, makes no client and creates no store file", async () => {
    const setup = setUp();
    unmapAll(setup);
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([NOTHING_MAPPED]);
    expect(ran.err).toEqual([]);
    expect(ran.created).toEqual([]);
    expect(existsSync(setup.storePath)).toBe(false);
    expect(existsSync(join(setup.storePath, ".."))).toBe(false);
  });

  it("also when FINANCE_SECRETS_DIR is unset", async () => {
    const setup = setUp();
    unmapAll(setup);
    const ran = await runCommand(setup, { env: { FINANCE_CONFIG: setup.configPath } });
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([NOTHING_MAPPED]);
    expect(ran.err).toEqual([]);
    expect(ran.created).toEqual([]);
    expect(existsSync(setup.storePath)).toBe(false);
  });

  it("also when the secrets are missing and the records file holds records", async () => {
    const setup = setUp();
    unmapAll(setup);
    for (const name of ["actual-budget", "actual-key", "store-path", "store-key"])
      putSecret(setup, name, "");
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([NOTHING_MAPPED]);
  });
});

describe("PC4 a config error gives 1 with the lines of formatConfigIssues", () => {
  it("FINANCE_CONFIG unset", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { env: { FINANCE_SECRETS_DIR: setup.secretsDir } });
    expectRefused(ran, ["FINANCE_CONFIG is not set"]);
  });

  it("an invalid config: one stderr line per line of formatConfigIssues", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      const actual = doc.actual as Record<string, unknown>;
      actual.max_deletes_per_account = -1;
      actual.step_timeout_ms = 0;
    });
    const loaded = loadConfig(setup.configPath);
    if (loaded.ok) throw new Error("the test's config should be invalid");
    const lines = formatConfigIssues(loaded.error).split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expectRefused(await runCommand(setup), lines);
  });

  it("the config comes before the records file: an invalid config and a missing records file give the config lines", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      env: { FINANCE_SECRETS_DIR: setup.secretsDir },
      args: ["--records", join(setup.base, "none.json")],
    });
    expectRefused(ran, ["FINANCE_CONFIG is not set"]);
  });
});

describe("PC4 each missing secret gives 1 with the text of formatSecretError", () => {
  it("FINANCE_SECRETS_DIR unset", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, { env: { FINANCE_CONFIG: setup.configPath } });
    expectRefused(ran, [formatSecretError({ kind: "not-configured" })]);
  });

  for (const name of ["actual-budget", "actual-key", "store-path", "store-key"]) {
    it(`the secret ${name} missing`, async () => {
      const setup = setUp();
      rmSync(join(setup.secretsDir, name));
      expectRefused(await runCommand(setup), [missing(name)]);
      expect(existsSync(setup.storePath)).toBe(false);
    });
  }

  it("the secret actual-password missing when encryption_password_ref is configured", async () => {
    const setup = setUp();
    usePassword(setup);
    rmSync(join(setup.secretsDir, "actual-password"));
    expectRefused(await runCommand(setup), [missing("actual-password")]);
  });

  it("no password secret is read when encryption_password_ref is absent", async () => {
    const setup = setUp();
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
  });

  it("the secrets are read in the order budget, API key, password, store path, store key", async () => {
    const order = ["actual-budget", "actual-key", "actual-password", "store-path", "store-key"];
    for (const [i, name] of order.entries()) {
      const setup = setUp();
      usePassword(setup);
      for (const later of order.slice(i)) rmSync(join(setup.secretsDir, later));
      expectRefused(await runCommand(setup), [missing(name)]);
    }
  });

  it("a store key of the wrong length gives invalid-key", async () => {
    const setup = setUp();
    putSecret(setup, "store-key", `${"7".repeat(62)}\n`);
    expectRefused(await runCommand(setup), [
      formatSecretError({ kind: "invalid-key", name: "store-key" }),
    ]);
  });

  it("a store path that is not absolute gives invalid-path", async () => {
    const setup = setUp();
    putSecret(setup, "store-path", "store/app.db\n");
    expectRefused(await runCommand(setup), [
      formatSecretError({ kind: "invalid-path", name: "store-path" }),
    ]);
  });
});

describe("PC4 the store", () => {
  it("a wrong store key gives store: wrong-key", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", ["r1"]);
    const before = rowsOf(setup);
    putSecret(setup, "store-key", `${"8".repeat(64)}\n`);
    expectRefused(await runCommand(setup), ["store: wrong-key"]);
    expect(rowsOf(setup)).toEqual(before);
  });

  it("a store that cannot be opened gives store: open-failed", async () => {
    const setup = setUp();
    putSecret(setup, "store-path", `${setup.repoDir}\n`);
    expectRefused(await runCommand(setup), ["store: open-failed"]);
  });

  it("a failing pushedLists.get gives store: pushed lists: storage", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", ["r1"]);
    putListRow(setup.storePath, "acc-002", Buffer.from("not a sealed blob, synthetic bytes"));
    const before = rowsOf(setup);
    expectRefused(await runCommand(setup), ["store: pushed lists: storage"]);
    expect(rowsOf(setup)).toEqual(before);
  });

  it("an unreadable list of an account that is not mapped is not read", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", []);
    putListRow(setup.storePath, "acc-003", Buffer.from("not a sealed blob, synthetic bytes"));
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
  });
});
