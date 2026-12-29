// T156 consent command: what the examples of `status`, `status --check`, `revoke` and `revoke --forget` for an SB1 bank
// leave open (src/consent-command/SPEC.md § The commands for an SB1 bank and § Details of status and revoke; acceptance
// criteria SL8, SL9 and SL13, and CC15 and CC29 as amended).
import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  BANK,
  currentOf,
  damage,
  END as SESSION_END,
  END_SHOWN,
  failSaves,
  putSecret,
  saveAsOther,
  UNEXPECTED,
  withoutBankB,
  withoutRoute,
  withStore,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docWith,
  END,
  type FactChanges,
  ID,
  newAnswer,
  NOW,
  PLAIN,
  refusal,
  revokedAccess,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  about,
  atReading,
  CHECK,
  checkFailed,
  docIn,
  lasts,
  linked,
  NO_CONSENT,
  otherRoute,
  putClient,
  putSb1Facts,
  REFUSED,
  removeClient,
  rowsOf,
  runSb1,
  sb1World,
  TOKEN_CALL,
  USABLE,
  withSb1Settings,
} from "../../tests/helpers/consent-sb1-commands.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, type Reply, reply } from "../../tests/helpers/sb1.js";
import { readSb1Consent } from "./index.js";

afterEach(removeTempDirs);

const REVOKE = ["revoke", SB1_BANK];
const FORGET = ["revoke", "--forget", SB1_BANK];
const UNREADABLE = `${SB1_BANK}: the stored consent cannot be read: stored-invalid`;
const ACTIVE = `${SB1_BANK}: checked, active until 2026-03-21 11:00`;
const LATER = "2026-04-02T00:00:00.000Z";
const LATER_SHOWN = "2026-04-02 02:00";
const OLD = "2026-03-02T00:00:00.000Z";
const save = (w: World, doc: object): void => {
  saveAsOther(w.setup, () => doc, SB1_BANK);
};

/** A second SB1 bank directly after `bank-a`, with one account. */
const BANK_E = "bank-e";
function withBankE(doc: JsonObject): void {
  const banks = doc.banks as JsonObject[];
  banks.splice(1, 0, { ...banks[0], id: BANK_E, credentials_ref: "secret:bank-e" });
  const accounts = doc.accounts as JsonObject[];
  accounts.push({ ...accounts[0], id: "acc-009", nickname: "nick-acc-009", bank: BANK_E });
}
const docE = () => ({
  ...docWith(PLAIN, {
    refreshToken: "RT-E",
    links: [{ accountId: "acc-009", accountKey: "K-9", matchKey: null }],
  }),
});
const SHOWN_E = [`${BANK_E}: usable until 2026-03-21 11:00`, `${BANK_E}: acc-009 linked`];
const ACTIVE_E = `${BANK_E}: checked, active until 2026-03-21 11:00`;

describe("SL13 each reason not to ask the bank gives its line, and only the first in the order of step 5", () => {
  /** From the last reason to the first: each world has all reasons up to its own, so an earlier one hides the rest. */
  const REASONS = [
    { kind: "invalid-credentials", secret: "one-line-only\n", facts: {} },
    { kind: "missing", secret: null, facts: {} },
    { kind: "bank-key-missing", secret: null, facts: { "api.bank_parameter": "syn_bank" } },
    {
      kind: "fact-invalid sb1.personal_client.api.grant_refused_codes",
      secret: null,
      facts: { "api.bank_parameter": "syn_bank", "api.grant_refused_codes": "a a" },
    },
    {
      kind: "fact-unknown sb1.personal_client.api.token_url",
      secret: null,
      facts: {
        "api.bank_parameter": "syn_bank",
        "api.grant_refused_codes": "a a",
        "api.token_url": "unknown",
      },
    },
    { kind: "facts-unreadable", secret: null, facts: null },
    { kind: "config-missing", secret: null, facts: null, settings: false },
  ] satisfies readonly {
    kind: string;
    secret: string | null;
    facts: FactChanges | null;
    settings?: boolean;
  }[];

  it.each(REASONS)("$kind", async ({ kind, secret, facts, ...rest }) => {
    const w = await sb1World({
      config: (doc) => {
        withoutRoute(doc);
        if ("settings" in rest) doc.adapters = {};
      },
    });
    if (facts === null) rmSync(w.setup.factsPath);
    else putSb1Facts(w.setup, facts);
    removeClient(w.setup);
    if (secret !== null) putSecret(w.setup, SB1_BANK, secret);
    const rows = rowsOf(w);
    const ran = await runSb1(w, CHECK);
    expect(ran.err).toEqual([checkFailed(kind)]);
    expect(ran.out).toEqual(USABLE);
    expect(ran.calls).toEqual([]);
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(2);
  });

  it("a bank_key that the login needs is sent under the name of the fact", async () => {
    const w = await sb1World({
      facts: { "api.bank_parameter": "syn_bank" },
      config: (doc) => {
        const [bank] = doc.banks as JsonObject[];
        if (bank !== undefined) bank.bank_key = "bank-x";
      },
    });
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([]);
    expect(about(ran.out)).toEqual([...USABLE, ACTIVE]);
  });
});

describe("SL8 a failure of one bank does not stop the check of the next one", () => {
  const twoBanks = (answer?: (w: World) => Reply) =>
    sb1World({
      config: withBankE,
      others: { [BANK_E]: docE(), [BANK]: { ...emptyDoc(), current: currentOf() } },
      open: { "S-1": SESSION_END },
      ...(answer === undefined ? {} : { answer }),
    });
  const NEXT = [...SHOWN_E, ACTIVE_E];
  const NEXT_B = [
    `${BANK}: usable until ${END_SHOWN}`,
    ...linked(BANK),
    `${BANK}: checked, active until ${END_SHOWN}`,
  ];

  it("before its request: the credentials are missing", async () => {
    const w = await twoBanks();
    removeClient(w.setup);
    putClient(w.setup, PLAIN, BANK_E);
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([checkFailed("missing")]);
    expect(ran.out).toEqual([...USABLE, ...NEXT, ...NEXT_B]);
    expect(ran.calls).toEqual([TOKEN_CALL, "GET S-1"]);
    expect(ran.code).toBe(2);
  });

  it("during its request: the bank gives 503", async () => {
    let requests = 0;
    const w = await twoBanks(() => ((requests += 1) === 1 ? reply(503) : newAnswer()));
    putClient(w.setup, PLAIN, BANK_E);
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([checkFailed("server-error 503")]);
    expect(ran.out).toEqual([...USABLE, ...NEXT, ...NEXT_B]);
    expect(ran.calls).toEqual([TOKEN_CALL, TOKEN_CALL, "GET S-1"]);
    expect(ran.code).toBe(2);
  });

  it("its document cannot be read, or is of the other route", async () => {
    for (const [doc, line] of [
      [{ route: "sb1" }, UNREADABLE],
      [docD(), otherRoute()],
    ] as const) {
      const w = await twoBanks();
      putClient(w.setup, PLAIN, BANK_E);
      removeClient(w.setup);
      save(w, doc);
      const ran = await runSb1(w, CHECK);
      expect(ran.said).toEqual([line]);
      expect(ran.out).toEqual([...NEXT, ...NEXT_B]);
      expect(ran.code).toBe(2);
    }
  });

  it("after a stop signal during the first request that refresh is finished, and no other bank is asked", async () => {
    const w = await twoBanks((world) => {
      world.signal.stopped = true;
      return newAnswer();
    });
    putClient(w.setup, PLAIN, BANK_E);
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual(["stopped by a signal"]);
    expect(ran.out).toEqual([...USABLE, ACTIVE, ...SHOWN_E, ...NEXT_B.slice(0, 3)]);
    expect(ran.calls).toEqual([TOKEN_CALL]);
    expect(docIn(w)).toEqual(docWith(PLAIN, { refreshToken: PLAIN.next }));
    expect(docIn(w, BANK_E)).toEqual(docE());
    expect(ran.code).toBe(2);
  });

  it("a stop signal is not reported when no bank needs a request", async () => {
    const w = await sb1World({ doc: revokedAccess(LATER) });
    let readings = 0;
    const ran = await runSb1(w, CHECK, { stopped: () => (readings += 1) > 1 });
    expect(ran.err).toEqual([]);
    expect(about(ran.out)).toEqual([...NO_CONSENT, lasts(SB1_BANK, LATER_SHOWN)]);
    expect(ran.code).toBe(0);
  });
});

describe("SL8 a bank that needs no request", () => {
  it.each([
    ["without current", revokedAccess(OLD, LATER), [...NO_CONSENT, lasts(SB1_BANK, LATER_SHOWN)]],
    [
      "with a refresh token that is null",
      docWith(PLAIN, { refreshToken: null, validUntil: NOW }, { mayBeOpen: [OLD] }),
      REFUSED,
    ],
    ["with an empty document", revokedAccess(), NO_CONSENT],
  ])("%s: no request, no credentials, no facts, no change", async (_, doc, lines) => {
    const w = await sb1World({ doc, config: withoutRoute });
    removeClient(w.setup);
    rmSync(w.setup.factsPath);
    const rows = rowsOf(w);
    const ran = await runSb1(w, CHECK);
    expect(ran.err).toEqual([]);
    expect(ran.out).toEqual(lines);
    expect(ran.calls).toEqual([]);
    // Expired entries stay too.
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(0);
  });
});

describe("SL13 other results of the refresh", () => {
  it.each([
    ["rate-limited", () => reply(429, "", { "retry-after": "60" })],
    ["network", () => failure("timeout")],
    ["invalid-response", () => reply(200, "not json")],
    ["client-error 404", () => reply(404)],
  ])("check failed: %s", async (kind, answer) => {
    const w = await sb1World({ answer });
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([checkFailed(kind)]);
    expect(about(ran.out)).toEqual(USABLE);
    expect(ran.calls).toEqual([TOKEN_CALL]);
    expect(docIn(w)).toEqual(docWith(PLAIN));
    expect(ran.code).toBe(2);
  });

  it("not-saved: the new token cannot be saved in 5 tries", async () => {
    const w = await sb1World({
      answer: (world) => {
        failSaves(world.setup);
        return newAnswer();
      },
    });
    const sleeps: number[] = [];
    const ran = await runSb1(w, CHECK, {
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
    });
    expect(ran.said).toEqual([checkFailed("not-saved")]);
    expect(about(ran.out)).toEqual(USABLE);
    expect(sleeps).toEqual([1000, 1000, 1000, 1000]);
    expect(docIn(w)).toMatchObject({ current: { refreshToken: PLAIN.sent }, refreshing: {} });
    expect(ran.code).toBe(2);
  });

  it("storage: the claim cannot be saved, and nothing is sent", async () => {
    const w = await sb1World();
    failSaves(w.setup);
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([checkFailed("storage")]);
    expect(about(ran.out)).toEqual(USABLE);
    expect(ran.calls).toEqual([]);
    expect(ran.code).toBe(2);
  });

  // The second reading of the stop signal is step 3: after the load of step 1 and before the refresh.
  it.each([
    ["no-consent", revokedAccess(END), [...NO_CONSENT, lasts()], [checkFailed("no-consent")], 2],
    ["conflict", docWith(PLAIN, { id: "b".repeat(32) }), USABLE, [checkFailed("conflict")], 2],
    [
      "consent-expired, because another process was refused",
      docWith(PLAIN, { refreshToken: null, validUntil: NOW }),
      [...REFUSED, `${SB1_BANK}: checked, not active`],
      [],
      0,
    ],
  ] as const)(
    "%s: another process saves between the load and the refresh",
    async (_, doc, lines, said, code) => {
      const w = await sb1World();
      const stopped = atReading(2, () => {
        save(w, doc);
      });
      const ran = await runSb1(w, CHECK, { stopped });
      expect(ran.said).toEqual(said);
      expect(about(ran.out)).toEqual(lines);
      expect(ran.calls).toEqual([]);
      expect(docIn(w)).toEqual(doc);
      expect(ran.code).toBe(code);
    },
  );

  it("a document that is of the other route after the request: its line, and no line of status", async () => {
    const w = await sb1World({
      answer: (world) => {
        save(world, docD());
        return newAnswer();
      },
    });
    const ran = await runSb1(w, CHECK);
    expect(ran.said.filter((line) => line === otherRoute())).toHaveLength(1);
    expect(about(ran.out)).toEqual([]);
    expect(docIn(w)).toEqual(docD());
    expect(ran.code).toBe(2);
  });

  it("a document that cannot be read after the request: its line once, and no line of status", async () => {
    const w = await sb1World({
      answer: (world) => {
        damage(world.setup, SB1_BANK);
        return newAnswer();
      },
    });
    const ran = await runSb1(w, CHECK);
    const line = `${SB1_BANK}: the stored consent cannot be read: storage`;
    expect(ran.said.filter((said) => said === line)).toHaveLength(1);
    expect(about(ran.out)).toEqual([]);
    expect(ran.code).toBe(2);
  });

  it.each([
    ["1 ms before the end", "2026-03-21T09:59:59.999Z", [...USABLE, ACTIVE]],
    [
      "at the end",
      END,
      [
        `${SB1_BANK}: expired on 2026-03-21 11:00`,
        ...linked(),
        `${SB1_BANK}: checked, active after the end that the app counts`,
      ],
    ],
  ])("%s the line about the check follows the counted end", async (_, at, lines) => {
    const w = await sb1World({ at });
    const ran = await runSb1(w, CHECK);
    expect(about(ran.out)).toEqual(lines);
    expect(ran.code).toBe(0);
  });

  it("the check keeps the id and the links, and the access that may last is the last line but one", async () => {
    const w = await sb1World({ doc: docWith(PLAIN, {}, { mayBeOpen: [LATER, END, OLD] }) });
    const ran = await runSb1(w, CHECK);
    expect(about(ran.out)).toEqual([...USABLE, lasts(SB1_BANK, LATER_SHOWN), ACTIVE]);
    expect(docIn(w)).toEqual(
      docWith(PLAIN, { id: ID, refreshToken: PLAIN.next }, { mayBeOpen: [LATER, END] }),
    );
  });
});

describe("SL13 the other-route line of T9 with status --check", () => {
  it("is written without a request and without reading the credentials", async () => {
    const w = await sb1World({ doc: null, others: { [BANK]: docWith(PLAIN) } });
    putSecret(w.setup, "enable-banking-app", "not a key\n");
    const rows = rowsOf(w);
    const ran = await runSb1(w, CHECK);
    expect(ran.err).toEqual([otherRoute(BANK)]);
    expect(ran.out).toEqual(NO_CONSENT);
    expect(ran.calls).toEqual([]);
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(2);
  });
});

describe("SL13 exceptions", () => {
  it("http throws during the refresh: unexpected error and 2, and the claim is still stored", async () => {
    const w = await sb1World({
      answer: () => {
        throw new Error("synthetic");
      },
    });
    const ran = await runSb1(w, CHECK);
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.code).toBe(2);
    expect(docIn(w)).toEqual({
      ...docWith(PLAIN),
      refreshing: {
        claim: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
        until: "2026-03-11T10:11:00.000Z",
      },
    });
  });

  it("randomBytes throws before anything was sent or saved: unexpected error and 1, no change", async () => {
    const w = await sb1World();
    const rows = rowsOf(w);
    const ran = await runSb1(w, CHECK, {
      randomBytes: () => {
        throw new Error("synthetic");
      },
    });
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.calls).toEqual([]);
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(1);
  });

  it("randomBytes throws at the second bank: 2, because the first one was refreshed", async () => {
    const w = await sb1World({ config: withBankE, others: { [BANK_E]: docE() } });
    putClient(w.setup, PLAIN, BANK_E);
    let calls = 0;
    const ran = await runSb1(w, CHECK, {
      randomBytes: (count) => {
        calls += 1;
        // Two for each refresh.
        if (calls > 2) throw new Error("synthetic");
        return new Uint8Array(count).fill(calls);
      },
    });
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.calls).toEqual([TOKEN_CALL]);
    expect(docIn(w, BANK_E)).toEqual(docE());
    expect(ran.code).toBe(2);
  });
});

describe("SL9 revoke", () => {
  it("when the change fails, the consent is still there for an import", async () => {
    const w = await sb1World();
    failSaves(w.setup);
    const ran = await runSb1(w, REVOKE);
    expect(ran.said).toEqual([`${SB1_BANK}: not saved: storage`]);
    expect(ran.code).toBe(2);
    const read = await withStore(w.setup, ({ consents }) =>
      readSb1Consent(consents, SB1_BANK, ["acc-001"]),
    );
    expect(read).toEqual({
      ok: true,
      value: {
        consent: { id: ID, validUntil: new Date(END) },
        links: [{ accountId: "acc-001", accountKey: "K-1" }],
      },
    });
  });

  it("clears a claim and a login that is not linked, and keeps the earlier ends", async () => {
    const w = await sb1World({
      doc: docWith(
        PLAIN,
        {},
        {
          refreshing: { claim: "c".repeat(32), until: "2026-03-11T10:11:00.000Z" },
          unlinked: { refreshToken: "RT-0", validUntil: "2026-03-30T10:00:00.000Z" },
          mayBeOpen: [OLD, LATER],
        },
      ),
    });
    const ran = await runSb1(w, REVOKE);
    expect(ran.out).toEqual([...NO_CONSENT, lasts(SB1_BANK, LATER_SHOWN)]);
    expect(docIn(w)).toEqual(revokedAccess(LATER, END));
    expect(ran.code).toBe(0);
  });

  it("takes a login out of use that was saved after the start", async () => {
    const w = await sb1World({ doc: revokedAccess(END) });
    const stopped = atReading(1, () => {
      save(w, docWith(PLAIN, { validUntil: LATER }, { mayBeOpen: [END] }));
    });
    const ran = await runSb1(w, REVOKE, { stopped });
    expect(ran.out).toEqual([...NO_CONSENT, lasts(SB1_BANK, LATER_SHOWN)]);
    expect(docIn(w)).toEqual(revokedAccess(END, LATER));
    expect(ran.code).toBe(0);
  });

  it("reads no stop signal after the start", async () => {
    const w = await sb1World();
    let readings = 0;
    const ran = await runSb1(w, REVOKE, { stopped: () => (readings += 1) > 1 });
    expect(ran.err).toEqual([]);
    expect(docIn(w)).toEqual(revokedAccess(END));
    expect(ran.code).toBe(0);
  });

  it.each([
    ["the empty document of its own route", revokedAccess()],
    ["the empty document of the other route", emptyDoc()],
  ])("%s counts as empty for revoke and revoke --forget", async (_, doc) => {
    for (const args of [REVOKE, FORGET]) {
      const w = await sb1World({ doc });
      const rows = rowsOf(w);
      const ran = await runSb1(w, args);
      expect(ran.err).toEqual([]);
      expect(ran.out).toEqual([`${SB1_BANK}: nothing is stored`]);
      expect(rowsOf(w)).toEqual(rows);
      expect(ran.code).toBe(0);
    }
  });

  it.each([
    ["the config has no such bank", ["revoke", "bank-x"], "unknown"],
    ["the document is not valid", REVOKE, UNREADABLE],
    ["a stop signal came during the start", REVOKE, "stopped by a signal"],
  ])("refuses with 1 when %s", async (_, args, line) => {
    const w = await sb1World(line === UNREADABLE ? { doc: { route: "sb1" } } : {});
    w.signal.stopped = line === "stopped by a signal";
    const rows = rowsOf(w);
    const ran = await runSb1(w, args);
    const unknown = "the bank is not in the config, or does not use the aggregator";
    expect(ran.err).toEqual([line === "unknown" ? unknown : line]);
    expect(ran.out).toEqual([]);
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(1);
  });
});

describe("SL9 revoke --forget", () => {
  const REMOVED = `${SB1_BANK}: removed from the store`;

  it.each([
    [
      "the latest end, also when it is in mayBeOpen",
      docWith(PLAIN, {}, { mayBeOpen: [LATER, OLD] }),
      [REMOVED, lasts(SB1_BANK, LATER_SHOWN)],
    ],
    [
      "the end of current when it is the latest",
      docWith(PLAIN, {}, { mayBeOpen: ["2026-03-15T10:00:00.000Z"] }),
      [REMOVED, lasts()],
    ],
    ["no line when all has ended", docWith(PLAIN, { validUntil: OLD }), [REMOVED]],
    [
      "no line for a current whose token the bank has refused",
      docWith(PLAIN, { refreshToken: null }),
      [REMOVED],
    ],
  ])("%s", async (_, doc, lines) => {
    const w = await sb1World({ doc });
    const ran = await runSb1(w, FORGET);
    expect(ran.err).toEqual([]);
    expect(ran.out).toEqual(lines);
    expect(docIn(w)).toEqual(emptyDoc());
    expect(ran.code).toBe(0);
  });

  it("speaks about the document that was replaced, not the one at the start", async () => {
    for (const [doc, line] of [
      [docWith(PLAIN, { validUntil: LATER }), lasts(SB1_BANK, LATER_SHOWN)],
      [docD(), `${SB1_BANK}: sessions that may be open until 2026-05-30 12:00: 1`],
    ] as const) {
      const w = await sb1World();
      const stopped = atReading(1, () => {
        save(w, doc);
      });
      const ran = await runSb1(w, FORGET, { stopped });
      expect(ran.out).toEqual([REMOVED, line]);
      expect(docIn(w)).toEqual(emptyDoc());
      expect(ran.code).toBe(0);
    }
  });
});

describe("SL13 give for an SB1 bank", () => {
  it("is refused with the message of step 3, without a question, a request or a change", async () => {
    const w = await sb1World();
    const rows = rowsOf(w);
    const ran = await runSb1(w, ["give", SB1_BANK]);
    expect(ran.err).toEqual(["the bank is not in the config, or does not use the aggregator"]);
    expect(ran.out).toEqual([]);
    expect(ran.asked).toEqual([]);
    expect(ran.calls).toEqual([]);
    expect(rowsOf(w)).toEqual(rows);
    expect(ran.code).toBe(1);
  });
});

describe("CC15 no bank uses the aggregator", () => {
  const NO_BANK = "no bank uses the aggregator";

  it("is not written when an SB1 bank is the only one, and is written without a bank on either route", async () => {
    for (const args of [["status"], CHECK]) {
      const only = await sb1World({ config: withoutRoute });
      expect((await runSb1(only, args)).out).not.toContain(NO_BANK);
      const none = await sb1World({
        doc: null,
        config: (doc) => {
          withoutBankB(doc);
          doc.banks = (doc.banks as JsonObject[]).filter((bank) => bank.id !== SB1_BANK);
          doc.accounts = (doc.accounts as JsonObject[]).filter((a) => a.bank !== SB1_BANK);
          withSb1Settings(doc);
        },
      });
      const ran = await runSb1(none, args);
      expect(ran.out).toEqual([NO_BANK]);
      expect(ran.code).toBe(0);
    }
  });
});

describe("SL8 the refusal of the bank", () => {
  it("after the counted end keeps that end", async () => {
    const w = await sb1World({ at: "2026-03-25T10:00:00.000Z", answer: () => refusal() });
    const ran = await runSb1(w, CHECK);
    expect(about(ran.out)).toEqual([
      `${SB1_BANK}: expired on 2026-03-21 11:00`,
      ...linked(),
      `${SB1_BANK}: checked, not active`,
    ]);
    expect(docIn(w)).toEqual(docWith(PLAIN, { refreshToken: null }));
    expect(ran.code).toBe(0);
  });
});
