// T061 push command: the records file (src/push-command/SPEC.md § Records file, § Messages; acceptance
// criterion PC3). Each rule gives 1 with its message and makes no client; a file of exactly
// MAX_RECORDS_FILE_BYTES is accepted; dates and repeated ids are left to planPush, so their account is
// invalid. No message repeats a value from the file.
import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json, JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  MARK,
  MAX_RECORDS_FILE_BYTES,
  PREFIX,
  type Ran,
  rec,
  recordsDoc,
  recordsF,
  runCommand,
  SERVER_VERSION,
  setUp,
  type Setup,
  writeRecordsFile,
} from "../../tests/helpers/push-command.js";

afterEach(removeTempDirs);

const SLOW = 30_000;

/** Refused with exactly `message`; no client, nothing on stdout, no marker from the file. */
function expectRefused(ran: Ran, message: string): void {
  expect(ran.code).toBe(1);
  expect(ran.err).toEqual([`${PREFIX}${message}`]);
  expect(ran.out).toEqual([]);
  expect(ran.created).toEqual([]);
  for (const line of ran.err)
    for (const m of [MARK.record, MARK.description, MARK.path]) expect(line).not.toContain(m);
}

const run = async (content: Json | { readonly text: string }): Promise<Ran> => {
  const setup = setUp();
  writeRecordsFile(setup, content);
  return runCommand(setup);
};

/** A good record followed by `bad` at position 1. */
const withBad = (bad: Json): JsonObject =>
  recordsDoc([rec({ description: `ok ${MARK.description}` }), bad]);

/** rec() without one key. */
function without(key: string): JsonObject {
  const r: JsonObject = { ...rec(), id: `r2-${MARK.record}` };
  return Object.fromEntries(Object.entries(r).filter(([k]) => k !== key));
}

/** A records file of exactly `bytes` bytes holding F, padded with spaces. */
function paddedF(setup: Setup, bytes: number): void {
  const text = JSON.stringify(recordsF());
  writeFileSync(setup.recordsPath, text + " ".repeat(bytes - Buffer.byteLength(text)));
}

describe("PC3 rule 1: the file can be read", () => {
  it("a missing file gives records file: missing", async () => {
    const setup = setUp();
    const ran = await runCommand(setup, {
      args: ["--records", join(setup.base, `${MARK.path}.json`)],
    });
    expectRefused(ran, "records file: missing");
  });

  it("a symbolic link to a valid records file gives records file: unreadable", async () => {
    const setup = setUp();
    const link = join(setup.base, "link.json");
    symlinkSync(setup.recordsPath, link);
    expectRefused(
      await runCommand(setup, { args: ["--records", link] }),
      "records file: unreadable",
    );
  });

  it("a directory gives records file: unreadable", async () => {
    const setup = setUp();
    expectRefused(
      await runCommand(setup, { args: ["--records", setup.repoDir] }),
      "records file: unreadable",
    );
  });

  it(
    "a file of MAX_RECORDS_FILE_BYTES + 1 bytes gives records file: unreadable",
    async () => {
      const setup = setUp();
      paddedF(setup, MAX_RECORDS_FILE_BYTES + 1);
      expectRefused(await runCommand(setup), "records file: unreadable");
    },
    SLOW,
  );

  it(
    "a file of exactly MAX_RECORDS_FILE_BYTES with a valid form is accepted",
    async () => {
      const setup = setUp();
      paddedF(setup, MAX_RECORDS_FILE_BYTES);
      const ran = await runCommand(setup);
      expect(ran.code).toBe(0);
      expect(ran.created).toHaveLength(1);
      expect(ran.out[1]).toBe(
        "acc-001: done, created 1, updated 0, deleted 0, kept 0, differences 0",
      );
    },
    SLOW,
  );

  it("the text { gives records file: invalid-json", async () => {
    expectRefused(await run({ text: "{" }), "records file: invalid-json");
  });

  it("an empty file gives records file: invalid-json", async () => {
    expectRefused(await run({ text: "" }), "records file: invalid-json");
  });

  it("a leading byte order mark is dropped", async () => {
    const ran = await run({ text: `\uFEFF${JSON.stringify(recordsF())}` });
    expect(ran.code).toBe(0);
    expect(ran.created).toHaveLength(1);
  });
});

describe("PC3 rule 2: an object with exactly _synthetic and records, records an array", () => {
  const message = "records file: expected an object with _synthetic and records";
  const cases: readonly [string, Json][] = [
    ["a top-level list", [rec()]],
    ["an extra top-level key", { ...recordsF(), extra: MARK.record }],
    ["no records key", { _synthetic: true }],
    ["no _synthetic key", { records: [rec()] }],
    ["records that is an object", { _synthetic: true, records: { 0: rec() } }],
    ["records that is null", { _synthetic: true, records: null }],
    ["a top-level string", MARK.record],
    ["top-level null", null],
  ];
  for (const [what, content] of cases)
    it(what, async () => {
      expectRefused(await run(content), message);
    });

  it("rule 2 comes before rule 3: an extra key and _synthetic false give the rule 2 message", async () => {
    expectRefused(await run({ _synthetic: false, records: [], extra: 1 }), message);
  });
});

describe("PC3 rule 3: _synthetic is exactly true", () => {
  const message = "records file: not marked as synthetic";
  const cases: readonly [string, Json][] = [
    ["false", false],
    ['the string "true"', "true"],
    ["1", 1],
    ["null", null],
  ];
  for (const [what, value] of cases)
    it(`_synthetic ${what}`, async () => {
      expectRefused(await run({ ...recordsF(), _synthetic: value }), message);
    });

  it("rule 3 comes before rule 4: _synthetic false and a record of the wrong form give the rule 3 message", async () => {
    expectRefused(await run({ _synthetic: false, records: [{ id: 1 }] }), message);
  });
});

describe("PC3 rule 4: each record has exactly the seven keys of PushRecord, with the right types", () => {
  const message = "records file: record 1 has the wrong form";
  const cases: readonly [string, Json][] = [
    ["a record without description", without("description")],
    ["a record without id", without("id")],
    ["a record without bookingDate", without("bookingDate")],
    ["a record with an extra key", { ...rec(), id: `r2-${MARK.record}`, note: MARK.description }],
    ["an amount of 0.5", rec({ id: "r2", amount: 0.5 })],
    ["an amount that is a string", rec({ id: "r2", amount: "-12000" })],
    ["an amount above the safe integers", rec({ id: "r2", amount: 2 ** 53 })],
    ['a status of "settled"', rec({ id: "r2", status: "settled" })],
    ["an empty id", rec({ id: "" })],
    ["an id that is a number", rec({ id: 2 })],
    ["an accountId that is a number", rec({ id: "r2", accountId: 1 })],
    ["a bookingDate that is a number", rec({ id: "r2", bookingDate: 20_260_312 })],
    ["a transactionDate of null", rec({ id: "r2", transactionDate: null })],
    ["a description of null", rec({ id: "r2", description: null })],
    ["a record that is a list", ["r2", "acc-001"]],
    ["a record that is null", null],
  ];
  for (const [what, bad] of cases)
    it(`${what} gives the message with its position in records`, async () => {
      expectRefused(await run(withBad(bad)), message);
    });

  it("the position counts from 0: a bad first record gives record 0", async () => {
    expectRefused(
      await run(recordsDoc([rec({ amount: 0.5 }), rec({ id: "r2" })])),
      "records file: record 0 has the wrong form",
    );
  });

  it("rule 4 comes before rule 5: a bad record after one for an unknown account gives the rule 4 message", async () => {
    expectRefused(
      await run(recordsDoc([rec({ accountId: "acc-009" }), rec({ id: "r2", amount: 0.5 })])),
      "records file: record 1 has the wrong form",
    );
  });

  it("a pending record with bookingDate null and an empty description is of the right form", async () => {
    const ran = await run(
      recordsDoc([rec({ status: "pending", bookingDate: null, description: "" })]),
    );
    expect(ran.code).toBe(0);
  });
});

describe("PC3 rule 5: each record's accountId is a configured account", () => {
  it("a record for an account that is not configured gives its position", async () => {
    expectRefused(
      await run(withBad(rec({ id: `r2-${MARK.record}`, accountId: "acc-009" }))),
      "records file: record 1 belongs to no configured account",
    );
  });

  it("an accountId that differs only in case is not configured", async () => {
    expectRefused(
      await run(recordsDoc([rec({ accountId: "ACC-001" })])),
      "records file: record 0 belongs to no configured account",
    );
  });

  it("records of an account that is configured but not mapped are accepted and not pushed", async () => {
    const ran = await run(recordsDoc([rec(), rec({ id: "r9", accountId: "acc-003" })]));
    expect(ran.code).toBe(0);
    expect(ran.out).toContain("acc-003: not pushed, unmapped");
    expect(ran.trace.filter((t) => t.startsWith("create"))).toEqual(["create act-001 r1"]);
  });

  it("an empty records list is accepted", async () => {
    const ran = await run(recordsDoc([]));
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual([
      SERVER_VERSION,
      "acc-001: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-002: done, created 0, updated 0, deleted 0, kept 0, differences 0",
      "acc-003: not pushed, unmapped",
    ]);
  });
});

describe("PC3 dates and repeated ids are not checked here; their account is invalid", () => {
  it("a record with the date 2026-02-30 is accepted and gives invalid-date for its account at its file position", async () => {
    const ran = await run(
      recordsDoc([
        rec({ id: "r5", accountId: "acc-002" }),
        rec({ transactionDate: "2026-02-30", status: "pending", bookingDate: null }),
      ]),
    );
    expect(ran.code).toBe(2);
    expect(ran.created).toHaveLength(1);
    expect(ran.out).toContain("acc-001: invalid, invalid-date, record 1");
    expect(ran.out).toContain(
      "acc-002: done, created 1, updated 0, deleted 0, kept 0, differences 0",
    );
  });

  it("two records with the same id are accepted and give duplicate-record at the later one's file position", async () => {
    const ran = await run(
      recordsDoc([rec(), rec({ id: "r7", accountId: "acc-002" }), rec({ amount: -500 })]),
    );
    expect(ran.code).toBe(2);
    expect(ran.out).toContain("acc-001: invalid, duplicate-record, record 2");
  });
});
