// T074 consent command: changes of the stored document while another process saves too, and exceptions
// (src/consent-command/SPEC.md § Stored document "Change" and "Details of a change", § Exit codes; acceptance
// criteria CC25 and CC26). Another process saves inside the injected now(), which each try of a change reads
// between its load and its save.
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, type StoredDoc } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Answer,
  BANK,
  doing,
  END,
  END_SHOWN,
  give,
  type GiveOptions,
  good,
  mayBeOpenLine,
  NOT_CHANGED,
  NOW,
  refused,
  reply,
  saveAsOther,
  stored,
  UNEXPECTED,
  world,
  type World,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";

afterEach(removeTempDirs);

const CONFLICT = `${BANK}: not saved: conflict`;
const S1 = { sessionId: "S-1", validUntil: END };
/** What the other process adds, one for each of its saves. */
const OTHERS = ["2026-04-01T00:00:00.000Z", "2026-04-02T00:00:00.000Z", "2026-04-03T00:00:00.000Z"];

/** From now on, the next `times` reads of now() come with a save by another process. */
function otherSaves(w: World, times: number): void {
  let done = 0;
  w.beforeNow = () => {
    const entry = OTHERS[done];
    if (done >= times || entry === undefined) return;
    done += 1;
    saveAsOther(w.setup, (doc) => ({ ...doc, mayBeOpen: [...doc.mayBeOpen, entry] }));
  };
}

/** The three changes of a first `give`; each run starts the other process just before one of them. */
const STEPS = ["step 4", "step 6", "step 8"] as const;
async function withOther(step: (typeof STEPS)[number], times: number) {
  const w = await world();
  const at = (s: string) => () => {
    if (s === step) otherSaves(w, times);
  };
  w.agg.on.exchange = () => {
    at("step 6")();
    return undefined;
  };
  const answers: Answer[] = [doing(at("step 4"), good)];
  // With three conflicts the command does not come further than the change itself.
  if (step === "step 8" || times < 3) answers.push("1", "1", doing(at("step 8"), "y"));
  return { w, ran: await give(w, answers) };
}

describe("CC25 a revision-conflict", () => {
  for (const step of STEPS) {
    it(`${step}: after one and after two conflicts the change is made on the newest document`, async () => {
      for (const times of [1, 2]) {
        const { w, ran } = await withOther(step, times);
        expect(ran.code).toBe(0);
        expect(ran.said).toEqual([]);
        expect(ran.doc.current?.sessionId).toBe("S-1");
        expect(ran.doc.toEnd).toEqual([]);
        expect(ran.doc.mayBeOpen).toEqual(OTHERS.slice(0, times));
        // Three changes of the command, and those of the other process.
        expect(stored(w.setup).revision).toBe(3 + times);
      }
    });
  }

  it("step 4: the third one gives not saved: conflict, and nothing is exchanged", async () => {
    const { ran } = await withOther("step 4", 3);
    expect(ran.code).toBe(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.said).toEqual([CONFLICT, NOT_CHANGED]);
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: OTHERS });
  });

  for (const step of ["step 6", "step 8"] as const)
    it(`${step}: the third one gives not saved: conflict, and the new session is ended`, async () => {
      const { w, ran } = await withOther(step, 3);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
      expect(ran.said).toEqual([CONFLICT, NOT_CHANGED]);
      expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: OTHERS });
      expect(w.agg.open.size).toBe(0);
    });
});

describe("CC25 a change drops the expired entries", () => {
  it("those whose instant is not after now, in toEnd and mayBeOpen, and no others", async () => {
    const later = "2026-03-01T10:00:00.001Z";
    const w = await world({
      doc: {
        current: null,
        toEnd: [
          { sessionId: "S-5", validUntil: "2026-02-01T00:00:00.000Z" },
          { sessionId: "S-6", validUntil: later },
          { sessionId: "S-7", validUntil: NOW },
        ],
        mayBeOpen: [NOW, later, "2026-02-01T00:00:00.000Z"],
      },
      open: { "S-6": later },
    });
    let first: StoredDoc | null = null;
    w.agg.on.exchange = () => {
      first = stored(w.setup).doc;
      return reply(400);
    };
    const ran = await give(w, [good]);
    expect(first).toEqual({
      current: null,
      toEnd: [{ sessionId: "S-6", validUntil: later }],
      mayBeOpen: [later, END],
    });
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-6"]);
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [later] });
  });
});

describe("CC25 another process has acted during the linking", () => {
  const last = (act: () => void): Answer[] => [good, "1", "1", doing(act, "y")];

  it("it saved a current: conflict, the other consent stays, and the new session is ended", async () => {
    const w = await world();
    const { current } = docD();
    const other = { ...current, sessionId: "S-9" };
    const ran = await give(
      w,
      last(() => {
        w.agg.open.set("S-9", other.validUntil);
        saveAsOther(w.setup, (doc) => ({ ...doc, current: other }));
      }),
    );
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([CONFLICT, NOT_CHANGED]);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.doc).toEqual({ ...emptyDoc(), current: other });
    expect([...w.agg.open.keys()]).toEqual(["S-9"]);
  });

  it("it removed the new session from toEnd: conflict, current stays null, and nothing is ended", async () => {
    const w = await world();
    const ran = await give(
      w,
      last(() => {
        w.agg.open.delete("S-1");
        saveAsOther(w.setup, (doc) => ({ ...doc, toEnd: [] }));
      }),
    );
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([CONFLICT, NOT_CHANGED]);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("it removed the entry of mayBeOpen during the change of step 6: the change still succeeds", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      w.beforeNow = () => {
        w.beforeNow = null;
        saveAsOther(w.setup, (doc) => ({ ...doc, mayBeOpen: [] }));
      };
      return undefined;
    };
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.said).toEqual([]);
    expect(ran.doc).toMatchObject({ current: { sessionId: "S-1" }, toEnd: [], mayBeOpen: [] });
  });

  it("it left a document that is not valid: not saved, and the command says that it cannot be read", async () => {
    const w = await world();
    const ran = await give(
      w,
      last(() => {
        w.agg.open.delete("S-1");
        saveAsOther(w.setup, () => ({ synthetic: 1 }));
      }),
    );
    expect(ran.code).toBe(2);
    expect(ran.said[0]).toBe(`${BANK}: not saved: stored-invalid`);
    expect(ran.said).toContain(`${BANK}: the stored consent cannot be read: stored-invalid`);
    expect(ran.said.at(-1)).toBe(NOT_CHANGED);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.doc).toEqual({ synthetic: 1 });
  });
});

describe("CC25 a new session with an id that the document already holds", () => {
  it("gives not saved: stored-invalid, a DELETE for it at once, and exit 2", async () => {
    const until = "2026-04-01T00:00:00.000Z";
    const w = await world({
      doc: { ...emptyDoc(), toEnd: [{ sessionId: "S-1", validUntil: until }] },
      open: { "S-1": until },
    });
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.calls.slice(0, 3)).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
    expect(ran.said[0]).toBe(`${BANK}: not saved: stored-invalid`);
    expect(ran.said.at(-1)).toBe(NOT_CHANGED);
    expect(ran.doc).toEqual(emptyDoc());
    expect(w.agg.open.size).toBe(0);
  });
});

/** The message of an exception could hold anything, so it is never shown. */
const boom = (): never => {
  throw new Error("synthetic exception");
};

describe("CC26 an exception from out or err", () => {
  it("changes neither the exit code nor the stored document, for a consent and for a refusal at the bank", async () => {
    for (const answers of [[good, "1", "1", "y"], [refused]]) {
      const quiet = await give(await world(), answers);
      for (const broken of [{ out: boom }, { err: boom }, { out: boom, err: boom }]) {
        const ran = await give(await world(), answers, broken);
        expect(ran.code).toBe(quiet.code);
        expect(ran.calls).toEqual(quiet.calls);
        expect(ran.out).toEqual(quiet.out);
        expect(ran.err).toEqual(quiet.err);
        const { current, ...rest } = ran.doc;
        expect(rest).toEqual({ toEnd: [], mayBeOpen: [] });
        expect(current?.links).toEqual(quiet.doc.current?.links);
      }
    }
  });

  it("a refusal at the start still gives 1", async () => {
    const ran = await give(await world(), [], { args: [], err: boom });
    expect(ran.code).toBe(1);
  });
});

describe("CC26 exceptions before the first request give 1", () => {
  const cases: readonly (readonly [string, GiveOptions])[] = [
    ["randomBytes throws", { randomBytes: boom }],
    ["randomBytes gives 31 bytes", { randomBytes: () => new Uint8Array(31) }],
    ["randomBytes gives 33 bytes", { randomBytes: () => new Uint8Array(33) }],
    ["randomBytes gives no bytes", { randomBytes: () => new Uint8Array(0) }],
    ["stopped throws", { stopped: boom }],
  ];
  for (const [name, broken] of cases)
    it(name, async () => {
      const w = await world();
      const ran = await give(w, [], broken);
      expect(ran.code).toBe(1);
      expect(ran.err).toEqual([UNEXPECTED]);
      expect(ran.out).toEqual([]);
      expect(ran.calls).toEqual([]);
      expect(stored(w.setup).revision).toBe(0);
    });

  it("now throws", async () => {
    const w = await world();
    w.beforeNow = boom;
    const ran = await give(w, []);
    expect(ran.code).toBe(1);
    expect(ran.err).toEqual([UNEXPECTED]);
    expect(ran.calls).toEqual([]);
  });
});

describe("CC26 later exceptions give 2, without a summary", () => {
  it("http during the exchange: the entry stays, and a session may be open", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      w.agg.openNext();
      return boom();
    };
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect([...ran.said].sort()).toEqual([mayBeOpenLine(END_SHOWN), UNEXPECTED].sort());
    expect(ran.out).toHaveLength(2);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions"]);
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [END] });
  });

  it("now during the change of step 6: the entry stays, and a session may be open", async () => {
    const w = await world();
    w.agg.on.exchange = () => {
      w.beforeNow = () => {
        w.beforeNow = null;
        boom();
      };
      return undefined;
    };
    const ran = await give(w, [good]);
    expect(ran.code).toBe(2);
    expect(ran.said).toContain(UNEXPECTED);
    expect(ran.said).toContain(mayBeOpenLine(END_SHOWN));
    expect(ran.doc).toEqual({ ...emptyDoc(), mayBeOpen: [END] });
  });

  it("ask at the paste: nothing is exchanged or stored", async () => {
    const w = await world();
    const ran = await give(w, [boom]);
    expect(ran.code).toBe(2);
    expect(ran.said).toEqual([UNEXPECTED]);
    expect(ran.out).toHaveLength(2);
    expect(ran.calls).toEqual(["POST /auth"]);
    expect(ran.doc).toEqual(emptyDoc());
  });

  it("ask at each question of the linking: the new session is ended", async () => {
    for (const answers of [
      [good, boom],
      [good, "1", boom],
      [good, "1", "1", boom],
    ]) {
      const w = await world();
      const ran = await give(w, answers);
      expect(ran.code).toBe(2);
      expect(ran.said).toEqual([UNEXPECTED]);
      expect(ran.out).toHaveLength(2);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });

  it("stopped and randomBytes after the last answer: the new session is ended", async () => {
    for (const make of [
      (w: World, broken: { value: boolean }): GiveOptions => ({
        stopped: () => (broken.value ? boom() : w.signal.stopped),
      }),
      (_: World, broken: { value: boolean }): GiveOptions => ({
        randomBytes: (count) => new Uint8Array(broken.value ? count - 1 : count).fill(7),
      }),
      (_: World, broken: { value: boolean }): GiveOptions => ({
        randomBytes: (count) => (broken.value ? boom() : new Uint8Array(count).fill(7)),
      }),
    ]) {
      const w = await world();
      const broken = { value: false };
      const last = doing(() => {
        broken.value = true;
      }, "y");
      const ran = await give(w, [good, "1", "1", last], make(w, broken));
      expect(ran.code).toBe(2);
      expect(ran.said).toEqual([UNEXPECTED]);
      expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-1"]);
      expect(ran.doc).toEqual(emptyDoc());
    }
  });

  it("http while the session is ended: it stays in toEnd, and the run ends with 2", async () => {
    const w = await world();
    w.agg.on.end = boom;
    const ran = await give(w, [good, "s", "s"]);
    expect(ran.code).toBe(2);
    expect(ran.said).toContain(UNEXPECTED);
    expect(ran.doc).toEqual({ ...emptyDoc(), toEnd: [S1] });
  });
});
