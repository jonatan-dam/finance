// T077 consent command: output and exceptions of `status`, `status --check`, `revoke` and `revoke --forget`
// (src/consent-command/SPEC.md § Output, § Messages, § Exit codes; acceptance criterion CC30). Every id, account and
// credential of the marked worlds holds a distinctive marker. The forms of the lines are checked by the helper after
// every run of every test; here the runs together must also reach every form of these commands.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCOUNT_C,
  BANK,
  BANK_C,
  CREDENTIALS_C,
  credentialsText,
  currentOf,
  damage,
  END,
  END_SHOWN,
  failSaves,
  type GiveOptions,
  MARK,
  NETWORK,
  OTHER_ERR_RUN_FORMS,
  OTHER_OUT_FORMS,
  putSecret,
  reply,
  run,
  statusReply,
  stored,
  UNEXPECTED,
  withBankC,
  withoutRoute,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRows } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { allFiles } from "../../tests/helpers/scenarios.js";

afterEach(removeTempDirs);

const APRIL = "2026-04-01T00:00:00.000Z";
const OLD = "2020-01-01T00:00:00.000Z";
const CHECK = ["status", "--check"];
const REVOKE = ["revoke", BANK];
const FORGET = ["revoke", "--forget", BANK];
const COMMANDS = [["status"], CHECK, REVOKE, FORGET] as const;

const S1 = `S-1-${MARK.session}`;
const S7 = `S-7-${MARK.session}`;
/** A consent in use and a session left over. */
const MARKED: StoredDoc = {
  current: {
    ...docD().current,
    sessionId: S1,
    links: [{ accountId: "acc-003", uid: `u1-${MARK.uid}`, matchKey: `m1-${MARK.matchKey}` }],
  },
  toEnd: [{ sessionId: S7, validUntil: APRIL }],
  mayBeOpen: [APRIL],
};
/** A body that tells secrets. */
const TELLS = { error: MARK.code, message: MARK.session };

type Case = {
  readonly args: readonly string[];
  readonly doc?: unknown;
  readonly prepare?: (w: World) => void;
  readonly none?: true;
};
/** Runs that together print every line that these commands can print after their start. */
const RUNS: Readonly<Record<string, Case>> = {
  status: { args: ["status"] },
  "status of an expired consent": {
    args: ["status"],
    prepare: (w) => {
      w.clock.at = "2026-06-01T10:00:00.000Z";
    },
  },
  "status of an invalid document": { args: ["status"], doc: { [MARK.session]: MARK.uid } },
  "status without a bank on this route": { args: ["status"], none: true },
  "status --check": { args: CHECK },
  "status --check of a consent that is not active": {
    args: CHECK,
    prepare: (w) => {
      w.agg.on.check = () => statusReply(MARK.session, END);
    },
  },
  "status --check that fails, with bodies that tell secrets": {
    args: CHECK,
    prepare: (w) => {
      w.agg.on.check = () => reply(404, TELLS);
      w.agg.on.end = () => reply(500, TELLS);
    },
  },
  "status --check with wrong credentials": {
    args: CHECK,
    prepare: (w) => putSecret(w.setup, "enable-banking-app", MARK.credentials),
  },
  "status --check after a stop signal": {
    args: CHECK,
    prepare: (w) => {
      // At the first now() after the start; the signal is read before the first request.
      w.beforeNow = () => {
        w.signal.stopped = true;
      };
    },
  },
  "status --check with an exception that tells secrets": {
    args: CHECK,
    prepare: (w) => {
      w.agg.on.check = () => {
        throw new Error(`${MARK.session} ${MARK.code}`);
      };
    },
  },
  revoke: { args: REVOKE },
  "revoke that is not reached": {
    args: REVOKE,
    prepare: (w) => {
      w.agg.on.end = () => NETWORK;
    },
  },
  "revoke that is not saved": {
    args: REVOKE,
    prepare: (w) => {
      failSaves(w.setup);
    },
  },
  "revoke with an exception that tells secrets": {
    args: REVOKE,
    prepare: (w) => {
      w.agg.on.end = () => {
        throw new Error(`${MARK.session} ${MARK.code}`);
      };
    },
  },
  "revoke of nothing": { args: REVOKE, doc: emptyDoc() },
  "revoke --forget": { args: FORGET },
  "revoke --forget of an invalid document": { args: FORGET, doc: { [MARK.session]: MARK.uid } },
  "revoke --forget that is not saved": {
    args: FORGET,
    prepare: (w) => {
      failSaves(w.setup);
    },
  },
};

async function markedWorld({ doc = MARKED, prepare, none }: Case): Promise<World> {
  const w = await world({
    marked: true,
    doc,
    ...(none === true ? { config: withoutRoute } : {}),
    open: doc === MARKED ? { [S1]: END, [S7]: APRIL } : {},
  });
  prepare?.(w);
  return w;
}

describe("CC30 markers", () => {
  const marks = Object.values(MARK);
  const inFiles = (w: World): string[] =>
    allFiles(w.setup.dataDir).flatMap(({ bytes }) =>
      marks.filter((mark) => bytes.includes(Buffer.from(mark, "utf8"))),
    );

  for (const [name, one] of Object.entries(RUNS))
    it(`${name}: no marker on a line or in a file of the store`, async () => {
      const w = await markedWorld(one);
      const ran = await run(w, one.args);
      const lines = [...ran.out, ...ran.err];
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines)
        for (const mark of marks) expect(line.includes(mark), line).toBe(false);
      expect(ran.err).not.toContain(
        "usage: give <bank> | status [--check] | revoke [--forget] <bank>",
      );
      expect(ran.code).not.toBe(1);
      expect(inFiles(w)).toEqual([]);
    });

  it("the runs together reach every form that these commands can print after their start", async () => {
    const out: string[] = [];
    const err: string[] = [];
    for (const one of Object.values(RUNS)) {
      const ran = await run(await markedWorld(one), one.args);
      out.push(...ran.out);
      err.push(...ran.err);
    }
    const unreached = (forms: readonly RegExp[], lines: readonly string[]): string[] =>
      forms.filter((form) => !lines.some((line) => form.test(line))).map(String);
    expect(unreached(OTHER_OUT_FORMS, out)).toEqual([]);
    expect(unreached(OTHER_ERR_RUN_FORMS, err)).toEqual([]);
  });
});

/** `bank-b` and after it `bank-c`, each with a usable consent. */
async function twoBanks(b: StoredDoc = { ...emptyDoc(), current: currentOf() }): Promise<World> {
  const w = await world({
    config: withBankC("after"),
    doc: b,
    others: {
      [BANK_C]: {
        ...emptyDoc(),
        current: {
          ...currentOf([{ accountId: ACCOUNT_C, uid: "c1", matchKey: null }]),
          sessionId: "C-1",
        },
      },
    },
    open: { "C-1": END, ...(b.current === null ? {} : { "S-1": END }) },
  });
  putSecret(w.setup, CREDENTIALS_C, credentialsText());
  return w;
}
const fails = (): never => {
  throw new Error("synthetic exception");
};
const LINES_B = [
  `${BANK}: usable until ${END_SHOWN}`,
  `${BANK}: acc-003 linked`,
  `${BANK}: acc-004 linked`,
];

describe("CC30 an exception from out or err", () => {
  it("changes neither the exit code, the requests, the lines nor what is stored", async () => {
    for (const args of COMMANDS)
      for (const failing of [false, true]) {
        const results = [];
        for (const o of [{}, { out: fails, err: fails }] satisfies GiveOptions[]) {
          const w = await twoBanks();
          if (failing) w.agg.on = { end: () => NETWORK, check: () => reply(404) };
          const { code, timeline } = await run(w, args, o);
          results.push({ code, timeline, b: stored(w.setup), c: stored(w.setup, BANK_C) });
        }
        expect(results[1]).toEqual(results[0]);
        expect(results[0]?.code).toBe(failing && (args === CHECK || args === REVOKE) ? 2 : 0);
      }
  });
});

describe("CC30 any other exception", () => {
  it("before the first request or saved change: exit code 1, unexpected error, and no change", async () => {
    const cases: readonly (readonly [string, GiveOptions, boolean])[] = [
      ["stopped", { stopped: fails }, false],
      ["now", {}, true],
    ];
    for (const args of COMMANDS)
      for (const [name, options, clock] of cases) {
        const w = await twoBanks();
        if (clock) w.beforeNow = fails;
        const before = consentRows(w.setup.storePath);
        const ran = await run(w, args, options);
        const label = `${args.join(" ")}: ${name}`;
        expect(ran.code, label).toBe(1);
        expect(ran.err, label).toEqual([UNEXPECTED]);
        expect(ran.out, label).toEqual([]);
        expect(ran.calls, label).toEqual([]);
        expect(consentRows(w.setup.storePath), label).toEqual(before);
      }
  });

  it("from http in revoke: exit code 2, no lines of the bank, and the session stays in toEnd", async () => {
    const w = await twoBanks();
    w.agg.on.end = fails;
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["DELETE S-1"]);
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.out).toEqual([]);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [{ sessionId: "S-1", validUntil: END }] });
  });

  it("after the change of step 2 of revoke, before a request: exit code 2, and the session stays in toEnd", async () => {
    const w = await twoBanks();
    w.beforeNow = () => {
      if (stored(w.setup).revision > 1) fails();
    };
    const ran = await run(w, REVOKE);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual([]);
    expect(ran.err).toEqual([UNEXPECTED]);
    expect(ran.out).toEqual([]);
    expect(ran.doc.toEnd).toEqual([{ sessionId: "S-1", validUntil: END }]);
  });

  it("from http in status --check: exit code 2, and no further bank is checked or shown", async () => {
    const first = await twoBanks();
    first.agg.on.check = fails;
    const atFirst = await run(first, CHECK);
    expect(atFirst.code).toBe(2);
    expect(atFirst.calls).toEqual(["GET S-1"]);
    expect(atFirst.said).toEqual([UNEXPECTED]);
    expect(atFirst.out).toEqual([]);

    const second = await twoBanks();
    second.agg.on.check = (id) => (id === "C-1" ? fails() : undefined);
    const atSecond = await run(second, CHECK);
    expect(atSecond.code).toBe(2);
    expect(atSecond.said).toEqual([UNEXPECTED]);
    expect(atSecond.out).toEqual([...LINES_B, `${BANK}: checked, active until ${END_SHOWN}`]);
  });

  it("in status --check after a saved change without a request: exit code 2", async () => {
    const w = await twoBanks({ ...emptyDoc(), toEnd: [{ sessionId: "S-8", validUntil: OLD }] });
    w.beforeNow = () => {
      if (stored(w.setup).revision > 1) fails();
    };
    const ran = await run(w, CHECK);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual([]);
    expect(ran.err).toEqual([UNEXPECTED]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("from sleep, before a GET is sent again: exit code 2 and nothing is stored differently", async () => {
    const w = await twoBanks();
    w.agg.on.check = () => NETWORK;
    const before = consentRows(w.setup.storePath);
    const ran = await run(w, CHECK, { sleep: fails });
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.out).toEqual([]);
    expect(consentRows(w.setup.storePath)).toEqual(before);
  });

  it("in status after a document that could not be read: exit code 1, because nothing was requested or changed", async () => {
    const w = await twoBanks();
    w.agg.open.clear();
    damage(w.setup);
    w.beforeNow = fails;
    const ran = await run(w, ["status"]);
    expect(ran.code).toBe(1);
    expect(ran.err.at(-1)).toBe(UNEXPECTED);
    expect(ran.out).toEqual([]);
  });
});
