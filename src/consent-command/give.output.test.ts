// T074 and T075 consent command: nothing secret or personal in the output or in the store's files
// (src/consent-command/SPEC.md § Output, § Messages; acceptance criterion CC14). Every id, name, number, path
// and credential of these worlds holds a distinctive marker. The forms of the lines are checked by `give` of
// the helper after every run of every test; here the runs together must also reach every form of a give.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  account,
  adapterIn,
  type Answer,
  doing,
  END,
  ERR_RUN_FORMS,
  failSaves,
  give,
  MARK,
  OPEN_THIS,
  OUT_FORMS,
  type Ran,
  REDIRECT,
  reply,
  saveAsOther,
  statusReply,
  TIMEOUT,
  world,
  type World,
  writeFacts,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { allFiles } from "../../tests/helpers/scenarios.js";

afterEach(removeTempDirs);

const ADDRESS = `https://bank.example/approve?t=${MARK.address}`;
const UNTIL = "2026-04-01T00:00:00.000Z";
const OLD = `S-0-${MARK.session}`;
const accountOf = (n: number, currency = "NOK") =>
  account(
    `u${String(n)}-${MARK.uid}`,
    `${MARK.name} ${String(n)}`,
    MARK.numberEnd,
    `m${String(n)}-${MARK.matchKey}`,
    currency,
  );

const markedWorld = async (doc: unknown = emptyDoc()): Promise<World> => {
  const w = await world({
    marked: true,
    doc,
    sessions: [
      {
        id: `S-1-${MARK.session}`,
        accounts: [accountOf(1), accountOf(2, "EUR"), accountOf(1), accountOf(3)],
      },
    ],
  });
  w.agg.address = ADDRESS;
  w.codes.push(MARK.code);
  return w;
};

const good: Answer = ({ state }) => `${REDIRECT}?state=${state}&code=c-${MARK.code}`;
const leftOver = { ...emptyDoc(), toEnd: [{ sessionId: OLD, validUntil: UNTIL }] };

/** A consent in use, which the run renews. Its links have the accounts 1 and 3 of the new session. */
const inUse = {
  ...emptyDoc(),
  current: {
    ...docD().current,
    sessionId: OLD,
    links: [
      { accountId: "acc-003", uid: `old1-${MARK.uid}`, matchKey: `m1-${MARK.matchKey}` },
      { accountId: "acc-004", uid: `old3-${MARK.uid}`, matchKey: `m3-${MARK.matchKey}` },
    ],
  },
};

/** Runs that together print every line that a `give` can print. */
const RUNS: readonly (readonly [string, (w: World) => readonly Answer[], unknown?])[] = [
  ["a consent", () => [good, "1", "1", "y"]],
  ["one account linked", () => [good, "s", "2", "y"]],
  [
    "unusable texts",
    () => [MARK.code, `${REDIRECT}?state=${MARK.code}&code=${MARK.code}`, `${REDIRECT}?code=c`],
  ],
  ["no code", () => [({ state }) => `${REDIRECT}?state=${state}&x=${MARK.code}`, null]],
  ["not approved", () => [({ state }) => `${REDIRECT}?state=${state}&error=${MARK.code}`]],
  [
    "a wrong address of the bank",
    (w) => {
      w.agg.address = `http://bank.example/${MARK.address}`;
      return [];
    },
  ],
  [
    "a start that fails, with a body that tells secrets",
    (w) => {
      w.agg.on.auth = () => reply(400, { error: MARK.code, message: MARK.session });
      return [];
    },
  ],
  [
    "an exchange that fails, with a body that tells secrets",
    (w) => {
      w.agg.on.exchange = () => reply(422, { error: MARK.code, message: MARK.session });
      return [good];
    },
  ],
  [
    "a time-out of the exchange",
    (w) => {
      w.agg.on.exchange = () => TIMEOUT;
      return [good];
    },
  ],
  [
    "an older session that cannot be ended",
    (w) => {
      w.agg.on.end = () => reply(500, { error: MARK.session });
      return [good, "1", "1", "y"];
    },
    leftOver,
  ],
  ["all skipped", () => [good, "s", "s"]],
  ["stopped while linking", () => [good, "1", null]],
  [
    "a save that fails",
    (w) => [
      good,
      "1",
      "1",
      doing(() => {
        failSaves(w.setup);
      }, "y"),
    ],
  ],
  [
    "another process saved something that is not valid",
    (w) => [
      good,
      "1",
      "1",
      doing(() => {
        w.agg.open.clear();
        saveAsOther(w.setup, () => ({ [MARK.session]: MARK.uid }));
      }, "y"),
    ],
  ],
  [
    "an expired consent of another process",
    (w) => [
      good,
      "1",
      "1",
      doing(() => {
        const { current } = docD();
        const other = { ...current, sessionId: OLD, validUntil: "2026-02-01T00:00:00.000Z" };
        saveAsOther(w.setup, (doc) => ({ ...doc, current: other }));
      }, "y"),
    ],
  ],
  ["a renewal", () => [good, "", "", "y"], inUse],
  ["a renewal that swaps the links", () => [good, "2", "1", "y", "yes"], inUse],
  ["a renewal that drops a link", () => [good, "", "s", "yes"], inUse],
  ["a renewal that is stopped", () => [good, "", null], inUse],
  [
    "a new session that is not active, with a status that tells secrets",
    (w) => {
      w.agg.on.check = () => statusReply(MARK.session, END);
      return [good, "", "", "y"];
    },
    inUse,
  ],
  [
    "a check that fails, with a body that tells secrets",
    (w) => {
      w.agg.on.check = () => reply(404, { error: MARK.code, message: MARK.session });
      return [good, "", "", "y"];
    },
    inUse,
  ],
  [
    "a check with an exception that tells secrets",
    (w) => {
      w.agg.on.check = () => {
        throw new Error(`${MARK.session} ${MARK.code}`);
      };
      return [good, "", "", "y"];
    },
    inUse,
  ],
  [
    "an exception that tells secrets",
    () => [
      good,
      () => {
        throw new Error(`${MARK.session} ${MARK.code}`);
      },
    ],
  ],
];

const NEVER = Object.values(MARK);
/** Names and number ends may be in a prompt, but nothing else. */
const NOT_IN_PROMPTS = NEVER.filter((mark) => mark !== MARK.name && mark !== MARK.numberEnd);

function expectNoMarks(w: World, ran: Ran): void {
  const lines = [...ran.out.filter((line) => line !== ADDRESS), ...ran.err];
  const state = w.agg.attempts[0]?.state ?? "no state";
  for (const line of lines)
    for (const mark of [...NEVER, state]) expect(line.includes(mark), line).toBe(false);
  for (const prompt of ran.prompts)
    for (const mark of [...NOT_IN_PROMPTS, state])
      expect(prompt.includes(mark), prompt).toBe(false);
}

function marksInFiles(w: World): string[] {
  const texts = [...NEVER, ...w.agg.attempts.map(({ state }) => state)].filter((t) => t !== "");
  return allFiles(w.setup.dataDir).flatMap(({ bytes }) =>
    texts.filter((text) => bytes.includes(Buffer.from(text, "utf8"))),
  );
}

describe("CC14 markers", () => {
  for (const [name, prepare, doc] of RUNS)
    it(`${name}: no marker on a line, in a prompt beyond names and number ends, or in a file of the store`, async () => {
      const w = await markedWorld(doc);
      if (doc !== undefined) w.agg.open.set(OLD, UNTIL);
      const inFiles: string[] = [];
      const ran = await give(w, prepare(w), {
        moment: () => {
          inFiles.push(...marksInFiles(w));
          return undefined;
        },
      });
      inFiles.push(...marksInFiles(w));
      expectNoMarks(w, ran);
      expect(inFiles).toEqual([]);
      expect(allFiles(w.setup.dataDir).length).toBeGreaterThan(0);
    });

  it("names and number ends are in the prompts, so the check above looks at the right texts", async () => {
    const w = await markedWorld();
    const ran = await give(w, [good, "1", "1", "y"]);
    for (const prompt of ran.prompts.slice(1)) {
      expect(prompt).toContain(MARK.name);
      expect(prompt).toContain(`…${MARK.numberEnd}`);
    }
  });
});

describe("CC14 every line has a form of the SPEC", () => {
  it("and the runs together reach every form that a give can print after its start", async () => {
    const out = new Set<string>();
    const err = new Set<string>();
    for (const [, prepare, doc] of RUNS) {
      const w = await markedWorld(doc);
      if (doc !== undefined) w.agg.open.set(OLD, UNTIL);
      const ran = await give(w, prepare(w));
      for (const line of ran.out) out.add(line);
      for (const line of ran.err) err.add(line);
    }
    const missing = (forms: readonly RegExp[], lines: ReadonlySet<string>): string[] =>
      forms.filter((form) => ![...lines].some((line) => form.test(line))).map(String);
    expect(out).toContain(OPEN_THIS);
    expect(missing(OUT_FORMS, out)).toEqual([]);
    expect(missing(ERR_RUN_FORMS, err)).toEqual([]);
  }, 20_000);
});

describe("CC14 the only path in a line is that of the config file", () => {
  it("in the lines of formatConfigIssues, which hold no other marker", async () => {
    const w = await world({
      marked: true,
      config: (doc) => {
        adapterIn(doc).redirect_url = `http://${MARK.address}.example/`;
        adapterIn(doc)[MARK.code] = 1;
      },
    });
    const ran = await give(w, [], { forms: false });
    expect(ran.code).toBe(1);
    expect(ran.err.length).toBeGreaterThan(0);
    for (const line of ran.err) {
      expect(line.startsWith(`${w.setup.configPath}: `)).toBe(true);
      expect(line.slice(w.setup.configPath.length)).not.toContain(MARK.path);
      expect(line).not.toContain(MARK.address);
    }
  });

  it("no path of the facts, the secrets or the store when each of them cannot be used", async () => {
    const w = await world({ marked: true });
    const refusals = [
      await give(w, [], { factsPath: `${w.setup.factsPath}-none` }),
      await give(w, [], { repoDir: w.setup.secretsDir, forms: false }),
    ];
    writeFacts(w.setup, () => []);
    refusals.push(await give(w, []));
    expect(refusals.map(({ code }) => code)).toEqual([1, 1, 1]);
    for (const { err } of refusals) {
      expect(err).toHaveLength(1);
      expect(err[0]).not.toContain(MARK.path);
      expect(err[0]).not.toContain("/");
    }
  });
});
