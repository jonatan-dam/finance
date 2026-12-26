// T061 push command: exit codes, stop signals and failures (src/push-command/SPEC.md § Exit codes, § Stop
// signal during the run, § Failures; acceptance criteria PC7, PC9 and PC10). The setup is that of the
// Synthetic examples; a failed save is caused by a trigger that the test adds to the store's database.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failAt, type Fake } from "../../tests/helpers/actual-run.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { entry } from "../../tests/helpers/actual-sync.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accountsIn,
  CLOSE_FAILED,
  fakeFor,
  holdCall,
  PREFIX,
  type Ran,
  rec,
  recordsDoc,
  rowsOf,
  runCommand,
  savedList,
  saveList,
  SERVER_VERSION,
  setUp,
  type Setup,
  signal,
  STOPPED,
  STOPPED_BEFORE,
  UNEXPECTED,
  writeConfig,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withRaw } from "../../tests/helpers/scenarios.js";

afterEach(removeTempDirs);

/** Whenever the fake's open was called, close was called before the command resolved, and only close after it. */
function expectClosedIfOpened(ran: Ran): void {
  if (!ran.trace.includes("open")) return;
  const first = ran.trace.indexOf("close");
  expect(first, "close after open").toBeGreaterThan(0);
  expect(ran.trace.slice(first).every((t) => t === "close")).toBe(true);
}

/** Makes every save of `accountId` fail inside SQLite, through triggers on pushed_lists. */
async function failSavesOf(setup: Setup, accountId: string): Promise<void> {
  await saveList(setup, "acc-003", "act-777", []);
  withRaw(setup.storePath, (db) => {
    for (const event of ["INSERT", "UPDATE"])
      db.exec(
        `CREATE TRIGGER fail_${event.toLowerCase()} BEFORE ${event} ON pushed_lists ` +
          `WHEN NEW.account_id = '${accountId}' BEGIN SELECT RAISE(ABORT, 'synthetic'); END;`,
      );
  });
}

describe("PC9 the exit code follows § Exit codes", () => {
  const cases: readonly {
    readonly what: string;
    readonly code: 0 | 2;
    readonly prepare?: (setup: Setup) => void | Promise<void>;
    readonly fake?: (setup: Setup) => Fake;
    readonly args?: (setup: Setup) => string[];
    readonly line?: string;
  }[] = [
    {
      what: "all done",
      code: 0,
      line: "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    },
    {
      what: "all planned",
      code: 0,
      args: (s) => ["--preview", "--records", s.recordsPath],
      line: "acc-001: planned, create 1, update 0, delete 0, kept 0",
    },
    {
      what: "a stop at sync",
      code: 2,
      fake: (s) => fakeFor(s, { fault: failAt("sync", "unreachable") }),
      line: "acc-001: not done",
    },
    {
      what: "a closeError",
      code: 2,
      fake: (s) => fakeFor(s, { fault: failAt("close", "cleanup-failed") }),
      line: "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    },
    {
      what: "invalid",
      code: 2,
      prepare: (s) => {
        writeRecordsFile(s, recordsDoc([rec({ bookingDate: null })]));
      },
      line: "acc-001: invalid, missing-booking-date, record 0",
    },
    {
      what: "too-many-deletes",
      code: 2,
      prepare: async (s) => {
        writeConfig(s, (doc) => {
          (doc.actual as Record<string, unknown>).max_deletes_per_account = 0;
        });
        writeRecordsFile(s, recordsDoc([rec({ id: "r5", status: "vanished" })]));
        await saveList(s, "acc-001", "act-001", ["r5"]);
      },
      fake: (s) =>
        fakeFor(s, {
          entries: { "act-001": [entry({ actualId: "e5", importedId: "r5" })], "act-002": [] },
        }),
      line: "acc-001: too many deletes, delete 1, limit 0",
    },
    {
      what: "an issue not-found alone",
      code: 2,
      prepare: (s) => {
        writeConfig(s, (doc) => {
          const first = accountsIn(doc)[0];
          if (first !== undefined)
            first.actual = { account_id: "act-404", start_date: "2026-03-01" };
        });
      },
      line: "acc-001: not pushed, not-found",
    },
    {
      what: "an issue closed alone",
      code: 2,
      fake: (s) => fakeFor(s, { closed: ["act-001"] }),
      line: "acc-001: not pushed, closed",
    },
    {
      what: "an issue unmapped beside a done account",
      code: 0,
      line: "acc-003: not pushed, unmapped",
    },
  ];

  for (const c of cases) {
    it(`${c.what}: ${String(c.code)}`, async () => {
      const setup = setUp();
      await c.prepare?.(setup);
      const ran = await runCommand(setup, {
        ...(c.fake === undefined ? {} : { fake: c.fake(setup) }),
        ...(c.args === undefined ? {} : { args: c.args(setup) }),
      });
      expect(ran.code).toBe(c.code);
      if (c.line !== undefined) expect(ran.out).toContain(c.line);
      expect(ran.created).toHaveLength(1);
      expectClosedIfOpened(ran);
    });
  }

  it("a closeError is reported on stderr", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      fake: fakeFor(setup, { fault: failAt("close", "cleanup-failed") }),
    });
    expect(ran.err).toContain(CLOSE_FAILED("cleanup-failed"));
  });

  it("a failed save: 2, reported for that account, and the other saves still happen", async () => {
    const setup = setUp();
    await failSavesOf(setup, "acc-001");
    const ran = await runCommand(setup);
    expect(ran.code).toBe(2);
    expect(ran.err).toContain(`${PREFIX}acc-001: pushed list not saved: storage`);
    expect(ran.out).toContain(
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    );
    expect(rowsOf(setup).map((r) => r.split("=")[0])).toEqual(["acc-002", "acc-003"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });

  it("a failed save of the first account does not stop the save of the second", async () => {
    const setup = setUp();
    await failSavesOf(setup, "acc-001");
    writeRecordsFile(setup, recordsDoc([rec(), rec({ id: "r2", accountId: "acc-002" })]));
    const ran = await runCommand(setup);
    expect(ran.code).toBe(2);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual(["r2"]);
  });

  it("a signal during the run: 2 (C5)", async () => {
    const setup = setUp();
    const fake = fakeFor(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "entries act-002", fire);
    const ran = await runCommand(setup, { fake, client: held.client, stopped });
    expect(ran.code).toBe(2);
    expectClosedIfOpened(ran);
  });
});

describe("PC7 a stop signal", () => {
  for (const [start, nth] of [
    ["entries act-002", 1],
    ["sync", 1],
    ["open", 1],
    ["create act-001", 1],
    ["entries act-001", 2],
  ] as const) {
    it(`while ${start} (call ${String(nth)}) waits: close is called before that call answers, and the result is 2`, async () => {
      const setup = setUp();
      const fake = fakeFor(setup);
      const { stopped, fire } = signal();
      const held = holdCall(fake, start, fire, nth);
      const ran = await runCommand(setup, { fake, client: held.client, stopped });
      expect(ran.code).toBe(2);
      expect(held.events[0]).toBe("close");
      expect(held.events).toContain(`answer ${start}`);
      expect(held.events.filter((e) => e === "close").length).toBeLessThanOrEqual(2);
      expect(ran.err).toContain(STOPPED);
      expectClosedIfOpened(ran);
    });
  }

  it("accounts that were done before the signal are saved; the account in progress and later ones are not", async () => {
    const setup = setUp();
    writeRecordsFile(setup, recordsDoc([rec(), rec({ id: "r2", accountId: "acc-002" })]));
    const fake = fakeFor(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "create act-002", fire);
    const ran = await runCommand(setup, { fake, client: held.client, stopped });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      "acc-002: not done",
      "acc-003: not pushed, unmapped",
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(rowsOf(setup).map((r) => r.split("=")[0])).toEqual(["acc-001"]);
  });

  it("a signal during the first account saves nothing", async () => {
    const setup = setUp();
    const fake = fakeFor(setup);
    const { stopped, fire } = signal();
    const held = holdCall(fake, "sync", fire);
    const ran = await runCommand(setup, { fake, client: held.client, stopped });
    expect(ran.code).toBe(2);
    expect(rowsOf(setup)).toEqual([]);
  });

  it("stopped resolved before step 8: 1 with stopped by a signal before the run; no client, no list changed", async () => {
    const setup = setUp();
    await saveList(setup, "acc-001", "act-001", ["r0"]);
    const before = rowsOf(setup);
    const ran = await runCommand(setup, { stopped: Promise.resolve() });
    expect(ran.code).toBe(1);
    expect(ran.created).toEqual([]);
    expect(ran.trace).toEqual([]);
    expect(ran.out).toEqual([]);
    expect(ran.err).toEqual([STOPPED_BEFORE]);
    expect(rowsOf(setup)).toEqual(before);
  });

  it("a signal after the last client call changes nothing but the line and the exit code 2", async () => {
    const setup = setUp();
    const { stopped, fire } = signal();
    const ran = await runCommand(setup, {
      stopped,
      err: (line) => {
        if (line === `${PREFIX}call close, account -, count -, error -`) fire();
      },
    });
    expect(ran.code).toBe(2);
    expect(ran.err).toContain(STOPPED);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
    expect(await savedList(setup, "acc-002", "act-002")).toEqual([]);
  });
});

describe("PC10 runPushCommand never rejects", () => {
  it("when createClient throws, the result is 1 with unexpected error", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      createClient: () => {
        throw new Error("synthetic failure");
      },
    });
    expect(ran.code).toBe(1);
    expect(ran.err).toEqual([UNEXPECTED]);
    expect(ran.out).toEqual([]);
    expect(rowsOf(setup)).toEqual([]);
  });

  for (const how of ["throw", "reject"] as const) {
    for (const at of ["open", "entries act-001", "create", "sync", "close"]) {
      it(`when the fake's ${at} call ${how}s, the command resolves with 2, and close was called`, async () => {
        const setup = setUp();
        const ran = await runCommand(setup, { fake: fakeFor(setup, { fault: failAt(at, how) }) });
        expect(ran.code).toBe(2);
        expectClosedIfOpened(ran);
        expect(ran.trace).toContain("close");
      });
    }
  }

  it("when out and err throw on every line, the command resolves as without them (C1: 0, lists saved)", async () => {
    const setup = setUp();
    const thrower = () => {
      throw new Error("synthetic output failure");
    };
    const ran = await runCommand(setup, { out: thrower, err: thrower });
    expect(ran.code).toBe(0);
    expect(ran.out).toHaveLength(4);
    expectClosedIfOpened(ran);
    expect(await savedList(setup, "acc-001", "act-001")).toEqual(["r1"]);
  });

  it("when out and err throw on every line, a refusal still resolves with 1", async () => {
    const setup = setUp();
    const thrower = () => {
      throw new Error("synthetic output failure");
    };
    const ran = await runCommand(setup, { args: ["--records"], out: thrower, err: thrower });
    expect(ran.code).toBe(1);
  });

  it("when out and err throw and a call fails, the command resolves with 2 and close was called", async () => {
    const setup = setUp();
    const thrower = () => {
      throw new Error("synthetic output failure");
    };
    const ran = await runCommand(setup, {
      out: thrower,
      err: thrower,
      fake: fakeFor(setup, { fault: failAt("sync", "unreachable") }),
    });
    expect(ran.code).toBe(2);
    expectClosedIfOpened(ran);
  });
});
