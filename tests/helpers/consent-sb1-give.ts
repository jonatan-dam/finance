// Helpers for the tests of `give` for an SB1 bank (T178; src/consent-command/SPEC.md § The commands for an SB1 bank,
// § Details of give, § Synthetic examples of this section, "Logins" and "A login that was left over"). Test code only;
// nothing here is the implementation. The examples W1 to W17, R20 and R21 are data here, so that the tests of what they give
// and the test of secrecy run the same ones. Every value is synthetic.
import { expect } from "vitest";
import {
  type Answer,
  CODE,
  doing,
  failSaves,
  type GiveOptions,
  good,
  MARK,
  OPEN_THIS,
  type Ran,
  REDIRECT,
  type Reply,
  reply,
  TIMEOUT,
  type World,
} from "./consent-give.js";
import { docD } from "./consent-command.js";
import {
  type AccessDoc,
  type AccessLink,
  docWith,
  END,
  PLAIN,
  refusal,
  revokedAccess,
  SB1_BANK,
  type Texts,
  type UsedAccessDoc,
} from "./consent-sb1.js";
import {
  CHECK,
  docIn,
  expectSealed,
  lasts,
  LIST_CALL,
  linked,
  MARKED,
  NO_CONSENT,
  notLinked,
  otherRoute,
  runSb1,
  type Sb1World,
  sb1World,
  type Sb1WorldOptions,
  TOKEN_CALL,
  USABLE,
} from "./consent-sb1-commands.js";
import type { Json, JsonObject } from "./json.js";

export const GIVE = ["give", SB1_BANK] as const;
/** The day of a first login in the examples, and the end of the note before its exchange; its login ends at `END`. */
export const FIRST_DAY = "2026-03-01T10:00:00.000Z";
export const FIRST_NOTE = "2026-03-22T10:00:00.000Z";
/** For a renewal on `NOW`: the end of the new login and of the note, and how the SPEC shows the first. */
export const NEW_END = "2026-03-31T10:00:00.000Z";
export const NEW_NOTE = "2026-04-01T10:00:00.000Z";
export const NEW_SHOWN = "2026-03-31 12:00";
/** The end of the login that was left over in R20 and R21. */
export const LEFT_END = "2026-03-30T10:00:00.000Z";

// ---- Texts ----

export type GiveTexts = Texts & {
  /** What the bank gives for the code. */
  readonly issued: string;
  readonly issuedAccess: string;
  readonly code: string;
  /** Only in prompts. */
  readonly names: readonly [string, string];
  readonly ends: readonly [string, string];
  /** The part of an account number before its end: nowhere at all. */
  readonly numberStart: string;
};
export const PLAIN_GIVE: GiveTexts = {
  ...PLAIN,
  issued: "RT-9",
  issuedAccess: "AT-9",
  code: CODE,
  names: ["Example Current", "Example Savings"],
  ends: ["1111", "2222"],
  numberStart: "0000000",
};
export const MARKED_GIVE: GiveTexts = {
  ...MARKED,
  issued: "issuedmark-sl12x",
  issuedAccess: "issuedaccess-sl12x",
  code: MARK.code,
  names: ["NAMEMARK-SL12X-1", "NAMEMARK-SL12X-2"],
  ends: ["ZQ7X", "ZQ8X"],
  numberStart: "NUMMARK",
};

// ---- Lines ----

export const said = (text: string): string => `${SB1_BANK}: ${text}`;
export const CAN_END = said(
  "approving can end the consent in use at once; finish the renewal to keep imports going",
);
export const NOT_CHANGED = said("the consent that imports use was not changed");
export const STOPPED_BEFORE = said("stopped before the exchange");
export const LIST_ERRORS = said(
  "the bank reported errors with the list of accounts; an account can be missing",
);
export const NOT_IMPORTED = said("1 accounts that this route cannot import, such as credit cards");
/** Stands for the bank's address in `shown`. */
export const ADDRESS_LINE = "<address>";
export const OPENED = [OPEN_THIS, ADDRESS_LINE];
/** `out` with the bank's address replaced. */
export const shown = (ran: Ran): string[] =>
  ran.out.map((line, i) => (ran.out[i - 1] === OPEN_THIS ? ADDRESS_LINE : line));
/** The address that the run printed. */
export function addressOf(ran: Ran): string {
  const address = ran.out[ran.out.indexOf(OPEN_THIS) + 1];
  if (!ran.out.includes(OPEN_THIS) || address === undefined) throw new Error("test: no address");
  return address;
}
/** The lines after a renewal that was not finished: the earlier access, and until when the new login may last. */
export const KEPT = [...USABLE, lasts(SB1_BANK, NEW_SHOWN)];

// ---- Documents ----

const linksWith = (t: Texts, matchKeys: readonly [string, string] | null): AccessLink[] =>
  t.keys.map((accountKey, i) => ({
    accountId: `acc-00${String(i + 1)}`,
    accountKey,
    matchKey: matchKeys?.[i] ?? null,
  }));
/** `B`: `A` without match keys. */
export const docB = (
  t: Texts = PLAIN,
  current: Parameters<typeof docWith>[1] = {},
  rest: Parameters<typeof docWith>[2] = {},
): UsedAccessDoc => docWith(t, { links: linksWith(t, null), ...current }, rest);
/** `K`: `A` with match keys that are the account keys. */
export const docK = (t: Texts = PLAIN): UsedAccessDoc =>
  docWith(t, { links: linksWith(t, t.keys) });
/** What a renewal of `B` on `NOW` saves; `id` is the new one. */
export const renewed = (id: string, t: GiveTexts = PLAIN_GIVE): UsedAccessDoc =>
  docB(t, { id, refreshToken: t.issued, validUntil: NEW_END }, { mayBeOpen: [END] });
/** The id that the last run that saved a login has made: the last 16 bytes that were asked for. */
export function newId(w: World): string {
  const bytes = w.random.findLast(({ length }) => length === 16);
  if (bytes === undefined) throw new Error("test: no id was made");
  return Buffer.from(bytes).toString("hex");
}
/** A stored document with `mayBeOpen` in the order of time: the SPEC gives no order for more than one entry. */
export const sorted = (doc: unknown): unknown => {
  const { mayBeOpen } = doc as Partial<AccessDoc>;
  return mayBeOpen === undefined ? doc : { ...(doc as AccessDoc), mayBeOpen: mayBeOpen.toSorted() };
};

// ---- The answers of the bank ----

export const exchanged = (t: GiveTexts = PLAIN_GIVE): Reply =>
  reply(200, {
    access_token: t.issuedAccess,
    token_type: "Bearer",
    refresh_token: t.issued,
    note: t.bankText,
  });
/** The two entries of `LIST`; `over` changes the one of `K-1` or `K-2`. */
export const entry = (i: 0 | 1, t: GiveTexts = PLAIN_GIVE, over: JsonObject = {}): JsonObject => ({
  key: t.keys[i],
  name: t.names[i],
  accountNumber: `${t.numberStart}${t.ends[i]}`,
  owner: { note: t.bankText },
  currencyCode: "NOK",
  ...over,
});
export const listOf = (accounts: readonly Json[], rest: JsonObject = {}): Reply =>
  reply(200, { accounts: [...accounts], ...rest });
export const LIST = (t: GiveTexts = PLAIN_GIVE): Reply => listOf([entry(0, t), entry(1, t)]);
/** An entry without an owner. */
const CARD: JsonObject = { key: "K-3", currencyCode: "NOK" };

// ---- Runs ----

export type GiveWorldOptions = Omit<Sb1WorldOptions, "texts"> & { readonly texts?: GiveTexts };

/** The renewal of the examples: the store holds `B`, the clock stands at `NOW`, and the bank answers as in W2. */
export const giveWorld = ({ texts = PLAIN_GIVE, ...o }: GiveWorldOptions = {}): Promise<Sb1World> =>
  sb1World({
    texts,
    doc: docB(texts),
    exchange: () => exchanged(texts),
    list: () => LIST(texts),
    ...o,
  });
/** A first login: an empty store on `FIRST_DAY`. */
export const firstWorld = (o: GiveWorldOptions = {}): Promise<Sb1World> =>
  giveWorld({ doc: null, at: FIRST_DAY, ...o });

/** The paste `good` with the code of `t`. */
export const goodWith =
  (t: GiveTexts): Answer =>
  ({ state }) =>
    `${REDIRECT}?state=${state}&code=${t.code}`;
/** The answers of W1 and W2. */
export const LINK_BOTH: readonly Answer[] = [good, "1", "1", "y"];

/**
 * A run of `give`, or of the command in `args`, with what holds for each run: the checks of `runSb1`, and no line, prompt or
 * file holds the tokens of the login, the code or the state; names and number ends are in prompts only. A file is searched
 * for these texts only when they are markers.
 */
export async function runGive(
  w: Sb1World,
  answers: readonly Answer[] = LINK_BOTH,
  o: GiveOptions & { readonly texts?: GiveTexts } = {},
): Promise<Ran> {
  const { texts = PLAIN_GIVE, ...options } = o;
  const { sent, access, next, third, keys, matchKey, clientId, clientSecret, bankText } = texts;
  const plain = { sent, access, next, third, keys, matchKey, clientId, clientSecret, bankText };
  const marked = texts !== PLAIN_GIVE;
  const ran = await runSb1(w, GIVE, { answers, texts: marked ? plain : PLAIN, ...options });
  const states = ran.asked.map(({ state }) => state).filter((state) => state !== "");
  const secret = [texts.issued, texts.issuedAccess, texts.code, texts.numberStart, ...states];
  const personal = [...texts.names, ...texts.ends];
  const lines = [...shown(ran), ...ran.err];
  for (const text of [...secret, ...personal])
    expect(lines.filter((line) => line.includes(text))).toEqual([]);
  for (const text of secret)
    expect(ran.prompts.filter((prompt) => prompt.includes(text))).toEqual([]);
  if (marked) expectSealed(w, [...secret, ...personal]);
  return ran;
}

// ---- The examples ----

export type Example = {
  readonly world: GiveWorldOptions;
  /** True for an empty store on `FIRST_DAY`; else `B` on `NOW`. */
  readonly first?: boolean;
  readonly answers: (w: Sb1World) => readonly Answer[];
  readonly args?: readonly string[];
  readonly code: 0 | 1 | 2;
  /** `out` as `shown` gives it. */
  readonly out: readonly string[];
  /** `err` without the prefix and the adapter's log. */
  readonly said: readonly string[];
  readonly calls: readonly string[];
  /** The stored document, for the id that the run has made. */
  readonly doc: (id: () => string) => object;
};
export type ExampleName =
  `W${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17}` | "R20" | "R21";

export function examples(t: GiveTexts = PLAIN_GIVE): Readonly<Record<ExampleName, Example>> {
  const paste = goodWith(t);
  const both = [paste, "1", "1", "y"];
  const calls = [TOKEN_CALL, LIST_CALL];
  /** At the last question another command runs, as a process of its own. */
  const meanwhile = (args: readonly string[]) => (w: Sb1World) => [
    paste,
    "1",
    "1",
    async () => {
      await runSb1(w, args, { texts: t === PLAIN_GIVE ? PLAIN : MARKED });
      return "y";
    },
  ];
  const lostList = () => listOf([entry(0, t)], { errors: [t.bankText] });
  const kept = docB(t, {}, { mayBeOpen: [NEW_END] });
  const oneLink = (doc: UsedAccessDoc): UsedAccessDoc => ({
    ...doc,
    current: { ...doc.current, links: doc.current.links.slice(0, 1) },
  });
  const firstDoc = (id: string) => docB(t, { id, refreshToken: t.issued });
  const W2 = {
    world: {},
    answers: () => both,
    code: 0,
    out: [CAN_END, ...OPENED, said(`usable until ${NEW_SHOWN}`), ...linked(), lasts()],
    said: [],
    calls,
    doc: (id) => renewed(id(), t),
  } satisfies Example;
  const stopped = {
    ...W2,
    code: 2,
    out: [CAN_END, ...OPENED, ...KEPT],
    doc: () => kept,
  } satisfies Example;
  const W10 = {
    ...W2,
    world: { list: lostList },
    answers: () => [paste, "1", "yes"],
    out: [
      CAN_END,
      ...OPENED,
      said(`usable until ${NEW_SHOWN}`),
      said("acc-001 linked"),
      said("acc-002 not linked"),
      lasts(),
    ],
    said: [LIST_ERRORS],
    doc: (id) => oneLink(renewed(id(), t)),
  } satisfies Example;
  const none = (shownEnd: string | null) => [
    ...OPENED,
    ...NO_CONSENT,
    ...(shownEnd === null ? [] : [lasts(SB1_BANK, shownEnd)]),
  ];
  const leftOver = docWith(
    t,
    {},
    { unlinked: { refreshToken: t.issued, validUntil: LEFT_END }, mayBeOpen: [LEFT_END] },
  );
  const LASTS_30 = lasts(SB1_BANK, "2026-03-30 12:00");

  return {
    W1: {
      first: true,
      world: {},
      answers: () => both,
      code: 0,
      out: [...OPENED, ...USABLE],
      said: [],
      calls,
      doc: (id) => firstDoc(id()),
    },
    W2,
    W3: {
      ...stopped,
      answers: () => [paste, null],
      said: [said("not linked: stopped"), NOT_CHANGED],
    },
    W4: {
      first: true,
      world: { exchange: () => refusal(t) },
      answers: () => [paste],
      code: 2,
      out: none(null),
      said: [said("exchange failed: code-refused"), NOT_CHANGED],
      calls: [TOKEN_CALL],
      doc: () => revokedAccess(),
    },
    W5: {
      first: true,
      world: { exchange: () => TIMEOUT },
      answers: () => [paste],
      code: 2,
      out: none("2026-03-22 11:00"),
      said: [said("exchange failed: network"), NOT_CHANGED],
      calls: [TOKEN_CALL],
      doc: () => revokedAccess(FIRST_NOTE),
    },
    W6: {
      first: true,
      world: { list: () => reply(503, { note: t.bankText }) },
      answers: () => [paste],
      code: 2,
      out: none("2026-03-21 11:00"),
      said: [said("listing the accounts failed: server-error 503"), NOT_CHANGED],
      calls: [TOKEN_CALL, LIST_CALL, LIST_CALL, LIST_CALL],
      doc: () => revokedAccess(END),
    },
    W7: {
      world: { doc: docD() },
      answers: () => [],
      code: 1,
      out: [],
      said: [otherRoute()],
      calls: [],
      doc: () => docD(),
    },
    W8: {
      ...stopped,
      answers: meanwhile(["revoke", SB1_BANK]),
      out: [CAN_END, ...OPENED, ...NO_CONSENT, lasts(SB1_BANK, NEW_SHOWN)],
      said: [said("not saved: conflict"), NOT_CHANGED],
      doc: () => revokedAccess(END, NEW_END),
    },
    W9: {
      ...W2,
      world: { doc: docK(t), readerFacts: { "api.account_id_stable": "yes" } },
      answers: () => [paste, "", "", "y"],
      doc: (id) => {
        const { current } = docK(t);
        const next = { ...current, id: id(), refreshToken: t.issued, validUntil: NEW_END };
        return { ...docK(t), current: next, mayBeOpen: [END] };
      },
    },
    W10,
    W11: {
      ...stopped,
      world: W10.world,
      answers: () => [paste, "1", null],
      said: [LIST_ERRORS, said("not linked: stopped"), NOT_CHANGED],
    },
    W12: {
      first: true,
      world: {
        list: () =>
          listOf([
            entry(0, t),
            entry(1, t, { currencyCode: "EUR" }),
            CARD,
            { key: 42, owner: { note: t.bankText } },
          ]),
      },
      answers: () => [paste, "1", "y"],
      code: 0,
      out: [
        ...OPENED,
        said("usable until 2026-03-21 11:00"),
        said("acc-001 linked"),
        said("acc-002 not linked"),
      ],
      said: [
        said("1 accounts in another currency"),
        said("1 accounts without an id"),
        NOT_IMPORTED,
      ],
      calls,
      doc: (id) => oneLink(firstDoc(id())),
    },
    W13: {
      first: true,
      world: { list: () => listOf([CARD]) },
      answers: () => [paste],
      code: 2,
      out: none("2026-03-21 11:00"),
      said: [NOT_IMPORTED, said("not linked: nothing-to-link"), NOT_CHANGED],
      calls,
      doc: () => revokedAccess(END),
    },
    W14: {
      world: { readerFacts: { "api.row_limit": "unknown" } },
      answers: () => [],
      code: 1,
      out: [],
      said: ["fact sb1.personal_client.api.row_limit: unknown"],
      calls: [],
      doc: () => docB(t),
    },
    W15: { ...W2, answers: meanwhile(CHECK) },
    W16: {
      first: true,
      world: {
        exchange: (w) => {
          failSaves(w.setup);
          return exchanged(t);
        },
      },
      answers: () => [paste],
      code: 2,
      out: none("2026-03-22 11:00"),
      said: [said("not saved: storage"), NOT_CHANGED],
      calls: [TOKEN_CALL],
      doc: () => revokedAccess(FIRST_NOTE),
    },
    W17: {
      ...stopped,
      world: { list: () => listOf([], { errors: t.bankText }) },
      answers: () => [paste],
      said: [LIST_ERRORS, said("not linked: nothing-to-link"), NOT_CHANGED],
    },
    R20: {
      world: { doc: leftOver },
      args: ["revoke", SB1_BANK],
      answers: () => [],
      code: 0,
      out: [said("no consent"), ...notLinked(), LASTS_30],
      said: [],
      calls: [],
      doc: () => revokedAccess(END, LEFT_END),
    },
    R21: {
      world: { doc: leftOver },
      args: ["revoke", "--forget", SB1_BANK],
      answers: () => [],
      code: 0,
      out: [said("removed from the store"), LASTS_30],
      said: [],
      calls: [],
      doc: () => ({ current: null, toEnd: [], mayBeOpen: [] }),
    },
  };
}

/** Runs one example in a world of its own and checks its lines, requests, document and exit code. */
export async function runExample(
  name: ExampleName,
  t: GiveTexts = PLAIN_GIVE,
): Promise<{ readonly w: Sb1World; readonly ran: Ran }> {
  const example = examples(t)[name];
  const w = await (example.first === true ? firstWorld : giveWorld)({ texts: t, ...example.world });
  const args = example.args ?? GIVE;
  const interactive = args[0] === "give";
  const ran = await runGive(w, example.answers(w), { texts: t, args, interactive });
  expect(ran.said).toEqual(example.said);
  expect(shown(ran)).toEqual(example.out);
  expect(ran.calls).toEqual(example.calls);
  expect(sorted(docIn(w))).toEqual(example.doc(() => newId(w)));
  expect(ran.code).toBe(example.code);
  return { w, ran };
}

/** Does `act` at the last question of W2, then answers `y`. */
export const atLast = (act: () => void): readonly Answer[] => [good, "1", "1", doing(act, "y")];
