// T186 import command, SB1 route: the examples IX1 to IX12 (src/import-command/SPEC.md § Synthetic examples of the SB1
// route; criterion IB12). The whole of stdout and stderr is compared. `command` checks the general rules after each run.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withoutBankB } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  CALLS,
  DAILY,
  done,
  importLine,
  isSb1Request,
  N1,
  PAUSE,
  rows,
  skipped,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  accessDoc,
  COFFEE_SB1,
  fetchedWith,
  forgetLine,
  giveLine,
  importedOf,
  ingestOf,
  itemsText,
  leaveResponse,
  LONGER_CALL,
  onlySb1,
  opsOf,
  overlapLine,
  PROBLEMS,
  REFRESH_CALL,
  removeSecret,
  run,
  SB1_CALLS,
  SB1_PAIR,
  sb1World,
} from "../../tests/helpers/import-command-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docA, ROW_LIMIT_KEY } from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const N1_CALLS = [...CALLS, ...CALLS];
const IX1_OUT = [done("acc-001", 1), done("acc-002")];
const notDue = (...ids: readonly string[]) => ids.map((id) => skipped(id, "not-due"));
const ALL = ["acc-001", "acc-002", "acc-003", "acc-004"] as const;

describe("IB12 the examples of the SB1 route", () => {
  it("IX1 both routes: all four accounts are imported in one run, the SB1 bank with one refresh", async () => {
    const w = await sb1World();
    const ran = await run(w);
    expect(ran).toMatchObject({
      code: 0,
      out: [...IX1_OUT, ...N1],
      err: [...SB1_CALLS, ...N1_CALLS],
    });
    expect(opsOf(ran.requests)).toEqual([
      "refresh-tokens",
      "transactions",
      "balance",
      "transactions",
      "transactions",
      "balance",
    ]);
    const first = await importedOf(w, "acc-001");
    expect(first.records.map(({ amount }) => amount)).toEqual([-4500]);
    expect(first.balances.map(({ document }) => document)).toMatchObject([{ amount: 120000 }]);
    const second = await importedOf(w, "acc-002");
    expect(second.records).toEqual([]);
    expect(second.balances.map(({ document }) => document)).toMatchObject([{ amount: 0 }]);
  });

  it("IX2 not due: 15 minutes after IX1 nothing is sent and no row of bank_consents changes", async () => {
    const w = await sb1World();
    await run(w);
    const before = rows(w.setup).bank_consents;
    expect(await run(w, at("06:20"))).toMatchObject({
      code: 0,
      out: notDue(...ALL),
      err: [],
      requests: [],
    });
    expect(rows(w.setup).bank_consents).toEqual(before);
  });

  it("IX3 an unknown login scope: the line names the login scope, and the aggregator bank is imported", async () => {
    const w = await sb1World({
      facts: { login: { "api.login_scope": "unknown" } },
    });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [...PROBLEMS, ...N1],
      err: ["bank-a: fact sb1.personal_client.api.login_scope: unknown", ...N1_CALLS],
    });
  });

  it.each(["unknown", "0", "many"])(
    "IX4 row limit %s: no line names it, and the result is that of IX1",
    async (value) => {
      const w = await sb1World({ facts: { reader: { [ROW_LIMIT_KEY]: value } } });
      expect(await run(w)).toMatchObject({
        code: 0,
        out: [...IX1_OUT, ...N1],
        err: [...SB1_CALLS, ...N1_CALLS],
      });
      expect((await importedOf(w, "acc-001")).records).toHaveLength(1);
    },
  );

  it("IX5 SB1 only: works without the settings and the six facts of the aggregator", async () => {
    const w = await sb1World({
      config: [onlySb1],
      consents: [],
      facts: { edit: (facts) => facts.filter(({ id }) => id === DAILY || id === PAUSE) },
    });
    const ran = await run(w);
    expect(ran).toMatchObject({ code: 0, out: IX1_OUT, err: SB1_CALLS });
    expect(ran.requests.every(isSb1Request)).toBe(true);
    expect((await importedOf(w, "acc-001")).records.map(({ amount }) => amount)).toEqual([-4500]);
  });

  it("IX6 incomplete: the reason is in the line and gives 2, and the next command gives 0", async () => {
    const w = await sb1World();
    w.bank.answers["K-1"] = itemsText([COFFEE_SB1], { errors: '["E"]' });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [
        "acc-001: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0 incomplete errors, balance saved",
        done("acc-002"),
        ...N1,
      ],
      // An answer with errors is not judged for a cut, so there is no request for a longer period.
      err: [REFRESH_CALL, ...SB1_PAIR, ...SB1_PAIR, ...N1_CALLS],
    });
    expect(await run(w, at("06:20"))).toMatchObject({ code: 0, out: notDue(...ALL), err: [] });
  });

  it("IX7 overlap: the bank is left out, and its accounts come after the lines of the run", async () => {
    const w = await sb1World({ config: [ingestOf({ pending_match_window_days: 12 })] });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [...N1, ...PROBLEMS],
      err: [overlapLine(12), ...N1_CALLS],
    });
  });

  it("IX8 login ended: the second account sends nothing, and the line about a new login comes once and last", async () => {
    const w = await sb1World();
    w.bank.on = (op) =>
      op === "refresh-tokens" ? reply(400, { error: "invalid_grant" }) : undefined;
    const ran = await run(w);
    expect(ran).toMatchObject({
      code: 2,
      out: [
        fetchedWith("acc-001", "consent-expired"),
        skipped("acc-002", "consent-expired"),
        ...N1,
      ],
      err: ["call refresh-tokens, status 400, attempt 1", ...N1_CALLS, giveLine()],
    });
    expect(opsOf(ran.requests)).toEqual(["refresh-tokens"]);
  });

  it("IX9 no login yet: no-consent for both accounts, no request, and one line about a new login", async () => {
    const w = await sb1World({ document: null });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [skipped("acc-001", "no-consent"), skipped("acc-002", "no-consent"), ...N1],
      err: [...N1_CALLS, giveLine()],
    });
  });

  it("IX10 not valid: a stored document with one key more gives stored-invalid and the line with revoke --forget", async () => {
    const w = await sb1World({ document: { ...docA(), extra: 1 } });
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [...PROBLEMS, ...N1],
      err: ["bank-a: the stored consent cannot be read: stored-invalid", ...N1_CALLS, forgetLine()],
    });
  });

  it("IX11 leftover: a response of an earlier run is imported although the secret is missing", async () => {
    const w = await sb1World();
    await leaveResponse(w);
    removeSecret(w);
    expect(await run(w)).toMatchObject({
      code: 2,
      out: [`acc-001: skipped, bank-problem; leftover: ${importLine(1)}`, PROBLEMS[1], ...N1],
      err: ["bank-a: the credentials cannot be used: missing", ...N1_CALLS],
    });
    const { records, balances } = await importedOf(w, "acc-001");
    expect(records.map(({ amount }) => amount)).toEqual([-4500]);
    expect(balances.map(({ document }) => document)).toMatchObject([{ amount: 120000 }]);
    expect(accessDoc(w)).toEqual(docA());
  });

  it("IX12 stop: a signal during the refresh lets the first account finish and starts no other", async () => {
    const w = await sb1World();
    let stopped = false;
    w.bank.on = (op) => {
      if (op === "refresh-tokens") stopped = true;
      return undefined;
    };
    const ran = await run(w, at("06:05"), { stopped: () => stopped });
    expect(ran).toMatchObject({
      code: 2,
      out: [
        done("acc-001", 1),
        ...["acc-002", "acc-003", "acc-004"].map((id) => skipped(id, "stopped")),
      ],
      err: [REFRESH_CALL, ...SB1_PAIR, LONGER_CALL, "stopped by a signal"],
    });
    expect(ran.requests).toHaveLength(4);
  });

  it("the same setup without bank-b gives the lines of the SB1 bank alone", async () => {
    const w = await sb1World({ config: [withoutBankB], consents: [] });
    expect(await run(w)).toMatchObject({ code: 0, out: IX1_OUT, err: SB1_CALLS });
  });
});
