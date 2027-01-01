// T186 import command, SB1 route: what a command reads and what an import does (src/import-command/SPEC.md § Which banks,
// facts and secrets, § One SB1 bank; criteria IB2, IB3 and IB8). `command` checks the general rules after each run.
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, END } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CALLS,
  configureFacts,
  DAILY,
  done,
  type Edit,
  FACT_IDS,
  factOf,
  importLine,
  isSb1Request,
  N1,
  NO_ACCOUNT,
  PAUSE,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessDoc,
  CLIENT_ID,
  CLIENT_SECRET,
  COFFEE_SB1,
  dateText,
  fetchedWith,
  formOf,
  headerOf,
  importedOf,
  itemsText,
  LONGER_CALL,
  onlySb1,
  opOf,
  opsOf,
  PENDING,
  REFRESH_CALL,
  removeSecret,
  run,
  SB1_CALLS,
  SB1_PAIR,
  sb1AdapterOf,
  sb1World,
  withoutSb1Settings,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const IX1_OUT = [done("acc-001", 1), done("acc-002")];
const AGGREGATOR_FACTS = FACT_IDS.filter((id) => id !== DAILY && id !== PAUSE);
const UNKNOWN = { value: "unknown", status: "unknown", label: "?", source: null, checked_on: null };
const withoutAccountsOf =
  (...bankIds: readonly string[]): Edit =>
  (doc) => {
    doc.accounts = (doc.accounts as JsonObject[]).filter(
      (a) => !bankIds.includes(a.bank as string),
    );
  };

describe("IB2 what is read", () => {
  it("SB1 banks only: each of the six facts of the aggregator may be unknown", async () => {
    expect(AGGREGATOR_FACTS).toHaveLength(6);
    for (const id of AGGREGATOR_FACTS) {
      const w = await sb1World({
        config: [onlySb1],
        consents: [],
        facts: { edit: factOf(id, UNKNOWN) },
      });
      expect(await run(w), id).toMatchObject({ code: 0, out: IX1_OUT, err: SB1_CALLS });
    }
  });

  it("SB1 banks only: also when an aggregator bank is configured without an account", async () => {
    const w = await sb1World({
      config: [withoutAccountsOf("bank-b")],
      consents: [],
      facts: {
        edit: (facts) => facts.filter(({ id }) => !AGGREGATOR_FACTS.includes(id as string)),
      },
    });
    expect(await run(w)).toMatchObject({ code: 0, out: IX1_OUT, err: SB1_CALLS });
  });

  it.each([DAILY, PAUSE])("SB1 banks only: %s unknown gives 1 and its message", async (id) => {
    const w = await sb1World({
      config: [onlySb1],
      consents: [],
      facts: { edit: factOf(id, UNKNOWN) },
    });
    expect(await run(w)).toMatchObject({ code: 1, out: [], err: [`fact ${id}: unknown`] });
  });

  it("aggregator accounts only: an SB1 bank without an account, its facts, settings and secret gives the result of N1", async () => {
    const w = await sb1World({
      config: [withoutAccountsOf("bank-a"), withoutSb1Settings],
      document: null,
    });
    configureFacts(w.setup);
    removeSecret(w);
    expect(await run(w)).toMatchObject({ code: 0, out: N1, err: [...CALLS, ...CALLS] });
  });

  it("both: a fact that the aggregator needs refuses the whole command", async () => {
    for (const id of AGGREGATOR_FACTS) {
      const w = await sb1World({ facts: { edit: factOf(id, UNKNOWN) } });
      expect(await run(w), id).toMatchObject({ code: 1, err: [`fact ${id}: unknown`] });
    }
  });

  it("no account at any bank: `no account is configured` and 0, without facts, secrets or a store", async () => {
    const w = await sb1World({
      config: [withoutAccountsOf("bank-a", "bank-b")],
      document: null,
      consents: [],
    });
    const env = { FINANCE_CONFIG: w.setup.configPath };
    const ran = await run(w, at("06:05"), { env, factsPath: "/nonexistent/facts.json" });
    expect(ran).toMatchObject({ code: 0, out: [NO_ACCOUNT], err: [], requests: [] });
    expect(existsSync(w.setup.storePath)).toBe(false);
  });
});

describe("IB3 import", () => {
  it("the refresh has the client of the bank's own secret and the stored refresh token, and each GET the access token of that refresh", async () => {
    const w = await sb1World();
    const ran = await run(w);
    const [refresh, ...gets] = ran.requests.filter(isSb1Request);
    expect(refresh).toMatchObject({ method: "POST", url: "https://login.example/token" });
    expect(Object.fromEntries(formOf(refresh))).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "RT-1",
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    });
    expect(gets.map(opOf)).toEqual([
      ...["transactions", "balance", "transactions"],
      ...["transactions", "balance"],
    ]);
    expect(gets.map((req) => headerOf(req, "authorization"))).toEqual(
      gets.map(() => "Bearer AT-2"),
    );
    const asked = gets
      .filter((req) => opOf(req) === "transactions")
      .map((req) => new URL(req.url).searchParams);
    expect(asked.map((q) => [q.get("account"), q.get("from"), q.get("to")])).toEqual([
      ["K-1", "2025-12-10", "2026-03-10"],
      ["K-1", "2024-12-09", "2026-03-10"],
      ["K-2", "2025-12-10", "2026-03-10"],
    ]);
  });

  it("the stored access then has the refresh token of the answer and no claim, and the next refresh sends that one", async () => {
    const w = await sb1World();
    await run(w);
    expect(accessDoc(w)).toEqual(docA({ refreshToken: "RT-2" }));

    const again = await run(w, at("16:05"));
    expect(again).toMatchObject({ code: 0, err: [...SB1_CALLS, ...CALLS, ...CALLS] });
    const refresh = again.requests.filter((req) => opOf(req) === "refresh-tokens");
    expect(refresh.map((req) => formOf(req).get("refresh_token"))).toEqual(["RT-2"]);
    expect(accessDoc(w).current.refreshToken).toBe("RT-3");
  });

  it("when the token has ended before the second account, that account gets a second refresh", async () => {
    const w = await sb1World({ config: [withoutBankB], consents: [] });
    let now = at("06:05");
    let balances = 0;
    w.bank.on = (op) => {
      if (op === "balance") balances += 1;
      if (op === "balance" && balances === 1) now = at("06:15"); // the token is valid for 5 minutes
      return undefined;
    };
    expect(await run(w, now, { now: () => new Date(now) })).toMatchObject({
      code: 0,
      out: IX1_OUT,
      err: [REFRESH_CALL, ...SB1_PAIR, LONGER_CALL, REFRESH_CALL, ...SB1_PAIR],
    });
    expect(accessDoc(w).current).toMatchObject({ refreshToken: "RT-3", validUntil: END });
  });

  it("with max_retries 1, a 503 for a GET is followed by sleep(retry_backoff_ms) and one more request, and C7: none is left for a longer period", async () => {
    const w = await sb1World({
      config: [withoutBankB, sb1AdapterOf({ max_retries: 1, retry_backoff_ms: 700 })],
      consents: [],
    });
    w.bank.on = (op, _key, n) => (op === "transactions" && n === 2 ? reply(503) : undefined);
    const ran = await run(w);
    expect(ran).toMatchObject({ code: 2, sleeps: [700] });
    expect(ran.out).toEqual([
      `acc-001: fetched, transactions ok, balance ok; import: ${importLine(1).replace(
        ", balance",
        " incomplete not-shown, balance",
      )}`,
      done("acc-002"),
    ]);
    expect(ran.err).toEqual([
      REFRESH_CALL,
      "call transactions, status 503, attempt 1",
      "call transactions, status 200, attempt 2",
      "call balance, status 200, attempt 1",
      ...SB1_PAIR,
    ]);
  });

  it("with max_retries 1, a 503 for the POST is not sent again, and no account of the bank is fetched", async () => {
    const w = await sb1World({
      config: [withoutBankB, sb1AdapterOf({ max_retries: 1 })],
      consents: [],
    });
    w.bank.on = (op) => (op === "refresh-tokens" ? reply(503) : undefined);
    const ran = await run(w);
    expect(ran).toMatchObject({
      code: 2,
      out: ["acc-001", "acc-002"].map((id) => fetchedWith(id, "access-refresh-failed")),
      err: ["call refresh-tokens, status 503, attempt 1"],
      sleeps: [],
    });
    expect(opsOf(ran.requests)).toEqual(["refresh-tokens"]);
  });
});

describe("IB8 incomplete answers and pending items", () => {
  const PENDING_ITEM = {
    ...COFFEE_SB1,
    id: undefined,
    bookingStatus: '"PENDING"',
    date: dateText("2026-03-09"),
  };
  const linesFor = async (pending: string | null, more = {}): Promise<readonly string[]> => {
    const w = await sb1World({ facts: { pending } });
    w.bank.answers["K-1"] = itemsText([PENDING_ITEM]);
    expect((await run(w)).out[0]).toBe(done("acc-001", 1));
    w.bank.answers["K-1"] = itemsText([], more);
    return (await run(w, at("16:05"))).out;
  };

  it(`${PENDING} "yes, all of them": a stored pending item that a complete answer lacks counts as an event`, async () => {
    expect((await linesFor("yes, all of them"))[0]).toMatch(
      /^acc-001: fetched, .* inserted 0 updated \d+ events 1 left out 0, balance saved$/,
    );
  });

  it.each(["no", "yes, but not all", "Yes, all of them", "unknown", null])(
    "with %o it does not",
    async (pending) => {
      expect((await linesFor(pending))[0]).toBe(done("acc-001"));
    },
  );

  it("an answer that is not complete gives no such event either", async () => {
    expect((await linesFor("yes, all of them", { errors: '["E"]' }))[0]).toBe(
      `acc-001: fetched, transactions ok, balance ok; import: ${importLine(0).replace(
        ", balance",
        " incomplete errors, balance",
      )}`,
    );
  });

  it("each reason of a real answer is shown, and what could be read is imported", async () => {
    const items = [COFFEE_SB1, { amount: '"x"' }];
    for (const [answer, shown] of [
      [itemsText(items, { errors: '["E"]' }), "errors skipped"],
      [itemsText(items), "not-shown skipped"],
    ] as const) {
      const w = await sb1World();
      w.bank.answers["K-1"] = answer;
      // The longer period has no more items, so it shows nothing.
      w.bank.longer["K-1"] = itemsText(items);
      const ran = await run(w);
      expect(ran.code).toBe(2);
      expect(/ incomplete ([a-z -]+), balance saved$/.exec(ran.out[0] ?? "")?.[1]).toBe(shown);
      expect((await importedOf(w, "acc-001")).records).toHaveLength(1);
      expect(ran.out.slice(1)).toEqual([done("acc-002"), ...N1]);
    }
  });
});
