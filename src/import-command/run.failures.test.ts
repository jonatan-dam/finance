// T080 import command: stop signals and exceptions (src/import-command/SPEC.md § Stop signal, § Failures; criterion
// IC11). After every command, `command` checks that the process has no open file of the store. N9, a signal during
// the first request, is in run.examples.test.ts.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { CREDENTIALS, withoutRoute } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CALLS,
  command,
  done,
  type Edit,
  N1,
  NO_ACCOUNT,
  type Over,
  skipped,
  syncOf,
  UNEXPECTED,
  withBankA,
  world,
} from "../../tests/helpers/import-command.js";

afterEach(removeTempDirs);

const fail = (): never => {
  throw new Error("synthetic failure");
};
const BOTH_UNEXPECTED = ["acc-003", "acc-004"].map(
  (id) => `${id}: fetched, transactions unexpected, balance unexpected`,
);

describe("IC11 a stop signal", () => {
  it("that comes after the store was opened, but before step 8, gives 1 and no request", async () => {
    const w = await world();
    const ran = await command(w, at("06:05"), { stopped: () => true });
    expect(ran).toMatchObject({ code: 1, err: ["stopped by a signal before the run"] });
  });

  it("during the last account changes neither the lines nor the code", async () => {
    const w = await world();
    let signal = false;
    w.agg.on = (uid) => {
      signal ||= uid === "uid-4";
      return undefined;
    };
    const ran = await command(w, at("06:05"), { stopped: () => signal });
    expect(signal).toBe(true);
    expect(ran).toMatchObject({ code: 0, out: N1, err: [...CALLS, ...CALLS] });
  });

  it("is told after the last line of the run, once for all accounts that were stopped", async () => {
    const w = await world({ config: [withBankA] });
    let asked = 0;
    // Step 8 asks once; from the first account on the answer is yes.
    const ran = await command(w, at("06:05"), { stopped: () => ++asked > 1 });
    expect(ran).toMatchObject({
      code: 2,
      out: [
        skipped("acc-001", "stopped"),
        skipped("acc-003", "stopped"),
        skipped("acc-004", "stopped"),
      ],
      err: ["bank-a: adapters.sb1 is not set", "stopped by a signal"],
      requests: [],
    });
    const lines = ran.steps.flatMap((s) => ("line" in s ? [s.line] : []));
    expect(lines.indexOf("stopped by a signal")).toBeGreaterThan(
      lines.indexOf(skipped("acc-004", "stopped")),
    );
  });
});

describe("IC11 out and err that throw on every line change nothing", () => {
  it("in a command that imports", async () => {
    const ran = await command(await world(), at("06:05"), { deaf: true });
    expect(ran).toMatchObject({ code: 0, out: N1, err: [...CALLS, ...CALLS] });
  });

  it("in a refusal, in a command with only an SB1 bank without settings and in one without an account", async () => {
    expect(await command(await world(), at("06:05"), { deaf: true, args: ["x"] })).toMatchObject({
      code: 1,
      err: ["the command takes no arguments"],
    });
    const onlySb1 = await world({ consents: [], config: [withBankA, withoutRoute] });
    expect(await command(onlySb1, at("06:05"), { deaf: true })).toMatchObject({
      code: 2,
      out: [skipped("acc-001", "bank-problem")],
      err: ["bank-a: adapters.sb1 is not set"],
    });
    const none: Edit = (doc) => (doc.accounts = []);
    const empty = await world({ consents: [], config: [none] });
    expect(await command(empty, at("06:05"), { deaf: true })).toMatchObject({
      code: 0,
      out: [NO_ACCOUNT],
    });
  });

  it("in a command with a problem of the bank", async () => {
    const w = await world();
    rmSync(join(w.setup.secretsDir, CREDENTIALS));
    expect(await command(w, at("06:05"), { deaf: true })).toMatchObject({
      code: 2,
      out: [skipped("acc-003", "bank-problem"), skipped("acc-004", "bank-problem")],
      err: ["bank-b: the credentials cannot be used: missing"],
    });
  });
});

describe("IC11 exceptions of the injected parts", () => {
  it("http that rejects, or throws at once: unexpected for both parts, and 2", async () => {
    for (const http of [() => Promise.reject(new Error("synthetic failure")), fail]) {
      const ran = await command(await world(), at("06:05"), { http });
      expect(ran.code).toBe(2);
      expect(ran.out).toEqual(BOTH_UNEXPECTED);
      expect(ran.err).not.toContain(UNEXPECTED);
    }
  });

  it.each<[string, Over]>([
    ["now", { now: fail }],
    ["stopped", { stopped: fail }],
  ])("%s that throws at its first call: 1 and unexpected error", async (_name, over) => {
    const ran = await command(await world(), at("06:05"), over);
    expect(ran).toMatchObject({ code: 1, out: [], err: [UNEXPECTED], requests: [] });
  });

  it("now that throws after the first account was fetched: clock for the next one, and 2", async () => {
    const w = await world();
    let broken = false;
    w.agg.on = (_uid, part) => {
      broken = part === "balances";
      return undefined;
    };
    const now = () => (broken ? fail() : at("06:05"));
    expect(await command(w, at("06:05"), { now })).toMatchObject({
      code: 2,
      out: [done("acc-003", 1), skipped("acc-004", "clock")],
      err: CALLS,
    });
  });

  it("stopped that throws during the run counts as a stop signal", async () => {
    let asked = 0;
    const stopped = () => (++asked > 2 ? fail() : false);
    expect(await command(await world(), at("06:05"), { stopped })).toMatchObject({
      code: 2,
      out: [done("acc-003", 1), skipped("acc-004", "stopped")],
      err: [...CALLS, "stopped by a signal"],
    });
  });
});

describe("IC11 a refusal from step 7 on, after a line about a bank", () => {
  it.each<[string, Edit[], Over, string]>([
    ["a stop signal", [], { stopped: () => true }, "stopped by a signal before the run"],
    [
      "a daily limit above the fact",
      [syncOf({ max_fetches_per_day: 5 })],
      {},
      "sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day",
    ],
    [
      "too many sync times",
      [syncOf({ max_fetches_per_day: 1 })],
      {},
      "sync.times has 2 times, but the daily limit is 1",
    ],
    ["a clock that throws", [], { now: fail }, UNEXPECTED],
  ])("%s: both lines, 1, and the store is closed", async (_name, config, over, message) => {
    const w = await world({ config });
    rmSync(join(w.setup.secretsDir, CREDENTIALS));
    const ran = await command(w, at("06:05"), over);
    expect(ran).toMatchObject({
      code: 1,
      out: [],
      err: ["bank-b: the credentials cannot be used: missing", message],
    });
  });
});

describe("the environment", () => {
  it("only FINANCE_CONFIG and FINANCE_SECRETS_DIR are read from env", async () => {
    const w = await world();
    const read = new Set<string | symbol>();
    const env = new Proxy(w.setup.env, {
      get: (target, name) => {
        read.add(name);
        return typeof name === "string" ? target[name] : undefined;
      },
    });
    expect((await command(w, at("06:05"), { env })).code).toBe(0);
    expect([...read].sort()).toEqual(["FINANCE_CONFIG", "FINANCE_SECRETS_DIR"]);
  });
});
