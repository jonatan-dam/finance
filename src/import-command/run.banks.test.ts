// T080 import command: what is stored, a renewed consent, a problem of one bank, and responses left over from an
// earlier run (src/import-command/SPEC.md § One bank, § Accounts without a route; criteria IC6, IC7 and IC8).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  bankIn,
  CREDENTIALS,
  CREDENTIALS_C,
  credentialsText,
  damage,
  profileIn,
  putSecret,
  reply,
  withBankC,
  withStore,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  at,
  callsOf,
  command,
  configure,
  consentDoc,
  CONSENTS,
  type Edit,
  importLine,
  done,
  N1,
  rows,
  saveConsent,
  skipped,
  withoutCalls,
  type World,
  world,
} from "../../tests/helpers/import-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
import { storedRecords } from "../ingest/index.js";

afterEach(removeTempDirs);

const PROBLEMS = [skipped("acc-003", "bank-problem"), skipped("acc-004", "bank-problem")];

describe("IC6 what is stored", () => {
  it("the records of the answers, and each balance for the day", async () => {
    const w = await world();
    w.agg.balance["uid-4"] = "-10.50";
    await command(w, at("06:05"));
    await withStore(w.setup, async ({ imports }) => {
      const first = await storedRecords(imports, "acc-003");
      expect(first).toMatchObject({
        ok: true,
        value: [
          {
            accountId: "acc-003",
            status: "booked",
            amount: -4500,
            bookingDate: "2026-03-09",
            description: "COFFEE 1",
          },
        ],
      });
      expect(await storedRecords(imports, "acc-004")).toEqual({ ok: true, value: [] });
      for (const [id, amount] of [
        ["acc-003", 120000],
        ["acc-004", -1050],
      ] as const)
        expect(await imports.balances(id)).toMatchObject({
          ok: true,
          value: [{ day: "2026-03-10", document: { accountId: id, amount, balanceType: "ITAV" } }],
        });
    });
  });

  it("a second command at once sends no request and changes no row", async () => {
    const w = await world();
    await command(w, at("06:05"));
    const before = rows(w.setup);
    const ran = await command(w, at("06:05"));
    expect(ran).toMatchObject({ code: 0, requests: [] });
    expect(ran.out).toEqual([skipped("acc-003", "not-due"), skipped("acc-004", "not-due")]);
    expect(rows(w.setup)).toEqual(before);
  });

  it("a renewed consent, with a new id and new uids, is used by the next command", async () => {
    const w = await world();
    w.agg.on = () => reply(401, { error: "EXPIRED_SESSION" });
    await command(w, at("06:05"));
    w.agg.on = () => undefined;
    const ended = await command(w, at("16:05"));
    expect(ended.out).toEqual([
      skipped("acc-003", "consent-expired"),
      skipped("acc-004", "consent-expired"),
    ]);
    const links = [
      { accountId: "acc-004", uid: "uid-14", matchKey: null },
      { accountId: "acc-003", uid: "uid-13", matchKey: null },
    ];
    const renewed = { ...CONSENTS["bank-b"], id: "a".repeat(32), sessionId: "session-b-2", links };
    await saveConsent(w.setup, "bank-b", consentDoc(renewed));
    const ran = await command(w, at("16:06"));
    expect(ran).toMatchObject({ code: 0, out: [done("acc-003"), done("acc-004")] });
    expect(callsOf(ran)).toEqual([
      "uid-13 transactions",
      "uid-13 balances",
      "uid-14 transactions",
      "uid-14 balances",
    ]);
  });
});

/** `bank-b` and `bank-c` on the route, each with its own credentials and consent. */
async function twoBanks(): Promise<World> {
  const w = await world({ config: [withBankC("after")], consents: ["bank-b", "bank-c"] });
  putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
  return w;
}
const wrongDedup: Edit = (doc) => {
  // Only for bank-b: bank-c gets a copy of the profile without the fault.
  const profiles = doc.profiles as JsonObject;
  profiles["profile-ok"] = structuredClone(profileIn(doc));
  for (const bank of doc.banks as JsonObject[])
    if (bank.id !== "bank-b") bank.profile = "profile-ok";
  profileIn(doc).dedup_fields = ["entry_reference", "no_such_field"];
};
const breakConsent = (w: World): Promise<void> =>
  saveConsent(w.setup, "bank-b", { synthetic: "not a consent document" });
const removeCredentials = ({ setup }: World): void => {
  rmSync(join(setup.secretsDir, CREDENTIALS));
};

/** Each problem of `bank-b` alone: how it comes about, and the lines about it. */
const CASES: readonly (readonly [string, (w: World) => unknown, readonly string[]])[] = [
  [
    "a dedup_fields entry that checkBank refuses",
    (w) => {
      configure(w.setup, withBankC("after"), wrongDedup);
    },
    ["bank-b: unknown-field"],
  ],
  [
    "a missing credentials file",
    removeCredentials,
    ["bank-b: the credentials cannot be used: missing"],
  ],
  [
    "credentials without a key",
    (w) => putSecret(w.setup, CREDENTIALS, "synthetic-app-1\n"),
    ["bank-b: the credentials cannot be used: invalid-credentials"],
  ],
  [
    "a stored consent that is not valid",
    breakConsent,
    ["bank-b: the stored consent cannot be read: stored-invalid"],
  ],
  [
    "a stored consent that the store cannot open",
    (w) => {
      damage(w.setup);
    },
    ["bank-b: the stored consent cannot be read: storage"],
  ],
  [
    "wrong credentials and an invalid stored consent, the credentials first",
    async (w) => {
      removeCredentials(w);
      await breakConsent(w);
    },
    [
      "bank-b: the credentials cannot be used: missing",
      "bank-b: the stored consent cannot be read: stored-invalid",
    ],
  ],
];

describe("IC7 a problem of one bank", () => {
  it.each(CASES)(
    "%s: its line, bank-problem, no request for it, the other bank as usual, and 2",
    async (_name, cause, lines) => {
      const w = await twoBanks();
      await cause(w);
      const ran = await command(w, at("06:05"));
      expect(ran.code).toBe(2);
      expect([...ran.out].sort()).toEqual([...PROBLEMS, done("acc-005")]);
      expect(withoutCalls(ran.err)).toEqual(lines);
      expect(callsOf(ran)).toEqual(["uid-5 transactions", "uid-5 balances"]);
    },
  );

  it("the accounts of a bank that checkBank refuses come after the run, the others in their place", async () => {
    const w = await twoBanks();
    removeCredentials(w);
    expect((await command(w, at("06:05"))).out).toEqual([...PROBLEMS, done("acc-005")]);
    configure(w.setup, withBankC("after"), wrongDedup);
    expect((await command(w, at("06:05"))).out).toEqual([
      skipped("acc-005", "not-due"),
      ...PROBLEMS,
    ]);
  });

  it("of a bank that checkBank refuses, neither the credentials nor the consent is read", async () => {
    const w = await twoBanks();
    removeCredentials(w);
    await breakConsent(w);
    configure(w.setup, withBankC("after"), wrongDedup);
    const ran = await command(w, at("06:05"));
    expect(withoutCalls(ran.err)).toEqual(["bank-b: unknown-field"]);
  });

  it("two banks that name the same missing credentials file have a line each, and bank-problem for both", async () => {
    const w = await world({
      config: [
        withBankC("after"),
        (doc) => {
          for (const bank of doc.banks as JsonObject[])
            bank.credentials_ref = bankIn(doc).credentials_ref ?? null;
        },
      ],
      consents: ["bank-b", "bank-c"],
    });
    removeCredentials(w);
    expect(await command(w, at("06:05"))).toMatchObject({
      code: 2,
      out: [...PROBLEMS, skipped("acc-005", "bank-problem")],
      err: [
        "bank-b: the credentials cannot be used: missing",
        "bank-c: the credentials cannot be used: missing",
      ],
      requests: [],
    });
  });

  it("a bank on the route without an account has no line, and its secret is not read", async () => {
    const w = await world({
      config: [
        withBankC("after"),
        (doc) => {
          doc.accounts = (doc.accounts as JsonObject[]).filter((a) => a.bank !== "bank-c");
        },
      ],
    });
    // The credentials file of bank-c does not exist.
    const ran = await command(w, at("06:05"));
    expect(ran).toMatchObject({ code: 0, out: N1 });
    expect(withoutCalls(ran.err)).toEqual([]);
  });

  it("a consent that is simply not there is no problem of the bank", async () => {
    const w = await world({ config: [withBankC("after")], consents: ["bank-b"] });
    putSecret(w.setup, CREDENTIALS_C, credentialsText("synthetic-app-2"));
    const ran = await command(w, at("06:05"));
    expect(ran).toMatchObject({ code: 2, out: [...N1, skipped("acc-005", "no-consent")] });
    expect(withoutCalls(ran.err)).toEqual([]);
  });
});

describe("IC8 a response left over from an earlier run", () => {
  /** This profile cannot read the answers of the examples: they have no value date and no balance of this type. */
  const unfit: Edit = (doc) => {
    Object.assign(profileIn(doc), { booking_date_field: "value_date", balance_type: "CLBD" });
  };
  /** A world in which the answers for both accounts are stored but not imported. */
  async function withLeftover(): Promise<World> {
    const w = await world({ config: [unfit] });
    const ran = await command(w, at("06:05"));
    expect(ran.out).toEqual([
      "acc-003: fetched, transactions ok, balance ok; import: transactions failed missing-date, balance failed missing-balance-type",
      "acc-004: fetched, transactions ok, balance ok; import: transactions inserted 0 updated 0 events 0 left out 0, balance failed missing-balance-type",
    ]);
    expect(rows(w.setup).import_records).toEqual([]);
    return w;
  }
  const WITH_PROBLEM = [
    `acc-003: skipped, bank-problem; leftover: ${importLine(1)}`,
    "acc-004: skipped, bank-problem; leftover: transactions none, balance saved",
  ];

  it.each(CASES.slice(1))("is imported although the bank has %s", async (_name, cause, lines) => {
    const w = await withLeftover();
    configure(w.setup); // the profile of the examples again
    await cause(w);
    expect(await command(w, at("16:05"))).toMatchObject({
      code: 2,
      out: WITH_PROBLEM,
      err: lines,
      requests: [],
    });
    expect(rows(w.setup).import_records).toHaveLength(1);
    expect(rows(w.setup).balances).toHaveLength(2);
  });

  it("with a problem of checkBank it stays unchanged, and the first command after the repair imports it", async () => {
    const w = await withLeftover();
    const before = rows(w.setup);
    configure(w.setup, wrongDedup);
    expect(await command(w, at("06:20"))).toMatchObject({
      code: 2,
      out: PROBLEMS,
      err: ["bank-b: unknown-field"],
      requests: [],
    });
    expect(rows(w.setup)).toEqual(before);
    configure(w.setup);
    expect(await command(w, at("06:20"))).toMatchObject({
      code: 0,
      out: [
        `acc-003: skipped, not-due; leftover: ${importLine(1)}`,
        "acc-004: skipped, not-due; leftover: transactions none, balance saved",
      ],
      err: [],
      requests: [],
    });
  });
});
