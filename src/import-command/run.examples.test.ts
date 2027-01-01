// T080 import command: the examples N1 to N12 (src/import-command/SPEC.md § Synthetic examples; criterion IC12, and N9
// for IC11). The whole of stdout and stderr is compared. `command` checks the general rules after every run.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  putSecret,
  reply,
  withBankC,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  callsOf,
  CALLS,
  COFFEE,
  command,
  configure,
  configureFacts,
  done,
  factOf,
  N1,
  PAUSE,
  skipped,
  syncOf,
  UNEXPECTED,
  windowOf,
  withBankA,
  withoutCalls,
  world,
} from "../../tests/helpers/import-command.js";

afterEach(removeTempDirs);

const NOT_DUE = [skipped("acc-003", "not-due"), skipped("acc-004", "not-due")];

describe("IC12 the examples of the SPEC", () => {
  it("N1 first import: both accounts are imported, over the first 90 days", async () => {
    const w = await world();
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(0);
    expect(ran.out).toEqual(N1);
    expect(ran.out[0]).toBe(
      "acc-003: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0, balance saved",
    );
    expect(ran.err).toEqual([...CALLS, ...CALLS]);
    expect(callsOf(ran)).toEqual([
      "uid-3 transactions",
      "uid-3 balances",
      "uid-4 transactions",
      "uid-4 balances",
    ]);
    expect(windowOf(ran.requests[0])).toEqual(["2025-12-10", "2026-03-10"]);
    expect(windowOf(ran.requests[2])).toEqual(["2025-12-10", "2026-03-10"]);
  });

  it("N2 not due: a second command at 06:20 sends nothing and gives 0", async () => {
    const w = await world();
    await command(w, at("06:05"));
    const ran = await command(w, at("06:20"));
    expect(ran).toMatchObject({ code: 0, out: NOT_DUE, err: [], requests: [] });
  });

  it("N3 rate limit: 2 for the command that gets it, then 0 while the account is paused", async () => {
    const w = await world();
    await command(w, at("06:05"));
    w.agg.on = (uid) => (uid === "uid-3" ? reply(429) : undefined);
    const limited = await command(w, at("16:00"));
    expect(limited.code).toBe(2);
    expect(limited.out).toEqual([
      "acc-003: fetched, transactions rate-limited, balance rate-limited",
      done("acc-004"),
    ]);
    expect(withoutCalls(limited.err)).toEqual([]);
    const later = await command(w, at("16:15"));
    expect(later).toMatchObject({
      code: 0,
      out: [skipped("acc-003", "paused"), skipped("acc-004", "not-due")],
      err: [],
      requests: [],
    });
  });

  it("N4 no consent: no request, and 2", async () => {
    const w = await world({ consents: [] });
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 2,
      out: [skipped("acc-003", "no-consent"), skipped("acc-004", "no-consent")],
      err: [],
      requests: [],
    });
  });

  it("N5 consent ended: one request, and the other account of the bank is not asked for", async () => {
    const w = await world();
    w.agg.on = () => reply(401, { error: "EXPIRED_SESSION" });
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      "acc-003: fetched, transactions consent-expired, balance consent-expired",
      skipped("acc-004", "consent-expired"),
    ]);
    expect(ran.requests).toHaveLength(1);
    expect(withoutCalls(ran.err)).toEqual([]);
  });

  it("N6 one bank's credentials: bank-problem for its accounts, and the other bank is imported", async () => {
    const w = await world({ config: [withBankC("after")], consents: ["bank-b", "bank-c"] });
    putSecret(w.setup, CREDENTIALS, "not a key");
    putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      skipped("acc-003", "bank-problem"),
      skipped("acc-004", "bank-problem"),
      done("acc-005"),
    ]);
    expect(ran.err).toEqual([
      "bank-b: the credentials cannot be used: invalid-credentials",
      ...CALLS,
    ]);
  });

  it("N7 an SB1 bank without settings: its account has a problem and comes first, and bank-b is imported", async () => {
    const w = await world({ config: [withBankA] });
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([skipped("acc-001", "bank-problem"), ...N1]);
    expect(ran.err).toEqual(["bank-a: adapters.sb1 is not set", ...CALLS, ...CALLS]);
  });

  it("N8 failed import: shown again as a leftover by the next command, and 2 both times", async () => {
    const w = await world();
    w.agg.items["uid-3"] = [
      { ...COFFEE, transaction_amount: { currency: "EUR", amount: "45.00" } },
    ];
    const first = await command(w, at("06:05"));
    expect(first.code).toBe(2);
    expect(first.out).toEqual([
      "acc-003: fetched, transactions ok, balance ok; import: transactions failed unsupported-currency, balance saved",
      done("acc-004"),
    ]);
    expect(withoutCalls(first.err)).toEqual([]);
    expect(await command(w, at("06:20"))).toMatchObject({
      code: 2,
      out: [
        "acc-003: skipped, not-due; leftover: transactions failed unsupported-currency, balance none",
        skipped("acc-004", "not-due"),
      ],
      err: [],
      requests: [],
    });
  });

  it("N9 stop during the first request: that account is finished, and the next one is not started", async () => {
    const w = await world();
    let signal = false;
    w.agg.on = () => {
      signal = true;
      return undefined;
    };
    const ran = await command(w, at("06:05"), { stopped: () => signal });
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([done("acc-003", 1), skipped("acc-004", "stopped")]);
    expect(ran.err).toEqual([...CALLS, "stopped by a signal"]);
    expect(ran.requests).toHaveLength(2);
  });

  it("N10 limits: a daily limit above the fact, then more sync times than the daily limit", async () => {
    const w = await world({ config: [syncOf({ max_fetches_per_day: 5 })] });
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 1,
      err: ["sync.max_fetches_per_day is above the fact enable_banking.background_fetches_per_day"],
    });
    configure(w.setup, syncOf({ max_fetches_per_day: 1 }));
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 1,
      err: ["sync.times has 2 times, but the daily limit is 1"],
    });
  });

  it("N11 broken clock: 1 with a fixed text", async () => {
    const w = await world();
    const ran = await command(w, at("06:05"), { now: () => new Date(Number.NaN) });
    expect(ran).toMatchObject({ code: 1, out: [], err: [UNEXPECTED], requests: [] });
  });

  it("N12 unknown fact: refused, with the id of the fact", async () => {
    const w = await world();
    configureFacts(
      w.setup,
      factOf(PAUSE, {
        value: "unknown",
        status: "unknown",
        label: "?",
        source: null,
        checked_on: null,
      }),
    );
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 1,
      err: ["fact enable_banking.rate_limit_pause: unknown"],
    });
  });
});
