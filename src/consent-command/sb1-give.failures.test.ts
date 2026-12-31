// T178 consent command: `give` for an SB1 bank that is refused, stopped or does not succeed (src/consent-command/SPEC.md § The
// commands for an SB1 bank, § Details of give; SL11, SL15 and the address of SL10), and R20 and R21. The examples are data in
// tests/helpers/consent-sb1-give.ts. After each failure the access that imports use is the one from before.
import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  allowSaves,
  type Answer,
  CODE,
  damage,
  doing,
  failSaves,
  good,
  NETWORK,
  putSecret,
  REDIRECT,
  type Reply,
  reply,
  saveAsOther,
  TIMEOUT,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type AccessDoc,
  END,
  type FactChanges,
  OPTIONS,
  PLAIN,
  type ReaderFactChanges,
  refusal,
  revokedAccess,
  SB1_BANK,
} from "../../tests/helpers/consent-sb1.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  docIn,
  lasts,
  LIST_CALL,
  NO_CONSENT,
  otherRoute,
  removeClient,
  rowsOf,
  runSb1,
  type Sb1World,
  TOKEN_CALL,
  USABLE,
} from "../../tests/helpers/consent-sb1-commands.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  addressOf,
  atLast,
  CAN_END,
  docB,
  type ExampleName,
  exchanged,
  firstWorld,
  giveWorld,
  type GiveWorldOptions,
  goodWith,
  KEPT,
  LINK_BOTH,
  LIST,
  NEW_END,
  NEW_NOTE,
  NOT_CHANGED,
  OPENED,
  PLAIN_GIVE,
  runExample,
  runGive,
  said,
  shown,
  sorted,
  STOPPED_BEFORE,
} from "../../tests/helpers/consent-sb1-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";

afterEach(removeTempDirs);

/** `B` after a renewal that was not finished: the end of the new login is noted. */
const kept = docB(PLAIN, {}, { mayBeOpen: [NEW_END] });
const asOther = (w: Sb1World, edit: (doc: AccessDoc) => object): void => {
  saveAsOther(w.setup, (doc: StoredDoc) => edit(doc as unknown as AccessDoc), SB1_BANK);
};

describe("SL11 the examples", () => {
  const names: readonly (readonly [ExampleName, string])[] = [
    ["W3", "a stop while linking keeps the access in use"],
    ["W4", "a code that is refused leaves an empty document"],
    ["W5", "an exchange without an answer leaves the note"],
    ["W6", "no list of accounts, after the adapter's retries"],
    ["W7", "a document of the other route is refused at the start"],
    ["W8", "a revoke during the linking stays"],
    ["W11", "a list with errors, stopped at the overview"],
    ["W13", "nothing to link"],
    ["W14", "an unknown fact of the reader stops give before an address is printed"],
    ["W16", "a login that cannot be saved is not used"],
    ["W17", "an empty list with errors"],
  ];
  for (const [name, what] of names)
    it(`${name} ${what}`, async () => {
      const { ran } = await runExample(name);
      expect(ran.code).toBeGreaterThan(0);
    });
});

describe("SL15 a login that was left over", () => {
  it("R20 revoke says until when it may last", async () => {
    await runExample("R20");
  });
  it("R21 revoke --forget says it too", async () => {
    await runExample("R21");
  });
});

describe("SL11 the refusals of the start", () => {
  type Cause = {
    readonly what: string;
    readonly line: string | RegExp;
    readonly config?: (doc: JsonObject) => void;
    readonly facts?: FactChanges;
    readonly readerFacts?: ReaderFactChanges;
    readonly doc?: object;
    readonly act?: (w: Sb1World) => void;
  };
  const settings = (doc: JsonObject): JsonObject =>
    ((doc.adapters as JsonObject).sb1 as JsonObject | undefined) ?? {};
  /** In the order in which they are looked at. */
  const causes: readonly Cause[] = [
    {
      what: "no account",
      line: said("no account is configured"),
      config: (doc) => {
        const accounts = doc.accounts as JsonObject[];
        doc.accounts = accounts.filter(({ bank }) => bank !== SB1_BANK);
      },
    },
    {
      what: "no adapters.sb1",
      line: said("adapters.sb1 is not set"),
      config: (doc) => {
        delete (doc.adapters as JsonObject).sb1;
      },
    },
    {
      what: "a parameter of the login in redirect_url",
      line: "redirect_url must not have a parameter state, code or error",
      config: (doc) => {
        settings(doc).redirect_url = `${REDIRECT}?code=x`;
      },
    },
    {
      what: "no facts file",
      line: "facts: cannot be read",
      act: (w) => {
        rmSync(w.setup.factsPath);
      },
    },
    {
      what: "a fact of the login",
      line: "fact sb1.personal_client.api.token_url: invalid",
      facts: { "api.token_url": "http://login.example/token" },
    },
    {
      what: "no bank key",
      line: said("bank_key is not set"),
      facts: { "api.bank_parameter": "syn_bank" },
    },
    {
      what: "a fact of the reader",
      line: "fact sb1.personal_client.api.base_url: unknown",
      readerFacts: { "api.base_url": "unknown" },
    },
    {
      what: "credentials of another form",
      line: said("the credentials do not have the right form"),
      act: (w) => {
        putSecret(w.setup, SB1_BANK, "one line\n");
      },
    },
    {
      what: "a document that is not valid",
      line: said("the stored consent cannot be read: stored-invalid"),
      doc: { route: "sb1" },
    },
    { what: "the other route", line: otherRoute(), doc: docD() },
    {
      what: "a stop signal",
      line: "stopped by a signal",
      act: (w) => {
        w.signal.stopped = true;
      },
    },
  ];
  async function refusedBy(...list: readonly Cause[]): Promise<void> {
    const doc = list.find((cause) => cause.doc !== undefined)?.doc;
    const w = await giveWorld({
      ...(doc === undefined ? {} : { doc }),
      facts: Object.assign({}, ...list.map(({ facts }) => facts)) as FactChanges,
      readerFacts: Object.assign(
        {},
        ...list.map(({ readerFacts }) => readerFacts),
      ) as ReaderFactChanges,
      config: (config) => {
        // The settings are taken away last, so that another cause can still change them.
        for (const { config: edit } of list.toReversed()) edit?.(config);
      },
    });
    for (const { act } of list) act?.(w);
    const rows = rowsOf(w);
    const what = list.map((cause) => cause.what).join(" and ");
    const ran = await runGive(w, []);
    expect(ran.err, what).toEqual([list[0]?.line]);
    expect(ran.out, what).toEqual([]);
    expect(ran.calls, what).toEqual([]);
    expect(rowsOf(w), what).toEqual(rows);
    expect(ran.code, what).toBe(1);
  }

  for (const cause of causes)
    it(`${cause.what} gives its line and 1, without a question, a request or a change`, () =>
      refusedBy(cause));

  it("with two causes the first one is reported", async () => {
    let pairs = 0;
    for (const [i, first] of causes.entries())
      for (const second of causes.slice(i + 1)) {
        // One facts file and one document: these two pairs cannot be made.
        if (first.doc !== undefined && second.doc !== undefined) continue;
        await refusedBy(first, second);
        pairs += 1;
      }
    expect(pairs).toBe((causes.length * (causes.length - 1)) / 2 - 1);
  });

  it("each parameter of the login in redirect_url is refused, and another one is not", async () => {
    for (const name of ["state", "code", "error"]) {
      const w = await giveWorld({
        config: (doc) => {
          settings(doc).redirect_url = `${REDIRECT}?${name}=`;
        },
      });
      expect((await runGive(w, [])).code, name).toBe(1);
    }
    const w = await giveWorld({
      config: (doc) => {
        settings(doc).redirect_url = `${REDIRECT}?x=1`;
      },
    });
    const ran = await runGive(w, [null]);
    expect(ran.said).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
  });

  it("a secret that is missing is refused, and without a terminal nothing is read", async () => {
    const w = await giveWorld();
    removeClient(w.setup);
    const rows = rowsOf(w);
    const missing = await runGive(w, [], { forms: false });
    expect([missing.code, missing.calls, missing.out]).toEqual([1, [], []]);
    expect(missing.err).toHaveLength(1);
    const piped = await runGive(w, [], { interactive: false });
    expect([piped.code, piped.err]).toEqual([1, ["give needs a terminal"]]);
    expect(rowsOf(w)).toEqual(rows);
  });
});

// The rules of § Give and renew, step 2. The address begins with a checked fact, so what is left to break is its length.
describe("SL10 the address of the bank", () => {
  /** The longest address that is printed. */
  const LONGEST = 4096;
  /** The fact that makes the address of `loginUrl` exactly `length` characters long. The state always has the same length. */
  async function factFor(length: number): Promise<{ readonly "api.authorize_url": string }> {
    const usual = addressOf(await runGive(await giveWorld(), [null]));
    return { "api.authorize_url": OPTIONS.authorizeUrl + "a".repeat(length - usual.length) };
  }

  it("of 4096 characters is printed before the paste, and the login goes on", async () => {
    const facts = await factFor(LONGEST);
    const w = await giveWorld({ facts });
    const ran = await runGive(w);
    const address = addressOf(ran);
    expect(address).toHaveLength(LONGEST);
    expect(address.startsWith(`${facts["api.authorize_url"]}?`)).toBe(true);
    expect(shown(ran).slice(0, 3)).toEqual([CAN_END, ...OPENED]);
    expect([ran.said, ran.calls, ran.code]).toEqual([[], [TOKEN_CALL, LIST_CALL], 0]);
  });

  it("of 4097 characters gives start failed and 2, without an address, a question, a request or a change", async () => {
    const facts = await factFor(LONGEST + 1);
    const cases = [
      { world: giveWorld, summary: USABLE },
      { world: firstWorld, summary: NO_CONSENT },
    ];
    for (const { world, summary } of cases) {
      const w = await world({ facts });
      const rows = rowsOf(w);
      const ran = await runGive(w, []);
      expect(ran.said).toEqual([said("start failed: invalid-response"), NOT_CHANGED]);
      // Without an address the line that approving can end the consent is not written either.
      expect(ran.out).toEqual(summary);
      expect(ran.prompts).toEqual([]);
      expect(ran.calls).toEqual([]);
      expect(rowsOf(w)).toEqual(rows);
      expect(ran.code).toBe(2);
    }
  });

  it("that is not https, or has a user or a password, is refused at the start as a fact", async () => {
    for (const address of [
      "http://login.example/authorize",
      "https://user@login.example/authorize",
      "https://:pass@login.example/authorize",
    ]) {
      const w = await giveWorld({ facts: { "api.authorize_url": address } });
      const rows = rowsOf(w);
      const ran = await runGive(w, []);
      expect(ran.err).toEqual(["fact sb1.personal_client.api.authorize_url: invalid"]);
      expect([ran.out, ran.prompts, ran.calls]).toEqual([[], [], []]);
      expect(rowsOf(w)).toEqual(rows);
      expect(ran.code).toBe(1);
    }
  });
});

describe("SL11 before the exchange", () => {
  it("a refusal at the bank and a third unusable paste end the attempt without a change", async () => {
    const noCode: Answer = ({ state }) => `${REDIRECT}?state=${state}`;
    const refused: Answer = ({ state }) => `${REDIRECT}?state=${state}&error=x&code=${CODE}`;
    const unusable = (rule: string) => `the pasted text is not usable: ${rule}`;
    const cases = [
      { answers: [refused], lines: [unusable("not-approved")] },
      { answers: [noCode, noCode, noCode], lines: Array(3).fill(unusable("no-code")) as string[] },
    ];
    for (const { answers, lines } of cases) {
      const w = await giveWorld();
      const rows = rowsOf(w);
      const ran = await runGive(w, answers);
      expect(ran.said).toEqual([...lines, NOT_CHANGED]);
      expect(shown(ran)).toEqual([CAN_END, ...OPENED, ...USABLE]);
      expect(ran.calls).toEqual([]);
      expect(rowsOf(w)).toEqual(rows);
      expect(ran.code).toBe(2);
    }
  });

  it("a note that cannot be saved keeps the code from being exchanged", async () => {
    const w = await giveWorld();
    const paste = doing(() => {
      failSaves(w.setup);
    }, good);
    const ran = await runGive(w, [paste]);
    expect(ran.said).toEqual([said("not saved: storage"), NOT_CHANGED]);
    expect(ran.calls).toEqual([]);
    expect(docIn(w)).toEqual(docB());
    expect(ran.code).toBe(2);
  });
});

describe("SL11 and SL15 a stop signal", () => {
  it("at every moment that it is read leaves the access in use, no login in unlinked and no note without an exchange", async () => {
    const seen = { start: 0, before: 0, exchanged: 0, linking: 0, done: 0 };
    for (let n = 1; seen.done === 0; n += 1) {
      expect(n).toBeLessThan(50);
      const w = await giveWorld();
      let readings = 0;
      const stopped = () => (readings += 1) >= n;
      // `answer` instead of prepared answers: how many are asked for differs.
      let asked = 0;
      const ran = await runGive(w, [], {
        stopped,
        answer: (question) => {
          const next = LINK_BOTH[asked++] ?? null;
          return typeof next === "function" ? next(question) : next;
        },
      });
      const what = `from reading ${String(n)}`;
      if (ran.code === 0) {
        seen.done += 1;
        continue;
      }
      if (ran.code === 1) {
        expect([ran.said, ran.out, ran.calls], what).toEqual([["stopped by a signal"], [], []]);
        expect(docIn(w), what).toEqual(docB());
        seen.start += 1;
        continue;
      }
      expect(ran.code, what).toBe(2);
      if (ran.calls.length === 0) {
        expect(ran.said, what).toEqual([STOPPED_BEFORE, NOT_CHANGED]);
        expect(docIn(w), what).toEqual(docB());
        seen.before += 1;
        continue;
      }
      expect(ran.said, what).toEqual([said("not linked: stopped"), NOT_CHANGED]);
      expect(docIn(w), what).toEqual(kept);
      seen[ran.calls.length === 1 ? "exchanged" : "linking"] += 1;
    }
    expect(seen.start).toBe(1);
    // Before and after the paste, and before and after the change of the note.
    expect(seen.before).toBeGreaterThanOrEqual(3);
    expect(seen.exchanged).toBe(1);
    // Before and after each of the three questions.
    expect(seen.linking).toBeGreaterThanOrEqual(6);
  });

  it("during the exchange keeps the list from being asked for", async () => {
    const w = await giveWorld({
      exchange: (world) => {
        world.signal.stopped = true;
        return exchanged();
      },
    });
    const ran = await runGive(w, [good]);
    expect(ran.said).toEqual([said("not linked: stopped"), NOT_CHANGED]);
    expect(ran.calls).toEqual([TOKEN_CALL]);
    expect(shown(ran)).toEqual([CAN_END, ...OPENED, ...KEPT]);
    expect(docIn(w)).toEqual(kept);
    expect(ran.code).toBe(2);
  });

  it("null at each question keeps the access in use", async () => {
    for (const count of [1, 2, 3]) {
      const w = await giveWorld();
      const ran = await runGive(w, [...LINK_BOTH.slice(0, count), null]);
      expect(ran.said).toEqual([said("not linked: stopped"), NOT_CHANGED]);
      expect(docIn(w)).toEqual(kept);
      expect(ran.code).toBe(2);
    }
  });

  it("every account skipped gives not-linked", async () => {
    const w = await giveWorld();
    const ran = await runGive(w, [good, "s", "s"]);
    expect(ran.said).toEqual([said("not linked: not-linked"), NOT_CHANGED]);
    expect(docIn(w)).toEqual(kept);
    expect(ran.code).toBe(2);
  });
});

describe("SL15 each error of the exchange", () => {
  const cases: readonly (readonly [string, Reply, "removed" | "stays"])[] = [
    ["code-refused", refusal(), "removed"],
    ["rate-limited", reply(429), "removed"],
    ["client-error 400", reply(400, { error: "invalid_request" }), "removed"],
    ["client-error 401", reply(401), "removed"],
    ["client-error 499", reply(499), "removed"],
    // A redirect is a client-error with a status outside 400 to 499: a login may exist.
    ["client-error 302", reply(302), "stays"],
    ["client-error 399", reply(399), "stays"],
    ["server-error 500", reply(500), "stays"],
    ["network", NETWORK, "stays"],
    ["network", TIMEOUT, "stays"],
    ["invalid-response", reply(200, "not json"), "stays"],
    ["invalid-response", reply(200, { access_token: "AT-9" }), "stays"],
  ];
  for (const [i, [kind, answer, note]] of cases.entries())
    it(`${kind} (${String(i + 1)}): the note ${note}`, async () => {
      const w = await giveWorld({ exchange: () => answer });
      const ran = await runGive(w, [good]);
      const lines = note === "stays" ? [lasts(SB1_BANK, "2026-04-01 12:00")] : [];
      expect(ran.said).toEqual([said(`exchange failed: ${kind}`), NOT_CHANGED]);
      expect(shown(ran)).toEqual([CAN_END, ...OPENED, ...USABLE, ...lines]);
      expect(ran.calls).toEqual([TOKEN_CALL]);
      expect(docIn(w)).toEqual(docB(PLAIN, {}, { mayBeOpen: note === "stays" ? [NEW_NOTE] : [] }));
      expect(ran.code).toBe(2);
    });
});

describe("SL11 the list of accounts", () => {
  const cases: readonly (readonly [string, Reply, number])[] = [
    ["access-refused", reply(401), 1],
    ["rate-limited", reply(429), 1],
    ["client-error 302", reply(302), 1],
    ["client-error 404", reply(404), 1],
    ["server-error 500", reply(500), 3],
    ["network", TIMEOUT, 3],
    // Also what the HTTP client gives for an answer that is too large.
    ["network", NETWORK, 3],
    ["invalid-response", reply(200, "not json"), 1],
    ["invalid-response", reply(200, { accounts: 1 }), 1],
  ];
  for (const [i, [kind, answer, requests]] of cases.entries())
    it(`${kind} (${String(i + 1)}) is reported, without a refresh, and the login is not used`, async () => {
      const w = await giveWorld({ list: () => answer });
      const ran = await runGive(w, [good]);
      expect(ran.said).toEqual([said(`listing the accounts failed: ${kind}`), NOT_CHANGED]);
      expect(ran.calls).toEqual([TOKEN_CALL, ...Array<string>(requests).fill(LIST_CALL)]);
      expect(docIn(w)).toEqual(kept);
      expect(ran.code).toBe(2);
    });
});

describe("SL11 the use of the login", () => {
  it("a save that fails in step 6 keeps the access in use, and step 7 clears the login", async () => {
    const w = await giveWorld();
    const ran = await runGive(
      w,
      atLast(() => {
        failSaves(w.setup);
      }),
      {
        // The failure is over once it was reported.
        err: (line) => {
          if (line.includes("not saved")) allowSaves(w.setup);
        },
      },
    );
    expect(ran.said).toEqual([said("not saved: storage"), NOT_CHANGED]);
    expect(docIn(w)).toEqual(kept);
    expect(ran.code).toBe(2);
  });

  it("when step 7 cannot be saved either, only the login stays in unlinked", async () => {
    const w = await giveWorld();
    const ran = await runGive(
      w,
      atLast(() => {
        failSaves(w.setup);
      }),
    );
    expect(new Set(ran.said)).toEqual(new Set([said("not saved: storage"), NOT_CHANGED]));
    expect(docIn(w)).toEqual({ ...kept, unlinked: { refreshToken: "RT-9", validUntil: NEW_END } });
    expect(shown(ran)).toEqual([CAN_END, ...OPENED, ...KEPT]);
    expect(ran.code).toBe(2);
  });

  const conflicts: readonly {
    readonly what: string;
    readonly edit: (doc: AccessDoc) => object;
    readonly world?: GiveWorldOptions;
  }[] = [
    {
      what: "a revoke --forget",
      edit: () => ({ current: null, toEnd: [], mayBeOpen: [] }),
    },
    {
      what: "another login that is being linked",
      edit: (doc) => ({ ...doc, unlinked: { refreshToken: "RT-7", validUntil: NEW_END } }),
    },
    {
      what: "another login that is in use",
      edit: (doc) => ({
        ...docB(PLAIN, { id: "b".repeat(32), refreshToken: "RT-7" }),
        mayBeOpen: doc.mayBeOpen,
      }),
    },
    { what: "a document of the other route", edit: () => docD() },
  ];
  for (const { what, edit } of conflicts)
    it(`${what} that is saved during the linking gives a conflict, and stays as it is`, async () => {
      const w = await giveWorld();
      let saved: unknown = null;
      let rows: unknown = null;
      const ran = await runGive(
        w,
        atLast(() => {
          asOther(w, edit);
          saved = docIn(w);
          rows = rowsOf(w);
        }),
      );
      expect(ran.said[0]).toBe(said("not saved: conflict"));
      expect(ran.said.at(-1)).toBe(NOT_CHANGED);
      expect(ran.said.filter((line) => line.includes("not saved"))).toHaveLength(1);
      expect(docIn(w)).toEqual(saved);
      // Step 7 saves nothing.
      expect(rowsOf(w)).toEqual(rows);
      expect(ran.code).toBe(2);
    });

  it("other links of the access in use give a conflict, whatever its id, and step 7 clears the login", async () => {
    const changes: readonly ((doc: AccessDoc) => AccessDoc)[] = [
      (doc) => ({
        ...doc,
        current: { ...docB().current, links: docB().current.links.slice(0, 1) },
      }),
      (doc) => ({
        ...doc,
        current: { ...docB().current, links: docB().current.links.toReversed() },
      }),
      (doc) => ({
        ...doc,
        current: {
          ...docB().current,
          links: docB().current.links.map((link) => ({ ...link, matchKey: link.accountKey })),
        },
      }),
    ];
    for (const change of changes) {
      const w = await giveWorld();
      const ran = await runGive(
        w,
        atLast(() => {
          asOther(w, change);
        }),
      );
      expect(ran.said).toEqual([said("not saved: conflict"), NOT_CHANGED]);
      expect(docIn(w)).toEqual(change(kept));
      expect(ran.code).toBe(2);
    }
  });

  it("a first login conflicts with one that came into use during its linking", async () => {
    const w = await firstWorld();
    const other = docB(PLAIN, { refreshToken: "RT-7" });
    const ran = await runGive(
      w,
      atLast(() => {
        asOther(w, (doc) => ({ ...doc, current: other.current }));
      }),
    );
    expect(ran.said).toEqual([said("not saved: conflict"), NOT_CHANGED]);
    expect(docIn(w)).toEqual({ ...other, mayBeOpen: [END] });
    expect(ran.code).toBe(2);
  });

  it("another give that runs during the linking stays in use", async () => {
    let logins = 0;
    const w = await giveWorld({
      exchange: () => exchanged({ ...PLAIN_GIVE, issued: (logins += 1) === 1 ? "RT-9" : "RT-7" }),
    });
    const last: Answer = async () => {
      const other = await runSb1(w, ["give", SB1_BANK], { answers: LINK_BOTH });
      expect(other.code).toBe(0);
      return "y";
    };
    const ran = await runGive(w, [goodWith(PLAIN_GIVE), "1", "1", last]);
    expect(ran.said).toEqual([said("not saved: conflict"), NOT_CHANGED]);
    expect(docIn(w)).toMatchObject({ current: { refreshToken: "RT-7" }, unlinked: null });
    expect(ran.code).toBe(2);
  });

  it("a login whose end passes during the linking gives a conflict", async () => {
    const w = await firstWorld();
    const ran = await runGive(
      w,
      atLast(() => {
        w.clock.at = END;
      }),
    );
    expect(ran.said).toEqual([said("not saved: conflict"), NOT_CHANGED]);
    expect(docIn(w)).toMatchObject({ current: null });
    expect(shown(ran)).toEqual([...OPENED, ...NO_CONSENT]);
    expect(ran.code).toBe(2);
  });

  it("a document that cannot be read after the linking is reported once", async () => {
    const w = await giveWorld();
    const ran = await runGive(
      w,
      atLast(() => {
        damage(w.setup, SB1_BANK);
      }),
    );
    expect(ran.said).toContain(said("not saved: storage"));
    expect(ran.said.filter((line) => line.includes("cannot be read"))).toEqual([
      said("the stored consent cannot be read: storage"),
    ]);
    expect(ran.code).toBe(2);
  });
});

describe("SL15 an exception", () => {
  const boom = (): never => {
    throw new Error("synthetic exception");
  };

  it("of randomBytes for the state gives 1, without an address or a change", async () => {
    const wrongLength = () => new Uint8Array(31);
    for (const randomBytes of [boom, wrongLength]) {
      const w = await giveWorld();
      const rows = rowsOf(w);
      const ran = await runGive(w, [], { randomBytes });
      expect([ran.err, ran.out, ran.calls, ran.code]).toEqual([["unexpected error"], [], [], 1]);
      expect(rowsOf(w)).toEqual(rows);
    }
  });

  it("of http during the exchange leaves the note and says so", async () => {
    const w = await giveWorld({ exchange: boom });
    const ran = await runGive(w, [good]);
    expect(ran.said).toEqual(["unexpected error", lasts(SB1_BANK, "2026-04-01 12:00")]);
    expect(shown(ran)).toEqual([CAN_END, ...OPENED]);
    expect(docIn(w)).toEqual(docB(PLAIN, {}, { mayBeOpen: [NEW_NOTE] }));
    expect(ran.code).toBe(2);
  });

  it("of http during the request for the list clears the login and says until when it may last", async () => {
    const w = await giveWorld({ list: boom });
    const ran = await runGive(w, [good]);
    expect(ran.said).toEqual(["unexpected error", lasts(SB1_BANK, "2026-03-31 12:00")]);
    expect(shown(ran)).toEqual([CAN_END, ...OPENED]);
    expect(docIn(w)).toEqual(kept);
    expect(ran.code).toBe(2);
  });

  it("of a question or of randomBytes for the id does the same", async () => {
    const world = await giveWorld();
    const first = await runGive(world, [good, "1", boom]);
    expect(first.said).toEqual(["unexpected error", lasts(SB1_BANK, "2026-03-31 12:00")]);
    expect(docIn(world)).toEqual(kept);
    expect(first.code).toBe(2);

    const w = await giveWorld();
    const randomBytes = (count: number) => (count === 32 ? new Uint8Array(32).fill(7) : boom());
    const ran = await runGive(w, LINK_BOTH, { randomBytes });
    expect(ran.said).toEqual(["unexpected error", lasts(SB1_BANK, "2026-03-31 12:00")]);
    expect(docIn(w)).toEqual(kept);
    expect(ran.code).toBe(2);
  });
});

describe("SL11 the document after a failed first login", () => {
  it("holds nothing but the end of the login", async () => {
    const w = await firstWorld({ list: () => LIST() });
    await runGive(w, [good, null]);
    expect(sorted(docIn(w))).toEqual(revokedAccess(END));
  });
});
