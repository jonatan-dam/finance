// T155 consent command: the examples F1 to F15 of refreshSb1Access (src/consent-command/SPEC.md § Synthetic examples
// of this section, "Refresh"; acceptance criteria SL4, SL5 and SL6, and CC21), and their secrecy (SL12): every
// example runs once with the texts of the SPEC, and once with markers in their place.
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessResult,
  type AccessWorld,
  accessWorld,
  CLAIM_END,
  docWith,
  END,
  granted,
  ID,
  newAnswer,
  NOW,
  OTHER_CLAIM,
  plain,
  PLAIN,
  refusal,
  refused,
  revokedAccess,
  type Texts,
  type WorldSetup,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { failure, reply } from "../../tests/helpers/sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { allFiles, installGuards } from "../../tests/helpers/scenarios.js";

installGuards();

type Expected = {
  readonly results: readonly object[];
  readonly stored: object | null;
  readonly requests: number;
  readonly sleeps?: readonly number[];
};
type Example = {
  readonly name: string;
  readonly setup?: (t: Texts) => WorldSetup;
  /** One call of process a when it is left out. */
  readonly play?: (w: AccessWorld, t: Texts) => Promise<AccessResult[]>;
  readonly expected: (t: Texts, w: AccessWorld) => Expected;
};

/** The id that a call made: what it got from `randomBytes` and did not save as its claim. */
function madeId(w: AccessWorld): string {
  const claims = w.saves.map(({ document }) => document.refreshing?.claim);
  const [id = "", ...others] = w.randoms.map(({ hex }) => hex).filter((h) => !claims.includes(h));
  expect(others).toEqual([]);
  return id;
}
/** The claim of the first save. */
const claimOf = (w: AccessWorld): string => w.saves[0]?.document.refreshing?.claim ?? "";

const claimed = (t: Texts) =>
  docWith(t, {}, { refreshing: { claim: OTHER_CLAIM, until: CLAIM_END } });
const once = async (w: AccessWorld) => [await w.refresh()];
/** One call whose answer comes once the claim has run out and another process has saved `document`. */
const late = (document: object) => (w: AccessWorld) => {
  w.onRequest = async () => {
    w.clock.at = CLAIM_END;
    await w.saveAsOther(document);
  };
  return once(w);
};
const asF1 = (t: Texts): Expected => ({
  results: [granted(ID, END, t.access)],
  stored: docWith(t, { refreshToken: t.next }),
  requests: 1,
});
const unchanged = (stored: object | null, error: Parameters<typeof refused>[0]): Expected => ({
  results: [refused(error)],
  stored,
  requests: 0,
});

const EXAMPLES: readonly Example[] = [
  { name: "F1 a new refresh token", expected: asF1 },
  {
    name: "F2 refreshRollsForward: a new end and a new id",
    setup: () => ({ options: { refreshRollsForward: true } }),
    expected: (t, w) => {
      const id = madeId(w);
      const validUntil = "2026-03-31T10:00:00.000Z";
      return {
        results: [granted(id, validUntil, t.access)],
        stored: docWith(t, { refreshToken: t.next, id, validUntil }),
        requests: 1,
      };
    },
  },
  {
    name: "F3 an answer without a refresh token",
    play: (w, t) => {
      w.answers = [newAnswer(t, { refresh_token: undefined })];
      return once(w);
    },
    expected: (t) => ({
      results: [granted(ID, END, t.access)],
      stored: docWith(t),
      requests: 1,
    }),
  },
  {
    name: "F4 the bank refuses the token; then a second call",
    play: async (w, t) => {
      w.answers = [refusal(t)];
      return [await w.refresh(), await w.refresh()];
    },
    expected: (t) => ({
      results: [refused({ kind: "consent-expired" }), refused({ kind: "consent-expired" })],
      stored: docWith(t, { refreshToken: null, validUntil: NOW }),
      requests: 1,
    }),
  },
  ...(
    [
      ["F5 503", (t) => reply(503, t.bankText), { kind: "server-error", status: 503, attempts: 1 }],
      [
        "F6 429",
        (t) => reply(429, t.bankText, { "retry-after": "60" }),
        { kind: "rate-limited", retryAfterSeconds: 60 },
      ],
      [
        "F7 no answer in time",
        () => failure("timeout"),
        { kind: "network", cause: "timeout", attempts: 1 },
      ],
    ] as const satisfies readonly (readonly [
      string,
      (t: Texts) => ReturnType<typeof reply>,
      object,
    ])[]
  ).map(
    ([name, answer, cause]): Example => ({
      name,
      play: (w, t) => {
        w.answers = [answer(t)];
        return once(w);
      },
      expected: (t) => ({
        results: [refused({ kind: "refresh-failed", cause })],
        stored: docWith(t),
        requests: 1,
      }),
    }),
  ),
  {
    name: "F8 the end has come",
    setup: () => ({ at: END }),
    expected: (t) => unchanged(docWith(t), { kind: "consent-expired" }),
  },
  {
    name: "F9 every save after that of the claim fails",
    play: (w) => {
      w.failSave = (n) => (n > 1 ? "storage" : null);
      return once(w);
    },
    expected: (t, w) => ({
      results: [refused({ kind: "not-saved" })],
      stored: docWith(t, {}, { refreshing: { claim: claimOf(w), until: CLAIM_END } }),
      requests: 1,
      sleeps: [1000, 1000, 1000, 1000],
    }),
  },
  {
    name: "F10 a claim of another process, a millisecond before its end",
    setup: (t) => ({ document: claimed(t), at: "2026-03-11T10:10:59.999Z" }),
    expected: (t) => unchanged(claimed(t), { kind: "busy" }),
  },
  ...(
    [
      ["at its end", CLAIM_END, "2026-03-11T10:16:00.000Z"],
      [
        "that ends later than a claim made now",
        "2026-03-11T09:59:59.999Z",
        "2026-03-11T10:04:59.999Z",
      ],
    ] as const
  ).map(
    ([when, at, until]): Example => ({
      name: `F10 a claim of another process ${when}`,
      setup: (t) => ({ document: claimed(t), at }),
      expected: (t) => ({ ...asF1(t), results: [granted(ID, END, t.access, until)] }),
    }),
  ),
  {
    name: "F11 a revoke during the request",
    play: (w) => {
      w.onRequest = () => w.saveAsOther(revokedAccess(END));
      return once(w);
    },
    expected: () => ({
      results: [refused({ kind: "conflict" })],
      stored: revokedAccess(END, END),
      requests: 1,
    }),
  },
  {
    name: "F12 nothing is stored",
    setup: () => ({ document: null }),
    expected: () => unchanged(null, { kind: "no-consent" }),
  },
  {
    name: "F12 a document of an aggregator bank",
    setup: () => ({ document: docD() }),
    expected: () => unchanged(docD(), { kind: "no-consent" }),
  },
  {
    name: "F12 a call with another id",
    play: async (w) => [await w.refresh("a", {}, "b".repeat(32))],
    expected: (t) => unchanged(docWith(t), { kind: "conflict" }),
  },
  {
    name: "F13 two calls at the same time, each with its own open store",
    play: async (w) => {
      let second: Promise<AccessResult> | null = null;
      let free = (): void => undefined;
      const secondIsDone = new Promise<void>((resolve) => {
        free = resolve;
      });
      // Process b starts when a reads the clock, which is between its load and its save. The request that is sent
      // stays open until the other call has its result.
      w.onNow = (n) => {
        if (n === 1) second = w.refresh("b");
      };
      let open = 0;
      w.onRequest = () => {
        open += 1;
        return open === 1 ? secondIsDone : undefined;
      };
      const first = w.refresh("a");
      const other = (): Promise<AccessResult> => {
        if (second === null) throw new Error("the first call did not read the clock");
        return second;
      };
      await Promise.race([first, new Promise(setImmediate).then(() => other())]);
      free();
      const results = [await first, await other()];
      return results.sort((x, y) => Number(y.ok) - Number(x.ok));
    },
    expected: (t) => ({
      ...asF1(t),
      results: [granted(ID, END, t.access), refused({ kind: "busy" })],
    }),
  },
  {
    name: "F14 a late answer, after another process has refreshed",
    play: (w, t) => late(docWith(t, { refreshToken: t.third }))(w),
    expected: (t) => ({
      results: [refused({ kind: "conflict" })],
      stored: docWith(t, { refreshToken: t.third }, { mayBeOpen: [END] }),
      requests: 1,
    }),
  },
  {
    name: "F15 a late answer, after another process was refused",
    play: (w, t) => late(docWith(t, { refreshToken: null, validUntil: CLAIM_END }))(w),
    expected: (t, w) => {
      const id = madeId(w);
      return {
        results: [granted(id, END, t.access)],
        stored: docWith(t, { refreshToken: t.next, id }),
        requests: 1,
      };
    },
  },
];

const run = async ({ setup, play = once }: Example, t: Texts) => {
  const w = await accessWorld({ texts: t, ...setup?.(t) });
  return { w, results: await play(w, t) };
};

describe("SL4, SL5 and SL6 synthetic examples F1 to F15", () => {
  for (const example of EXAMPLES)
    it(example.name, async () => {
      const { w, results } = await run(example, PLAIN);
      const expected = example.expected(PLAIN, w);
      expect(results.map(plain)).toStrictEqual(expected.results);
      expect(w.stored()).toStrictEqual(expected.stored);
      expect(w.requests).toHaveLength(expected.requests);
      expect(w.sleeps).toEqual(expected.sleeps ?? []);
    });
});

/** Every secret text of the examples as a marker. The tokens and keys keep the form that the check on read wants. */
const MARK = "marker-SL12";
const MARKED: Texts = {
  sent: `${MARK}-sent`,
  access: `${MARK}-access`,
  next: `${MARK}-next`,
  third: `${MARK}-third`,
  keys: [`${MARK}-key-1`, `${MARK}-key-2`],
  matchKey: `${MARK}-match`,
  clientId: `${MARK}-client`,
  clientSecret: `${MARK}-secret`,
  bankText: `${MARK}-bank`,
};

describe("SL12 with markers in every example", () => {
  for (const example of EXAMPLES)
    it(`${example.name}: no result, error, log entry or stored file holds one`, async () => {
      const { w, results } = await run(example, MARKED);
      // The markers were in use: the result is the one of the example.
      const expected = example.expected(MARKED, w);
      expect(results.map(plain)).toStrictEqual(expected.results);

      const claims = [OTHER_CLAIM, ...w.saves.map(({ document }) => document.refreshing?.claim)];
      const secrets = [MARK, ...claims.filter((claim) => claim !== undefined)];
      const shown = [...results, ...w.logs].map(
        (value) => inspect(value, { depth: null, showHidden: true }) + JSON.stringify(value),
      );
      expect(shown).toHaveLength(results.length + expected.requests);
      for (const text of shown)
        for (const secret of secrets) expect(text.includes(secret)).toBe(false);

      const files = allFiles(w.dir);
      expect(files.length).toBeGreaterThan(0);
      for (const { bytes } of files)
        for (const secret of secrets) expect(bytes.includes(secret, 0, "utf8")).toBe(false);

      // No document that a refresh tried to save has the access token, the client or a text of the bank.
      const saved = JSON.stringify(w.saves);
      for (const never of [MARKED.access, MARKED.clientId, MARKED.clientSecret, MARKED.bankText])
        expect(saved.includes(never)).toBe(false);
    });
});
