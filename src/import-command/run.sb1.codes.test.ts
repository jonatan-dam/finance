// T186 import command, SB1 route: codes, the line about a new login, stop signals and exceptions (src/import-command/SPEC.md
// § Lines and exit codes of the SB1 route, § Stop signal, § Failures; criteria IB9 and IB10). `command` checks after each
// run that the store is closed.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, OTHER_CLAIM } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CALLS,
  done,
  isSb1Request,
  N1,
  rows,
  saveConsent,
  skipped,
  syncOf,
  withoutCalls,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessDoc,
  fetchedWith,
  forgetLine,
  giveLine,
  opOf,
  opsOf,
  reconfigure,
  run,
  SB1_CALLS,
  sb1World,
  type Sb1World,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const N1_CALLS = [...CALLS, ...CALLS];
const both = (code: string) => ["acc-001", "acc-002"].map((id) => fetchedWith(id, code));

/** Only the SB1 bank. */
const alone = (document?: object | null) =>
  sb1World({
    config: [withoutBankB],
    consents: [],
    ...(document === undefined ? {} : { document }),
  });

/**
 * One command in which another process saves `document` after the first account, and the clock then passes the end of the
 * access token, so that the second account needs a refresh.
 */
async function changedBetween(w: Sb1World, document: Json) {
  let now = at("06:05");
  let saved = false;
  w.bank.on = async (op) => {
    if (op !== "balance" || saved) return undefined;
    saved = true;
    await saveConsent(w.setup, "bank-a", document);
    now = at("06:15");
    return undefined;
  };
  const ran = await run(w, now, { now: () => new Date(now) });
  expect(saved).toBe(true);
  expect(ran.out[0]).toBe(done("acc-001", 1));
  return ran;
}

describe("IB9 codes and the line about a new login", () => {
  it("access-busy while another process refreshes: 2 and no line about a new login", async () => {
    const until = at("06:10").toISOString();
    const document = docA({}, { refreshing: { claim: OTHER_CLAIM, until } });
    const w = await alone(document);
    expect(await run(w)).toMatchObject({
      code: 2,
      out: both("access-busy"),
      err: [],
      requests: [],
    });
    expect(accessDoc(w)).toEqual(document);
  });

  it("access-refused, when the bank refuses the new token too: 2 and no line about a new login", async () => {
    const w = await alone();
    w.bank.on = (op) => (op === "refresh-tokens" ? undefined : reply(401));
    const ran = await run(w);
    expect(ran).toMatchObject({ code: 2, out: both("access-refused") });
    expect(withoutCalls(ran.err)).toEqual([]);
  });

  it("account-not-listed for the balance: 2 and no line about a new login", async () => {
    const w = await alone();
    delete (w.bank.balances as Record<string, string | undefined>)["K-1"];
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [
        "acc-001: fetched, transactions ok, balance account-not-listed; import: transactions inserted 1 updated 0 events 0 left out 0, balance none",
        done("acc-002"),
      ],
      err: SB1_CALLS,
    });
  });

  it("rate-limited gives 2, and then paused gives 0, both without a line about a new login", async () => {
    const w = await alone();
    w.bank.on = (op) => (op === "transactions" || op === "balance" ? reply(429) : undefined);
    const ran = await run(w);
    expect(ran.code).toBe(2);
    expect(ran.out[0]).toBe(fetchedWith("acc-001", "rate-limited"));
    expect(withoutCalls(ran.err)).toEqual([]);
    w.bank.on = () => undefined;
    const again = await run(w, at("06:20"));
    expect(again).toMatchObject({ code: 0, err: [], requests: [] });
    expect(again.out[0]).toBe(skipped("acc-001", "paused"));
  });

  it("not-linked: 2 and no line about a new login", async () => {
    const w = await alone(docA({ links: docA().current.links.slice(0, 1) }));
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [done("acc-001", 1), skipped("acc-002", "not-linked")],
      err: SB1_CALLS.slice(0, 3),
    });
  });

  it("access-stored-invalid, when the stored access was damaged during the run: the line with revoke --forget", async () => {
    const ran = await changedBetween(await alone(), { ...docA(), extra: 1 });
    expect(ran).toMatchObject({
      code: 2,
      out: [done("acc-001", 1), fetchedWith("acc-002", "access-stored-invalid")],
      err: [...SB1_CALLS.slice(0, 3), forgetLine()],
    });
  });

  it("consent-expired for a part gives the line also after this command got an access token", async () => {
    const w = await alone();
    let now = at("06:05");
    let refreshes = 0;
    w.bank.on = (op) => {
      if (op === "balance") now = at("06:15");
      if (op !== "refresh-tokens") return undefined;
      refreshes += 1;
      return refreshes === 1 ? undefined : reply(400, { error: "invalid_grant" });
    };
    expect(await run(w, now, { now: () => new Date(now) })).toMatchObject({
      code: 2,
      out: [done("acc-001", 1), fetchedWith("acc-002", "consent-expired")],
      err: [...SB1_CALLS.slice(0, 3), "call refresh-tokens, status 400, attempt 1", giveLine()],
    });
  });

  it("a stored access that ended before the run: consent-expired for both, no request, and one line", async () => {
    const w = await alone(docA({ validUntil: at("06:04").toISOString() }));
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [skipped("acc-001", "consent-expired"), skipped("acc-002", "consent-expired")],
      err: [giveLine()],
      requests: [],
    });
  });

  it("the end that the run read passes after a refresh has moved it: the later account is consent-expired, without a line about a new login", async () => {
    const w = await sb1World({
      config: [withoutBankB],
      consents: [],
      facts: { login: { refresh_rolls_forward: "yes" } },
      document: docA({ validUntil: at("06:08").toISOString() }),
    });
    let now = at("06:05");
    w.bank.on = (op) => {
      if (op === "balance") now = at("06:09");
      return undefined;
    };
    expect(await run(w, now, { now: () => new Date(now) })).toMatchObject({
      code: 2,
      out: [done("acc-001", 1), skipped("acc-002", "consent-expired")],
      err: SB1_CALLS.slice(0, 3),
    });
    // 20 days after the refresh, so the next run goes on.
    expect(new Date(accessDoc(w).current.validUntil).getTime()).toBeGreaterThan(
      at("06:00", "2026-03-29").getTime(),
    );
  });

  it("a stored document of the aggregator's route reads as no consent: `give`", async () => {
    const w = await alone({ current: null, toEnd: [], mayBeOpen: [] });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [skipped("acc-001", "no-consent"), skipped("acc-002", "no-consent")],
      err: [giveLine()],
      requests: [],
    });
  });

  it("the line about a new login comes after `stopped by a signal`", async () => {
    const w = await sb1World();
    let stopped = false;
    w.bank.on = () => {
      stopped = true;
      return reply(400, { error: "invalid_grant" });
    };
    const ran = await run(w, at("06:05"), { stopped: () => stopped });
    expect(ran.code).toBe(2);
    expect(ran.out[0]).toBe(fetchedWith("acc-001", "consent-expired"));
    expect(withoutCalls(ran.err)).toEqual(["stopped by a signal", giveLine()]);
  });

  it("daily-limit gives 0 without a line about a new login", async () => {
    const limited = (time: string) => syncOf({ max_fetches_per_day: 1, times: [time] });
    const w = await sb1World({ config: [withoutBankB, limited("06:00")], consents: [] });
    await run(w);
    reconfigure(w, withoutBankB, limited("07:00"));
    expect(await run(w, at("07:05"))).toMatchObject({
      code: 0,
      out: [skipped("acc-001", "daily-limit"), skipped("acc-002", "daily-limit")],
      err: [],
      requests: [],
    });
  });
});

describe("IB10 stop and exceptions", () => {
  it("a stop signal before step 8 gives 1 and changes no row", async () => {
    const w = await sb1World({ document: null });
    expect(await run(w, at("06:05"), { stopped: () => true })).toMatchObject({
      code: 1,
      out: [],
      err: ["stopped by a signal before the run"],
      requests: [],
    });
  });

  it("a refusal by the limits of the run gives no line about a new login", async () => {
    const w = await sb1World({ config: [syncOf({ max_fetches_per_day: 1 })], document: null });
    expect(await run(w)).toMatchObject({
      code: 1,
      err: ["sync.times has 2 times, but the daily limit is 1"],
    });
  });

  it("an http that throws for the SB1 bank gives unexpected for both parts of its accounts and 2", async () => {
    const w = await sb1World();
    const ran = await run(w, at("06:05"), {
      http: (req) => {
        if (isSb1Request(req)) throw new Error("synthetic failure");
        return w.agg.answer(req);
      },
    });
    expect(ran).toMatchObject({ code: 2, out: [...both("unexpected"), ...N1] });
    expect(withoutCalls(ran.err)).toEqual([]);
  });

  it("an http that throws for each GET, after a good refresh, gives the same", async () => {
    const w = await sb1World();
    const ran = await run(w, at("06:05"), {
      http: (req) => {
        if (!isSb1Request(req)) return w.agg.answer(req);
        if (opOf(req) !== "refresh-tokens") throw new Error("synthetic failure");
        return w.bank.answer(req);
      },
    });
    expect(ran).toMatchObject({ code: 2, out: [...both("unexpected"), ...N1] });
    expect(accessDoc(w).refreshing).toBeNull();
  });

  it("a randomBytes that throws gives the same; nothing is sent for the bank, and its row does not change", async () => {
    const w = await sb1World();
    const before = rows(w.setup).bank_consents;
    const ran = await run(w, at("06:05"), {
      randomBytes: () => {
        throw new Error("synthetic failure");
      },
    });
    expect(ran).toMatchObject({ code: 2, out: [...both("unexpected"), ...N1], err: N1_CALLS });
    expect(opsOf(ran.requests)).toEqual([]);
    expect(rows(w.setup).bank_consents).toEqual(before);
  });

  it("out and err that throw change neither the requests nor the code", async () => {
    for (const code of [0, 2] as const) {
      const document = code === 0 ? docA() : null;
      const usual = await run(await sb1World({ document }));
      const deaf = await run(await sb1World({ document }), at("06:05"), { deaf: true });
      expect(usual.code).toBe(code);
      expect(deaf.code).toBe(code);
      expect(deaf.requests.map(({ method, url }) => [method, url])).toEqual(
        usual.requests.map(({ method, url }) => [method, url]),
      );
      expect(deaf.out).toEqual(usual.out);
      expect(deaf.err).toEqual(usual.err);
    }
  });
});
