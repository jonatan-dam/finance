// T080 import command: what the run gets and what it asks for (src/import-command/SPEC.md § Input of the run, § One
// bank; criteria IC4 and IC5).
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankIn,
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  NETWORK,
  putSecret,
  reply,
  withBankC,
  withStore,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  adapterOf,
  askedFor,
  at,
  BASE,
  callsOf,
  COFFEE,
  command,
  configure,
  configureFacts,
  consentDoc,
  CONSENTS,
  DAILY,
  done,
  factOf,
  fetchOf,
  itemsBody,
  kidOf,
  PAUSE,
  saveConsent,
  skipped,
  syncOf,
  windowOf,
  type World,
  world,
} from "../../tests/helpers/import-command.js";

afterEach(removeTempDirs);

const NOT_DUE = [skipped("acc-003", "not-due"), skipped("acc-004", "not-due")];
const IMPORTED_AGAIN = [done("acc-003"), done("acc-004")];

describe("IC4 the dates asked for", () => {
  it("first request: today minus first_fetch_days until today", async () => {
    const w = await world({ config: [fetchOf({ first_fetch_days: 20 })] });
    const ran = await command(w, at("06:05"));
    expect(windowOf(ran.requests[0])).toEqual(["2026-02-18", "2026-03-10"]);
  });

  it("today is the day in sync.timezone, not the day in UTC", async () => {
    const zone = syncOf({ timezone: "Asia/Tokyo", times: ["06:00"] });
    const w = await world({ config: [zone, fetchOf({ first_fetch_days: 1 })] });
    // 06:05 on 11 March in Tokyo.
    const ran = await command(w, new Date("2026-03-10T21:05:00Z"));
    expect(windowOf(ran.requests[0])).toEqual(["2026-03-10", "2026-03-11"]);
  });

  it("a later request starts overlap_days before the end of the last imported window", async () => {
    const w = await world({ config: [fetchOf({ overlap_days: 3 })] });
    await command(w, at("06:05"));
    // The last imported window ends on 10 March, whatever the day of the next command is.
    const ran = await command(w, at("06:05", "2026-03-13"));
    expect(windowOf(ran.requests[0])).toEqual(["2026-03-07", "2026-03-13"]);
    expect(windowOf(ran.requests[2])).toEqual(["2026-03-07", "2026-03-13"]);
  });
});

describe("IC4 when an account is due, and the daily limit", () => {
  it("due at a time of sync.times, and not one minute before", async () => {
    const w = await world();
    await command(w, at("06:05"));
    expect((await command(w, at("15:59"))).out).toEqual(NOT_DUE);
    expect((await command(w, at("16:00"))).out).toEqual(IMPORTED_AGAIN);
  });

  it("four sync times run with the limit 4 of the config and of the fact, and with the fact alone", async () => {
    const times = ["06:00", "11:00", "16:00", "21:00"];
    for (const over of [{ times, max_fetches_per_day: 4 }, { times }]) {
      const w = await world({ config: [syncOf(over)] });
      w.agg.items["uid-3"] = [];
      for (const time of times) {
        const ran = await command(w, at(time));
        expect(ran, `${time} ${JSON.stringify(over)}`).toMatchObject({
          code: 0,
          out: IMPORTED_AGAIN,
        });
      }
    }
  });

  it("without sync.max_fetches_per_day the limit is the fact: 3 is too low for four sync times", async () => {
    const w = await world({ config: [syncOf({ times: ["06:00", "11:00", "16:00", "21:00"] })] });
    configureFacts(w.setup, factOf(DAILY, { value: "3" }));
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 1,
      err: ["sync.times has 4 times, but the daily limit is 3"],
    });
  });

  it("sync.max_fetches_per_day lowers the limit: at the limit an account that is due is daily-limit, and 0", async () => {
    const limit = (max: number, time: string) =>
      syncOf({ max_fetches_per_day: max, times: [time] });
    const w = await world({ config: [limit(1, "06:00")] });
    await command(w, at("06:05"));
    configure(w.setup, limit(1, "07:00"));
    expect(await command(w, at("07:05"))).toMatchObject({
      code: 0,
      out: [skipped("acc-003", "daily-limit"), skipped("acc-004", "daily-limit")],
      requests: [],
    });
    configure(w.setup, limit(2, "07:00"));
    expect(await command(w, at("07:05"))).toMatchObject({ code: 0, out: IMPORTED_AGAIN });
  });
});

describe("IC4 the pause and the retention", () => {
  it.each([
    ["60", "07:04", "07:05"],
    ["90", "07:34", "07:35"],
  ])(
    "after a rate limit without a time, the account is paused for the %s minutes of the fact",
    async (minutes, last, free) => {
      const w = await world({ config: [syncOf({ times: ["06:00", "07:00"] })] });
      configureFacts(w.setup, factOf(PAUSE, { value: minutes }));
      w.agg.on = () => reply(429);
      await command(w, at("06:05"));
      w.agg.on = () => undefined;
      expect(await command(w, at(last))).toMatchObject({
        code: 0,
        out: [skipped("acc-003", "paused"), skipped("acc-004", "paused")],
        requests: [],
      });
      expect((await command(w, at(free))).out).toEqual([done("acc-003", 1), done("acc-004")]);
    },
  );

  it("a raw response is kept for raw_retention_days and is gone after a command one day later", async () => {
    const w = await world({ config: [fetchOf({ raw_retention_days: 2 })] });
    const firstIsKept = () =>
      withStore(w.setup, async ({ imports }) => (await imports.raw("acc-003", 1)).ok);
    await command(w, at("06:05"));
    expect(await firstIsKept()).toBe(true);
    await command(w, at("06:05", "2026-03-12"));
    expect(await firstIsKept()).toBe(true);
    await command(w, at("06:05", "2026-03-13"));
    expect(await firstIsKept()).toBe(false);
  });
});

describe("IC5 the requests", () => {
  it("each is a GET without a body under the base URL of the facts, for the uid of a linked account", async () => {
    const w = await world();
    const consent = CONSENTS["bank-b"];
    const onlyFirst = { ...consent, links: consent.links.slice(0, 1) };
    await saveConsent(w.setup, "bank-b", consentDoc(onlyFirst));
    for (const [base, time] of [
      [BASE, "06:05"],
      ["https://other.example", "16:05"],
    ] as const) {
      configureFacts(w.setup, factOf("enable_banking.api.base_url", { value: base }));
      const ran = await command(w, at(time));
      expect(ran.code).toBe(2);
      expect(ran.out[1]).toBe(skipped("acc-004", "not-linked"));
      expect(callsOf(ran)).toEqual(["uid-3 transactions", "uid-3 balances"]);
      for (const req of ran.requests) {
        expect(req.url.startsWith(`${base}/accounts/uid-3/`), req.url).toBe(true);
        expect(req).toMatchObject({ method: "GET", body: null });
      }
    }
  });

  /** Two banks on the route, each with its consent. */
  const twoBanks = (...edits: Parameters<typeof configure>[1][]): Promise<World> =>
    world({ config: [withBankC("after"), ...edits], consents: ["bank-b", "bank-c"] });
  /** The key ids of the tokens, by the uid that was asked for. */
  const keysOf = (requests: readonly Parameters<typeof kidOf>[0][]) =>
    requests.map((req) => [askedFor(req)?.uid, kidOf(req)]);

  it("with different credentials, each request's token has the key id of its own bank", async () => {
    const w = await twoBanks();
    putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(0);
    expect(keysOf(ran.requests)).toEqual([
      ["uid-3", "synthetic-app-1"],
      ["uid-3", "synthetic-app-1"],
      ["uid-4", "synthetic-app-1"],
      ["uid-4", "synthetic-app-1"],
      ["uid-5", "synthetic-app-2"],
      ["uid-5", "synthetic-app-2"],
    ]);
  });

  it("two banks with the same credentials_ref are both imported", async () => {
    const w = await twoBanks((doc) => {
      for (const bank of doc.banks as (typeof doc)[])
        bank.credentials_ref = bankIn(doc).credentials_ref ?? null;
    });
    putSecret(w.setup, CREDENTIALS, credentialsText("shared-app"));
    const ran = await command(w, at("06:05"));
    expect(ran).toMatchObject({
      code: 0,
      out: [done("acc-003", 1), done("acc-004"), done("acc-005")],
    });
    expect(new Set(ran.requests.map(kidOf))).toEqual(new Set(["shared-app"]));
    expect(callsOf(ran).slice(-2)).toEqual(["uid-5 transactions", "uid-5 balances"]);
  });

  it("max_retries, retry_backoff_ms and request_timeout_ms: a 503 is followed by one sleep and one more request", async () => {
    const settings = { max_retries: 1, retry_backoff_ms: 700, request_timeout_ms: 1234 };
    const w = await world({ config: [adapterOf(settings)] });
    w.agg.on = (_uid, _part, n) => (n === 1 ? reply(503) : undefined);
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(0);
    expect(ran.out[0]).toBe(done("acc-003", 1));
    expect(ran.sleeps).toEqual([700]);
    const order = ran.steps.flatMap(({ kind }) =>
      kind === "request" || kind === "sleep" ? [kind] : [],
    );
    expect(order.slice(0, 3)).toEqual(["request", "sleep", "request"]);
    expect(callsOf(ran).slice(0, 3)).toEqual([
      "uid-3 transactions",
      "uid-3 transactions",
      "uid-3 balances",
    ]);
    expect(ran.err.slice(0, 2)).toEqual([
      "call transactions, status 503, attempt 1",
      "call transactions, status 200, attempt 2",
    ]);
    for (const req of ran.requests) expect(req.timeoutMs).toBe(1234);
  });

  it("the last of max_retries fails: the part has the kind of the failure, and a failed call is logged with -", async () => {
    const w = await world({ config: [adapterOf({ max_retries: 1 })] });
    w.agg.on = (uid, part) => (uid === "uid-3" && part === "balances" ? NETWORK : undefined);
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      "acc-003: fetched, transactions ok, balance network; import: transactions inserted 1 updated 0 events 0 left out 0, balance none",
      done("acc-004"),
    ]);
    expect(ran.err.slice(1, 3)).toEqual([
      "call balances, status -, attempt 1",
      "call balances, status -, attempt 2",
    ]);
  });

  it("max_pages: the last page that is allowed is imported, and one page more is a failure", async () => {
    const pages = [
      itemsBody([COFFEE], "next-1"),
      itemsBody([{ ...COFFEE, entry_reference: "ref-coffee-2" }]),
    ];
    for (const [max, text] of [
      [2, done("acc-003", 2)],
      [
        1,
        "acc-003: fetched, transactions pagination-limit, balance ok; import: transactions none, balance saved",
      ],
    ] as const) {
      const w = await world({ config: [adapterOf({ max_pages: max })] });
      let page = 0;
      w.agg.on = (uid, part) =>
        uid === "uid-3" && part === "transactions" ? reply(200, pages[page++]) : undefined;
      const ran = await command(w, at("06:05"));
      expect(ran.out[0], `max_pages ${String(max)}`).toBe(text);
      expect(page).toBe(max);
    }
  });
});
