// T156 consent command: the examples T1 to T17 and R6 to R19 of `status`, `status --check`, `revoke` and
// `revoke --forget` (src/consent-command/SPEC.md § Synthetic examples of this section, "Commands without a login";
// acceptance criteria SL7, SL8, SL9, SL12 and SL13). Each runs with the texts of the SPEC, and again with markers:
// `runSb1` checks after every run that no line and no file of the store directory holds one of them, or a claim.
import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ADDRESS,
  BANK,
  currentOf,
  END as SESSION_END,
  END_SHOWN,
  failSaves,
  good,
  NOW as GIVE_DAY,
  OPEN_THIS,
  type Ran,
  saveAsOther,
  stored,
  withoutRoute,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  CLAIM_END,
  docWith,
  END,
  ID,
  newAnswer,
  NOW,
  OTHER_CLAIM,
  PLAIN,
  refusal,
  revokedAccess,
  SB1_BANK,
  type Texts,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  about,
  AFTER_END,
  atReading,
  CHECK,
  checkFailed,
  docIn,
  lasts,
  linked,
  MARKED,
  NO_CONSENT,
  notLinked,
  otherRoute,
  putClient,
  REFUSED,
  removeClient,
  rowsOf,
  runSb1,
  sb1World,
  type Sb1WorldOptions,
  TOKEN_CALL,
  USABLE,
} from "../../tests/helpers/consent-sb1-commands.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { reply } from "../../tests/helpers/sb1.js";

afterEach(removeTempDirs);

const STATUS = ["status"];
const REVOKE = ["revoke", SB1_BANK];
const FORGET = ["revoke", "--forget", SB1_BANK];
const ANOTHER_ID = expect.stringMatching(/^(?!0{30}a1$)[0-9a-f]{32}$/) as string;
/** The document of F1 and of F4. */
const refreshed = (t: Texts) => docWith(t, { refreshToken: t.next });
const refusedDoc = (t: Texts) => docWith(t, { refreshToken: null, validUntil: NOW });
/** The lines of `bank-b` without a consent, and with the one of `currentOf`. */
const NONE_B = [`${BANK}: no consent`, ...notLinked(BANK)];
const USABLE_B = [`${BANK}: usable until ${END_SHOWN}`, ...linked(BANK)];
/** What another process saves at once. */
const saveInstead = (w: World, doc: object, bankId: string = SB1_BANK): void => {
  saveAsOther(w.setup, () => doc, bankId);
};

type Example = {
  readonly name: string;
  readonly args: readonly string[];
  readonly world?: (t: Texts) => Sb1WorldOptions;
  /** Changes the world after its setup. */
  readonly before?: (w: World, t: Texts) => void;
  readonly run?: (w: World, t: Texts) => Parameters<typeof runSb1>[2];
  /** Every line on stdout, and every line on stderr that is not of the adapter's log. */
  readonly out: readonly string[];
  readonly said?: readonly string[];
  readonly calls?: readonly string[];
  readonly code: 0 | 1 | 2;
  /** The document of a bank afterwards; without it no row has changed. */
  readonly stored?: (t: Texts) => object;
  /** The bank of `stored`, when it is not `bank-a`. */
  readonly bank?: string;
  /** How many claims `runSb1` finds in the store and searches for; without it one for each refresh. */
  readonly claims?: number;
};

const EXAMPLES: readonly Example[] = [
  {
    name: "T1 status of a usable access",
    args: STATUS,
    out: [...USABLE, ...NONE_B],
    code: 0,
  },
  {
    name: "T2 status with an empty store",
    args: STATUS,
    world: () => ({ doc: null }),
    out: [...NO_CONSENT, ...NONE_B],
    code: 0,
  },
  {
    name: "T3 the check refreshes once and stores the new token",
    args: CHECK,
    out: [...USABLE, `${SB1_BANK}: checked, active until 2026-03-21 11:00`, ...NONE_B],
    calls: [TOKEN_CALL],
    code: 0,
    stored: refreshed,
  },
  {
    name: "T4 the check after the counted end finds an access that still works",
    args: CHECK,
    world: () => ({ at: AFTER_END }),
    out: [
      `${SB1_BANK}: expired on 2026-03-21 11:00`,
      ...linked(),
      `${SB1_BANK}: checked, active after the end that the app counts`,
      ...NONE_B,
    ],
    calls: [TOKEN_CALL],
    code: 0,
    stored: refreshed,
  },
  {
    name: "T5 the bank refuses the refresh token",
    args: CHECK,
    world: (t) => ({ answer: () => refusal(t) }),
    out: [...REFUSED, `${SB1_BANK}: checked, not active`, ...NONE_B],
    calls: [TOKEN_CALL],
    code: 0,
    stored: refusedDoc,
  },
  {
    name: "T6 the fact of the token address is unknown",
    args: CHECK,
    world: () => ({ facts: { "api.token_url": "unknown" } }),
    out: [...USABLE, ...NONE_B],
    said: [checkFailed("fact-unknown sb1.personal_client.api.token_url")],
    code: 2,
  },
  {
    name: "T7 the bank gives 503",
    args: CHECK,
    world: (t) => ({ answer: () => reply(503, { note: t.bankText }) }),
    out: [...USABLE, ...NONE_B],
    said: [checkFailed("server-error 503")],
    calls: [TOKEN_CALL],
    code: 2,
    stored: (t) => docWith(t),
  },
  {
    name: "T8 a document of the aggregator's route is stored for the SB1 bank",
    args: STATUS,
    world: () => ({ doc: docD() }),
    out: NONE_B,
    said: [otherRoute()],
    code: 2,
  },
  {
    name: "T9 a document of the SB1 route is stored for the aggregator bank",
    args: STATUS,
    world: (t) => ({ doc: null, others: { [BANK]: docWith(t) } }),
    out: NO_CONSENT,
    said: [otherRoute(BANK)],
    code: 2,
  },
  {
    name: "T10 a document of the SB1 route is stored for a bank that is not in the config",
    args: STATUS,
    world: (t) => ({ doc: null, others: { "bank-x": docWith(t) } }),
    out: [...NO_CONSENT, ...NONE_B, "bank-x: stored, but not in the config"],
    code: 0,
  },
  {
    name: "T11 another process refreshes now",
    args: CHECK,
    world: (t) => ({
      doc: docWith(t, {}, { refreshing: { claim: OTHER_CLAIM, until: CLAIM_END } }),
    }),
    out: [...USABLE, ...NONE_B],
    said: [checkFailed("busy")],
    code: 2,
    claims: 1,
  },
  {
    name: "T12 the token was refused before: no request, and the missing credentials do not matter",
    args: CHECK,
    world: (t) => ({ doc: refusedDoc(t) }),
    before: (w) => {
      removeClient(w.setup);
    },
    out: [...REFUSED, ...NONE_B],
    code: 0,
  },
  {
    name: "T13 no adapters.sb1, no facts file and no aggregator bank",
    args: CHECK,
    world: () => ({
      config: (doc) => {
        withoutRoute(doc);
        doc.adapters = {};
      },
    }),
    before: (w) => {
      rmSync(w.setup.factsPath);
    },
    out: USABLE,
    said: [checkFailed("config-missing")],
    code: 2,
  },
  {
    name: "T14 the refresh gives a new period after the counted end",
    args: CHECK,
    world: () => ({ at: AFTER_END, facts: { refresh_rolls_forward: "yes" } }),
    out: [
      `${SB1_BANK}: usable until 2026-04-14 12:00`,
      ...linked(),
      `${SB1_BANK}: checked, active until 2026-04-14 12:00`,
      ...NONE_B,
    ],
    calls: [TOKEN_CALL],
    code: 0,
    stored: (t) =>
      docWith(t, {
        id: ANOTHER_ID,
        refreshToken: t.next,
        validUntil: "2026-04-14T10:00:00.000Z",
      }),
  },
  {
    name: "T15 the access is revoked during the request",
    args: CHECK,
    world: (t) => ({
      answer: (w) => {
        saveInstead(w, revokedAccess(END));
        return newAnswer(t);
      },
    }),
    out: [...NO_CONSENT, lasts(), ...NONE_B],
    said: [checkFailed("conflict")],
    calls: [TOKEN_CALL],
    code: 2,
    stored: () => revokedAccess(END, END),
  },
  {
    name: "T16 a stop signal right after the start",
    args: CHECK,
    world: () => ({
      others: { [BANK]: { ...emptyDoc(), current: currentOf() } },
      open: { "S-1": SESSION_END },
    }),
    run: () => {
      let readings = 0;
      return { stopped: () => (readings += 1) > 1 };
    },
    out: [...USABLE, ...USABLE_B],
    said: ["stopped by a signal"],
    code: 2,
  },
  {
    name: "T17 an empty document of the other route counts as empty for both banks",
    args: STATUS,
    world: () => ({ doc: emptyDoc(), others: { [BANK]: revokedAccess() } }),
    before: (w) => {
      saveInstead(w, emptyDoc());
      saveInstead(w, revokedAccess(), BANK);
      expect([stored(w.setup, SB1_BANK).revision, stored(w.setup).revision]).toEqual([2, 2]);
    },
    out: [...NO_CONSENT, ...NONE_B],
    code: 0,
  },
  {
    name: "R6 revoke takes the access out of use and says until when it may last",
    args: REVOKE,
    out: [...NO_CONSENT, lasts()],
    code: 0,
    stored: () => revokedAccess(END),
  },
  {
    name: "R7 revoke after the bank has refused the token",
    args: REVOKE,
    world: (t) => ({ doc: refusedDoc(t) }),
    out: NO_CONSENT,
    code: 0,
    stored: () => revokedAccess(),
  },
  {
    name: "R8 revoke with an empty store",
    args: REVOKE,
    world: () => ({ doc: null }),
    out: [`${SB1_BANK}: nothing is stored`],
    code: 0,
  },
  {
    name: "R9 revoke --forget",
    args: FORGET,
    out: [`${SB1_BANK}: removed from the store`, lasts()],
    code: 0,
    stored: emptyDoc,
  },
  {
    name: "R10 revoke refuses a document of the other route",
    args: REVOKE,
    world: () => ({ doc: docD() }),
    out: [],
    said: [otherRoute()],
    code: 1,
  },
  {
    name: "R11 revoke --forget removes a document of the other route",
    args: FORGET,
    world: () => ({ doc: docD() }),
    out: [
      `${SB1_BANK}: removed from the store`,
      `${SB1_BANK}: sessions that may be open until 2026-05-30 12:00: 1`,
    ],
    code: 0,
    stored: emptyDoc,
  },
  {
    name: "R12 revoke of an aggregator bank refuses a document of the SB1 route",
    args: ["revoke", BANK],
    world: (t) => ({ doc: null, others: { [BANK]: docWith(t) } }),
    out: [],
    said: [otherRoute(BANK)],
    code: 1,
  },
  {
    name: "R13 give for an aggregator bank refuses a document of the SB1 route and asks nothing",
    args: ["give", BANK],
    world: (t) => ({ doc: null, others: { [BANK]: docWith(t) } }),
    out: [],
    said: [otherRoute(BANK)],
    code: 1,
  },
  {
    name: "R14 revoke --forget of an aggregator bank removes a document of the SB1 route",
    args: ["revoke", "--forget", BANK],
    world: (t) => ({ doc: null, others: { [BANK]: docWith(t) } }),
    out: [`${BANK}: removed from the store`, lasts(BANK)],
    code: 0,
    stored: emptyDoc,
    bank: BANK,
  },
  {
    name: "R15 every save of revoke fails",
    args: REVOKE,
    before: (w) => {
      failSaves(w.setup);
    },
    out: USABLE,
    said: [`${SB1_BANK}: not saved: storage`],
    code: 2,
  },
  {
    name: "R16 a document of the other route is saved after the start of revoke",
    args: REVOKE,
    run: (w) => ({
      stopped: atReading(1, () => {
        saveInstead(w, docD());
      }),
    }),
    out: [],
    said: [`${SB1_BANK}: not saved: conflict`, otherRoute()],
    code: 2,
    stored: docD,
  },
  {
    name: "R17 revoke after the counted end",
    args: REVOKE,
    world: () => ({ at: AFTER_END }),
    out: NO_CONSENT,
    code: 0,
    stored: () => revokedAccess(),
  },
  {
    name: "R18 revoke --forget of a bank that is not in the config",
    args: ["revoke", "--forget", "bank-x"],
    world: (t) => ({ doc: null, others: { "bank-x": docWith(t) } }),
    out: ["bank-x: removed from the store", lasts("bank-x")],
    code: 0,
    stored: emptyDoc,
    bank: "bank-x",
  },
  {
    name: "R19 the first consent of an aggregator bank over an empty document of the SB1 route",
    args: ["give", BANK],
    world: () => ({ doc: null, at: GIVE_DAY, others: { [BANK]: revokedAccess() } }),
    run: () => ({ answers: [good, "1", "1", "y"] }),
    out: [OPEN_THIS, ADDRESS, ...USABLE_B],
    calls: ["POST /auth", "POST /sessions"],
    code: 0,
    stored: () => ({
      ...emptyDoc(),
      current: { ...currentOf(), id: expect.stringMatching(/^[0-9a-f]{32}$/) as string },
    }),
    bank: BANK,
  },
];

async function play(example: Example, texts: Texts): Promise<Ran> {
  const w = await sb1World({ texts, ...example.world?.(texts) });
  example.before?.(w, texts);
  const rows = rowsOf(w);
  const ran = await runSb1(w, example.args, { texts, ...example.run?.(w, texts) });
  expect(ran.said).toEqual(example.said ?? []);
  expect(ran.out).toEqual(example.out);
  expect(ran.calls).toEqual(example.calls ?? []);
  expect(ran.asked).toHaveLength(example.bank === BANK && example.args[0] === "give" ? 4 : 0);
  if (example.stored === undefined) expect(rowsOf(w)).toEqual(rows);
  else expect(docIn(w, example.bank)).toEqual(example.stored(texts));
  expect(ran.code).toBe(example.code);
  // SL12: every claim was found, so `runSb1` has searched the lines and the files for it.
  const refreshes = ran.calls.filter((call) => call === TOKEN_CALL).length;
  expect(w.claims.size).toBe(example.claims ?? refreshes);
  return ran;
}

describe("SL7, SL8, SL9, SL13: T1 to T17 and R6 to R19", () => {
  it.each(EXAMPLES)("$name", async (example) => {
    await play(example, PLAIN);
  });
});

describe("SL12 secrecy: no line and no file of the store directory holds a marker or a claim", () => {
  it.each(EXAMPLES)("$name", async (example) => {
    await play(example, MARKED);
  });
});

describe("SL7 plain status needs nothing of the route", () => {
  it.each(["T1", "T2", "T8", "T9", "T10"])(
    "%s without adapters.sb1, the facts file and the credentials",
    async (id) => {
      const example = EXAMPLES.find(({ name }) => name.startsWith(`${id} `));
      if (example === undefined) throw new Error(`no example ${id}`);
      await play(
        {
          ...example,
          world: (t) => ({
            ...example.world?.(t),
            config: (doc) => {
              delete (doc.adapters as Record<string, unknown>).sb1;
            },
          }),
          before: (w) => {
            rmSync(w.setup.factsPath);
            removeClient(w.setup);
          },
        },
        PLAIN,
      );
    },
  );
});

describe("SL9 revoke and forget need no facts file and no credentials", () => {
  it.each(["R6", "R7", "R8", "R9", "R10", "R11"])("%s", async (id) => {
    const example = EXAMPLES.find(({ name }) => name.startsWith(`${id} `));
    if (example === undefined) throw new Error(`no example ${id}`);
    await play(
      {
        ...example,
        world: (t) => ({
          ...example.world?.(t),
          config: (doc) => {
            delete (doc.adapters as Record<string, unknown>).sb1;
          },
        }),
        before: (w) => {
          rmSync(w.setup.factsPath);
          removeClient(w.setup);
        },
      },
      PLAIN,
    );
  });
});

describe("SL13 the log of a refresh", () => {
  it("one call line per refresh, before the lines of the bank, and the client of the secret is sent", async () => {
    const w = await sb1World();
    putClient(w.setup, { ...PLAIN, clientId: "client-2" });
    const ran = await runSb1(w, CHECK);
    expect(ran.err).toEqual(["call refresh-tokens, status 200, attempt 1"]);
    expect(ran.timeline.slice(0, 3)).toEqual([
      "call POST",
      "err call refresh-tokens, status 200, attempt 1",
      `out ${USABLE[0] ?? ""}`,
    ]);
    const body = new URLSearchParams(w.agg.requests[0]?.body ?? "");
    expect(body.get("client_id")).toBe("client-2");
    expect(body.get("refresh_token")).toBe(PLAIN.sent);
    expect(about(ran.out)).toHaveLength(4);
    expect(docIn(w)).toMatchObject({ current: { id: ID } });
  });
});
