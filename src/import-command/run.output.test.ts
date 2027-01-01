// T080 import command: the lines and the exit code of whole commands (src/import-command/SPEC.md § Output, § Exit codes,
// § Accounts that are not in the run; criteria IC9 and IC10). `command` checks the form of every line, the markers and the one
// line per account. `busy` cannot be brought about through ImportCommandIo: output.test.ts covers it.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankIn,
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  MARK,
  profileIn,
  putSecret,
  reply,
  withBankC,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  askedFor,
  at,
  COFFEE,
  command,
  configure,
  consentDoc,
  CONSENTS,
  done,
  type Edit,
  N1,
  type Ran,
  saveConsent,
  skipped,
  syncOf,
  withBankA,
  withoutCalls,
  type World,
  world,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { withRaw } from "../../tests/helpers/scenarios.js";

afterEach(removeTempDirs);

/** Puts the accounts of the config in this order. */
const accountOrder =
  (...ids: readonly string[]): Edit =>
  (doc) => {
    const accounts = doc.accounts as JsonObject[];
    doc.accounts = ids.map((id) => ({ ...accounts.find((a) => a.id === id) }));
  };
const putCredentialsC = (w: World): string =>
  putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));

describe("IC9 the order of the lines", () => {
  it("each line is written before the first request of the next account", async () => {
    const w = await world({ config: [withBankC("after")], consents: ["bank-b", "bank-c"] });
    putCredentialsC(w);
    const ran = await command(w, at("06:05"));
    const order = ran.steps.flatMap((step) => {
      if (step.kind === "out") return [step.line.slice(0, 7)];
      return step.kind === "request" ? [askedFor(step.req)?.uid] : [];
    });
    expect(order).toEqual([
      ...["uid-3", "uid-3", "acc-003"],
      ...["uid-4", "uid-4", "acc-004"],
      ...["uid-5", "uid-5", "acc-005"],
    ]);
  });

  it("the run follows the banks of the config, and within a bank its accounts", async () => {
    const w = await world({
      config: [withBankC("before"), accountOrder("acc-004", "acc-005", "acc-003")],
      consents: ["bank-b", "bank-c"],
    });
    putCredentialsC(w);
    expect((await command(w, at("06:05"))).out).toEqual([
      done("acc-005"),
      done("acc-004"),
      done("acc-003", 1),
    ]);
  });

  it("then come the accounts of the banks that were left out, in config order of the accounts and not of the banks", async () => {
    const w = await world({
      config: [
        withBankC("after"),
        withBankA,
        (doc) => {
          (doc.accounts as JsonObject[]).push({
            ...(doc.accounts as JsonObject[])[0],
            id: "acc-002",
          });
          // checkBank refuses bank-b; bank-c keeps the profile without the fault.
          (doc.profiles as JsonObject)["profile-x"] = {
            ...profileIn(doc),
            dedup_fields: ["no_such_field"],
          };
          bankIn(doc).profile = "profile-x";
        },
        accountOrder("acc-003", "acc-001", "acc-005", "acc-004", "acc-002"),
      ],
      consents: ["bank-b", "bank-c"],
    });
    putCredentialsC(w);
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out).toEqual([
      // bank-a has no settings, which is no problem of step 1: it is in the run.
      skipped("acc-001", "bank-problem"),
      skipped("acc-002", "bank-problem"),
      done("acc-005"),
      skipped("acc-003", "bank-problem"),
      skipped("acc-004", "bank-problem"),
    ]);
    expect(withoutCalls(ran.err)).toEqual([
      "bank-a: adapters.sb1 is not set",
      "bank-b: unknown-field",
    ]);
  });
});

describe("IC9 no line holds a marker", () => {
  const CONSENT_ID = "beefcafe".repeat(4);
  const TEXT = "TEXTMARK-IC9X";
  const ERROR = "ERRMARK_IC9X";
  const MARKERS = [
    ...[MARK.path, MARK.credentials, "uidmark-ic9x", "sessmark-ic9x", CONSENT_ID, TEXT, ERROR],
    ...["instmark-ic9x", "nickmark-ic9x", "argmark-ic9x", "keymark-ic9x", "matchmark"],
    ...["8765432", "7654321"], // the amounts, in kroner and as the start of the amount in øre
  ];
  const mark: Edit = (doc) => {
    Object.assign(bankIn(doc), {
      institution: "instmark-ic9x",
      aspsp: { name: "instmark-ic9x", country: "NO" },
    });
    for (const account of doc.accounts as JsonObject[]) account.nickname = "nickmark-ic9x";
  };
  async function markedWorld(): Promise<World> {
    const w = await world({ config: [mark], consents: [], marked: true });
    const links = [
      { accountId: "acc-003", uid: "uidmark-ic9x-3", matchKey: "matchmark" },
      { accountId: "acc-004", uid: "uidmark-ic9x-4", matchKey: "matchmark" },
    ];
    const current = { ...CONSENTS["bank-b"], id: CONSENT_ID, sessionId: "sessmark-ic9x", links };
    await saveConsent(w.setup, "bank-b", consentDoc(current));
    w.agg.items["uidmark-ic9x-3"] = [
      {
        ...COFFEE,
        entry_reference: TEXT,
        transaction_amount: { currency: "NOK", amount: "8765432.10" },
        remittance_information: [TEXT],
        creditor: { name: TEXT },
      },
    ];
    w.agg.balance["uidmark-ic9x-3"] = "7654321.09";
    w.markers.push(...MARKERS);
    return w;
  }

  it("when everything is imported, and in a command with an argument", async () => {
    const w = await markedWorld();
    expect(await command(w, at("06:05"), { args: ["argmark-ic9x"] })).toMatchObject({ code: 1 });
    expect(await command(w, at("06:05"))).toMatchObject({ code: 0, out: N1 });
  });

  it("when the import fails, now and as a leftover", async () => {
    const w = await markedWorld();
    w.agg.items["uidmark-ic9x-3"] = [
      { ...COFFEE, transaction_amount: { currency: TEXT, amount: "8765432.10" } },
    ];
    expect(await command(w, at("06:05"))).toMatchObject({ code: 2 });
    const again = await command(w, at("06:20"));
    expect(again.code).toBe(2);
    expect(again.out[0]).toMatch(/^acc-003: skipped, not-due; leftover: transactions failed /);
  });

  it.each([400, 401, 403, 404, 422, 429, 500])(
    "when every answer has status %d and an error text",
    async (status) => {
      const w = await markedWorld();
      const body = { error: ERROR, code: ERROR, message: `${TEXT} ${ERROR}` };
      w.agg.on = () => reply(status, body);
      expect(await command(w, at("06:05"))).toMatchObject({ code: 2 });
    },
  );

  it("when an answer is not JSON, or http throws an error with a text", async () => {
    const w = await markedWorld();
    w.agg.on = (_uid, part) => {
      if (part === "balances") throw new Error(`${TEXT} ${MARK.path}`);
      return reply(200, `<html>${TEXT}`);
    };
    const ran = await command(w, at("06:05"));
    expect(ran.code).toBe(2);
    expect(ran.out[0]).toMatch(/^acc-003: fetched, /);
  });

  it("when the credentials, the stored consent, the store key or the store path cannot be used", async () => {
    const w = await markedWorld();
    putSecret(w.setup, CREDENTIALS, `${MARK.credentials}\nkeymark-ic9x`);
    await saveConsent(w.setup, "bank-b", { sessionId: "sessmark-ic9x", id: CONSENT_ID });
    const both = await command(w, at("06:05"));
    expect(both.code).toBe(2);
    expect(both.err).toEqual([
      "bank-b: the credentials cannot be used: invalid-credentials",
      "bank-b: the stored consent cannot be read: stored-invalid",
    ]);
    putSecret(w.setup, "store-key", "keymark-ic9x");
    expect(await command(w, at("06:05"))).toMatchObject({ code: 1 });
    putSecret(w.setup, "store-path", `${MARK.path}/../keymark-ic9x`);
    expect(await command(w, at("06:05"))).toMatchObject({ code: 1 });
  });
});

describe("IC10 the exit code of whole commands", () => {
  const later: Edit = withBankC("after");
  /** Adds bank-c, whose account is then fetched for the first time: a complete import beside the others. */
  async function besideAnImport(w: World, now: Date, ...edits: readonly Edit[]): Promise<Ran> {
    configure(w.setup, later, ...edits);
    putCredentialsC(w);
    await saveConsent(w.setup, "bank-c", consentDoc(CONSENTS["bank-c"]));
    const ran = await command(w, now);
    expect(ran.out.at(-1)).toBe(done("acc-005"));
    return ran;
  }
  const both = (reason: string) => [skipped("acc-003", reason), skipped("acc-004", reason)];

  it("0: not-due beside a complete import", async () => {
    const w = await world();
    await command(w, at("06:05"));
    const ran = await besideAnImport(w, at("06:20"));
    expect(ran.out.slice(0, 2)).toEqual(both("not-due"));
    expect(ran.code).toBe(0);
  });

  it("0: daily-limit beside a complete import", async () => {
    const limit = (time: string) => syncOf({ max_fetches_per_day: 1, times: [time] });
    const w = await world({ config: [limit("06:00")] });
    await command(w, at("06:05"));
    const ran = await besideAnImport(w, at("07:05"), limit("07:00"));
    expect(ran.out.slice(0, 2)).toEqual(both("daily-limit"));
    expect(ran.code).toBe(0);
  });

  it("0: paused beside a complete import", async () => {
    const w = await world();
    w.agg.on = () => reply(429);
    await command(w, at("06:05"));
    w.agg.on = () => undefined;
    const ran = await besideAnImport(w, at("06:20"));
    expect(ran.out.slice(0, 2)).toEqual(both("paused"));
    expect(ran.code).toBe(0);
  });

  it("0: a complete import with an event and with an item left out", async () => {
    const w = await world();
    await command(w, at("06:05"));
    w.agg.items["uid-3"] = [
      { ...COFFEE, remittance_information: ["COFFEE 1 CHANGED"] },
      { ...COFFEE, entry_reference: "ref-other", status: "OTHR" },
    ];
    const ran = await command(w, at("16:05"));
    expect(ran.out[0]).toMatch(/ inserted 0 updated \d+ events 1 left out 1, balance saved$/);
    expect(ran.code).toBe(0);
  });

  it("2: clock, when the last attempt is on a later day, beside a complete import", async () => {
    const w = await world();
    await command(w, at("06:05", "2026-03-11"));
    const ran = await besideAnImport(w, at("06:05", "2026-03-10"));
    expect(ran.out.slice(0, 2)).toEqual(both("clock"));
    expect(ran.code).toBe(2);
  });

  it("2: consent-expired from the end of the consent, beside a complete import, and 0 one minute before", async () => {
    const current = { ...CONSENTS["bank-b"], validUntil: at("06:05").toISOString() };
    for (const [time, code] of [
      ["06:04", 0],
      ["06:05", 2],
    ] as const) {
      const w = await world({ consents: [] });
      await saveConsent(w.setup, "bank-b", consentDoc(current));
      const ran = await besideAnImport(w, at(time));
      expect(ran.code, time).toBe(code);
      expect(ran.out.slice(0, 2)).toEqual(code === 0 ? N1 : both("consent-expired"));
    }
  });

  it("2: not-linked, no-consent and bank-problem of an SB1 bank without settings, each beside a complete import", async () => {
    const consent = CONSENTS["bank-b"];
    const notLinked = await world({ consents: [] });
    const onlyFirst = { ...consent, links: consent.links.slice(0, 1) };
    await saveConsent(notLinked.setup, "bank-b", consentDoc(onlyFirst));
    const first = await besideAnImport(notLinked, at("06:05"));
    expect(first.out.slice(0, 2)).toEqual([done("acc-003", 1), skipped("acc-004", "not-linked")]);
    expect(first.code).toBe(2);

    const second = await besideAnImport(await world({ consents: [] }), at("06:05"));
    expect(second.out.slice(0, 2)).toEqual(both("no-consent"));
    expect(second.code).toBe(2);

    const third = await besideAnImport(await world(), at("06:05"), withBankA);
    expect(third.out).toEqual([skipped("acc-001", "bank-problem"), ...N1, done("acc-005")]);
    expect(third.code).toBe(2);
  });

  it("2: error, when the stored state of an account cannot be read, beside complete imports", async () => {
    const w = await world();
    await command(w, at("06:05"));
    withRaw(w.setup.storePath, (db) => {
      db.exec("UPDATE import_accounts SET document = x'00' WHERE account_id = 'acc-003'");
    });
    const ran = await besideAnImport(w, at("16:05"));
    expect(ran.out.slice(0, 2)).toEqual(["acc-003: error, storage", done("acc-004")]);
    expect(ran.code).toBe(2);
  });

  it("2: one failed part of a fetch, for either part", async () => {
    for (const failing of ["transactions", "balances"] as const) {
      const w = await world();
      w.agg.on = (uid, part) => (uid === "uid-4" && part === failing ? reply(500) : undefined);
      const ran = await command(w, at("06:05"));
      expect(ran.out[0]).toBe(done("acc-003", 1));
      expect(ran.out[1]).toBe(
        failing === "transactions"
          ? "acc-004: fetched, transactions server-error, balance ok; import: transactions none, balance saved"
          : "acc-004: fetched, transactions ok, balance server-error; import: transactions inserted 0 updated 0 events 0 left out 0, balance none",
      );
      expect(ran.code).toBe(2);
    }
  });

  it("2: a failed leftover with not-due, beside a complete import", async () => {
    const w = await world();
    w.agg.items["uid-3"] = [
      { ...COFFEE, transaction_amount: { currency: "EUR", amount: "45.00" } },
    ];
    expect(await command(w, at("06:05"))).toMatchObject({ code: 2 });
    const ran = await besideAnImport(w, at("06:20"));
    // The leftover is the only thing that needs attention: the other two accounts alone would give 0.
    expect(ran.out).toEqual([
      "acc-003: skipped, not-due; leftover: transactions failed unsupported-currency, balance none",
      skipped("acc-004", "not-due"),
      done("acc-005"),
    ]);
    expect(ran.code).toBe(2);
  });

  it("2: a balance that cannot be imported, although the transactions are", async () => {
    const w = await world();
    w.agg.on = (uid, part) =>
      uid === "uid-3" && part === "balances" ? reply(200, { balances: [] }) : undefined;
    const ran = await command(w, at("06:05"));
    expect(ran.out).toEqual([
      "acc-003: fetched, transactions ok, balance ok; import: transactions inserted 1 updated 0 events 0 left out 0, balance failed missing-balance-type",
      done("acc-004"),
    ]);
    expect(ran.code).toBe(2);
  });
});
