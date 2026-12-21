// T061 push command: what goes into the client and the run, and what is saved after it
// (src/push-command/SPEC.md § Order of a command steps 7 and 9 to 11; acceptance criteria PC5 and PC6).
// `runPush` of src/actual-sync is wrapped in a spy that calls the real function, so the test sees its
// arguments and its result.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { isWriteOrSync } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs, tempDir } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  continued,
  rec,
  recordsDoc,
  rowsOf,
  runCommand,
  savedList,
  saveList,
  setUp,
  type Setup,
  usePassword,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";
import type { PushRun } from "../actual-sync/index.js";
import { runPush } from "../actual-sync/index.js";
import { loadConfig } from "../config/index.js";

vi.mock("../actual-sync/index.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../actual-sync/index.js")>();
  return { ...original, runPush: vi.fn(original.runPush) };
});

const runPushSpy = vi.mocked(runPush);

beforeEach(() => {
  runPushSpy.mockClear();
});
afterEach(removeTempDirs);

/** The accounts of the config file, as loadConfig gives them. */
function configuredAccounts(setup: Setup) {
  const loaded = loadConfig(setup.configPath);
  if (!loaded.ok) throw new Error("the test's config should be valid");
  return loaded.value.accounts;
}

/** The arguments of the only runPush call. */
function onlyRun() {
  expect(runPushSpy).toHaveBeenCalledTimes(1);
  const call = runPushSpy.mock.calls[0];
  if (call === undefined) throw new Error("runPush was not called");
  return call;
}

/** The result of the only runPush call. */
async function onlyResult(): Promise<PushRun> {
  const result = runPushSpy.mock.results[0];
  if (result?.type !== "return") throw new Error("runPush did not return");
  return result.value;
}

/** Records in an order that interleaves the accounts. */
const MIXED = [
  rec({ id: "r4", accountId: "acc-002" }),
  rec({ id: "r2" }),
  rec({ id: "r9", accountId: "acc-003" }),
  rec({ id: "r1", amount: -500 }),
  rec({ id: "r3", accountId: "acc-002", status: "pending", bookingDate: null }),
];

describe("PC5 createClient gets exactly the options of § Order of a command", () => {
  it("without encryption_password_ref: encryptionPassword is null", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      (doc.actual as Record<string, unknown>).step_timeout_ms = 12_345;
    });
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.created).toStrictEqual([
      {
        serverUrl: "https://actual.example",
        budgetId: "synthetic-budget",
        apiKey: "synthetic-key",
        encryptionPassword: null,
        workDir: setup.workDir,
        repoDir: setup.repoDir,
        stepTimeoutMs: 12_345,
      },
    ]);
  });

  it("with encryption_password_ref: encryptionPassword is the secret, without its line break", async () => {
    const setup = setUp();
    usePassword(setup);
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.created).toStrictEqual([
      {
        serverUrl: "https://actual.example",
        budgetId: "synthetic-budget",
        apiKey: "synthetic-key",
        encryptionPassword: "synthetic-password",
        workDir: setup.workDir,
        repoDir: setup.repoDir,
        stepTimeoutMs: 60_000,
      },
    ]);
  });

  it("repoDir is io.repoDir", async () => {
    const setup = setUp();
    const otherRepo = tempDir("other-repo-");
    const ran = await runCommand(setup, { repoDir: otherRepo });
    expect(ran.created[0]?.repoDir).toBe(otherRepo);
  });
});

describe("PC5 runPush gets every configured account in config order, with its records and saved list", () => {
  it("records in file order per account, saved lists, [] without actual; mode push and maxDeletes from the config", async () => {
    const setup = setUp();
    writeConfig(setup, (doc) => {
      (doc.actual as Record<string, unknown>).max_deletes_per_account = 7;
    });
    writeRecordsFile(setup, recordsDoc(MIXED));
    await saveList(setup, "acc-001", "act-001", ["r0", "r1"]);
    await saveList(setup, "acc-002", "act-002", ["r4"]);
    await saveList(setup, "acc-003", "act-777", ["r9"]);
    const ran = await runCommand(setup);
    expect(ran.created).toHaveLength(1);
    const [client, accounts, options, log] = onlyRun();
    expect(client).toBe(ran.fake.client);
    const positions: Record<string, number[]> = {
      "acc-001": [1, 3],
      "acc-002": [0, 4],
      "acc-003": [2],
    };
    const saved: Record<string, string[]> = {
      "acc-001": ["r0", "r1"],
      "acc-002": ["r4"],
      "acc-003": [],
    };
    const expected = configuredAccounts(setup).map((config) => ({
      config,
      records: (positions[config.id] ?? []).map((i) => MIXED[i]),
      pushed: saved[config.id],
    }));
    expect(expected.map((a) => a.config.id)).toEqual(["acc-001", "acc-002", "acc-003"]);
    expect(accounts).toStrictEqual(expected);
    expect(options).toStrictEqual({ mode: "push", maxDeletes: 7 });
    expect(typeof log).toBe("function");
  });

  it("mode preview with --preview", async () => {
    const setup = setUp();
    await runCommand(setup, { args: ["--preview", "--records", setup.recordsPath] });
    const [, , options] = onlyRun();
    expect(options).toStrictEqual({ mode: "preview", maxDeletes: 10 });
  });

  it("a list saved for another Actual account id is passed as []", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-009", ["r1"]);
    await runCommand(setup);
    const [, accounts] = onlyRun();
    expect(accounts.map((a) => a.pushed)).toEqual([[], [], []]);
  });

  it("an account without records gets an empty records list", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc([]));
    await runCommand(setup);
    const [, accounts] = onlyRun();
    expect(accounts.map((a) => [a.config.id, a.records])).toEqual([
      ["acc-001", []],
      ["acc-002", []],
      ["acc-003", []],
    ]);
  });
});

describe("PC6 saving after the run", () => {
  it("in mode push, each done account's pushed is saved under its configured Actual account id", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc(MIXED));
    await saveList(setup, "acc-001", "act-001", ["r0"]);
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    const run = await onlyResult();
    const done = run.accounts.flatMap((a) => (a.status === "done" ? [a] : []));
    expect(done.map((a) => a.accountId)).toEqual(["acc-001", "acc-002"]);
    for (const a of done) {
      const actual = a.accountId === "acc-001" ? "act-001" : "act-002";
      expect(await savedList(setup, a.accountId, actual)).toEqual(a.pushed);
    }
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r0", "r1", "r2"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual(["r3", "r4"]);
  });

  it("the lists of every other account are unchanged: an invalid account and an account without actual", async () => {
    const setup = setUp();
    writeRecordsFile(
      setup,
      recordsDoc([rec({ id: "r4", accountId: "acc-002" }), rec({ id: "r2", bookingDate: null })]),
    );
    await saveList(setup, "acc-001", "act-001", ["r0"]);
    await saveList(setup, "acc-003", "act-777", ["x1"]);
    const before = rowsOf(setup);
    const ran = await runCommand(setup);
    expect(ran.code).toBe(2);
    const after = rowsOf(setup);
    expect(after.filter((r) => !r.startsWith("acc-002="))).toEqual(before);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual(["r4"]);
  });

  it("in mode preview nothing is saved and the fake gets no write or sync call", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc(MIXED));
    await saveList(setup, "acc-001", "act-001", ["r0"]);
    await saveList(setup, "acc-002", "act-002", []);
    const before = rowsOf(setup);
    const ran = await runCommand(setup, { args: ["--preview", "--records", setup.recordsPath] });
    expect(ran.code).toBe(0);
    expect(ran.trace.filter(isWriteOrSync)).toEqual([]);
    expect(rowsOf(setup)).toEqual(before);
  });

  it("a list saved for another Actual account id reads as [] and is replaced after a done run (C9)", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-009", ["r1", "r5"]);
    const ran = await runCommand(setup);
    expect(ran.code).toBe(0);
    expect(ran.trace).toContain("create act-001 r1");
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-001", "act-009")).toEqual([]);
  });

  it("a second command with the same file after C1 makes no create, update, remove or sync call and gives 0", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc(MIXED));
    const first = await runCommand(setup);
    expect(first.code).toBe(0);
    const second = await runCommand(setup, { fake: continued(first.fake) });
    expect(second.code).toBe(0);
    expect(second.trace.filter(isWriteOrSync)).toEqual([]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1", "r2"]);
  });
});
