// T146 loan command: what it does with the store (src/loan-command/SPEC.md § Start of a command step 7, § Show, § Enter step 5,
// § Failures, § Exit codes). `openStore` is the real one; a layer around it takes notes and can make one call throw.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  documentOf,
  expectRefused,
  machine,
  type Ran,
  run,
  S,
  type Setup,
  storedEntries,
  UNEXPECTED,
} from "../../tests/helpers/loan-command.js";
import type { OpenStoreOptions } from "../store/index.js";
import { runLoanCommand } from "./index.js";

type Step = "list" | "add" | "add-stored" | "close";
const MARKER = "storemark-t146x";
const notes = vi.hoisted(() => ({
  on: false,
  throwAt: null as string | null,
  /** The loan whose `list` throws. */
  loanId: "",
  calls: [] as string[],
  keys: [] as Uint8Array[],
  /** The keys that were not all zeros when `list` was called. */
  keysAtList: 0,
}));

vi.mock("../store/index.js", async (load) => {
  const real = await load<typeof import("../store/index.js")>();
  const hit = (step: string): void => {
    if (notes.throwAt === step) throw new Error("synthetic storemark-t146x");
  };
  return {
    ...real,
    openStore: async (options: OpenStoreOptions) => {
      const opened = await real.openStore(options);
      if (!notes.on || !opened.ok) return opened;
      notes.keys.push(options.key);
      const { loanBalances } = opened.value;
      const store = {
        ...opened.value,
        loanBalances: {
          list: async (id: string) => {
            notes.calls.push(`list ${id}`);
            if (options.key.some((byte) => byte !== 0)) notes.keysAtList += 1;
            if (id === notes.loanId) hit("list");
            return loanBalances.list(id);
          },
          add: async (id: string, document: unknown) => {
            notes.calls.push(`add ${id}`);
            hit("add");
            const added = await loanBalances.add(id, document);
            hit("add-stored");
            return added;
          },
        },
        close: () => {
          notes.calls.push("close");
          opened.value.close();
          hit("close");
        },
      };
      return { ok: true, value: store };
    },
  };
});

beforeEach(() => {
  Object.assign(notes, {
    on: false,
    throwAt: null,
    loanId: "",
    calls: [],
    keys: [],
    keysAtList: 0,
  });
});
afterEach(removeTempDirs);

/** One command with the notes on; `throwAt` is the call that throws. */
async function noted(
  setup: Setup,
  args: readonly string[],
  answers: readonly string[] = [],
  throwAt: Step | null = null,
): Promise<Ran> {
  Object.assign(notes, { on: true, throwAt, calls: [], keys: [], keysAtList: 0 });
  try {
    return await run(setup, args, { answers, secret: [MARKER] });
  } finally {
    notes.on = false;
  }
}

const ENTER = ["enter", "loan-c"];
const ANSWERS = ["2030-02-28", "10150", "yes"];
const WITHDRAW = ["withdraw", "loan-c"];

describe("how the store is used", () => {
  it("the key is overwritten with zeros once openStore has returned", async () => {
    const setup = await machine({ stored: S });
    for (const [args, answers] of [
      [["show"], []],
      [ENTER, ANSWERS],
      [WITHDRAW, ["2030-01-31", "yes"]],
    ] as const) {
      const ran = await noted(setup, args, answers);
      expect(ran.code).toBe(0);
      expect(notes.keys).toHaveLength(1);
      expect(notes.keys[0]).toEqual(new Uint8Array(32));
      expect(notes.keysAtList).toBe(0);
    }
  });

  it("show lists each loan once, in config order, and closes the store", async () => {
    await noted(await machine({ stored: S }), ["show"]);
    expect(notes.calls).toEqual(["list loan-c", "list loan-q", "close"]);
  });

  it("enter and withdraw list only their loan, once, and call add once", async () => {
    const setup = await machine({ stored: S });
    await noted(setup, ENTER, ANSWERS);
    expect(notes.calls).toEqual(["list loan-c", "add loan-c", "close"]);
    await noted(setup, WITHDRAW, ["2030-01-31", "yes"]);
    expect(notes.calls).toEqual(["list loan-c", "add loan-c", "close"]);
  });
});

describe("exceptions of the store (§ Failures)", () => {
  it("from list: `storage` for that loan in show, and a refusal in enter and withdraw", async () => {
    const setup = await machine({ stored: S });
    notes.loanId = "loan-c";
    const shown = await noted(setup, ["show"], [], "list");
    expect(shown).toMatchObject({
      code: 2,
      err: [],
      out: ["loan-c: error, storage", "loan-q: no forecast, rate-unavailable, unknown-value"],
    });
    for (const args of [ENTER, WITHDRAW])
      expectRefused(
        await noted(setup, args, [], "list"),
        "loan-c: the stored balances cannot be read: storage",
      );
  });

  it("from add: `unexpected error` and 2, and it is not tried again", async () => {
    const setup = await machine({ stored: S });
    const ran = await noted(setup, ENTER, ANSWERS, "add");
    expect(ran).toMatchObject({ code: 2, err: [UNEXPECTED], added: [] });
    expect(ran.out).not.toContain("loan-c: stored");
    expect(notes.calls).toEqual(["list loan-c", "add loan-c", "close"]);
  });

  it("from add when the entry was stored all the same: also `unexpected error` and 2", async () => {
    const setup = await machine({ stored: S });
    const before = storedEntries(setup).length;
    // Not with `run`, which checks that nothing was added when the code is 2.
    Object.assign(notes, { on: true, throwAt: "add-stored" });
    const answers = [...ANSWERS];
    const [out, err]: [string[], string[]] = [[], []];
    const code = await runLoanCommand({
      args: ENTER,
      env: setup.env,
      repoDir: setup.repoDir,
      factsPath: setup.factsPath,
      stdoutIsTerminal: true,
      interactive: true,
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      ask: () => Promise.resolve(answers.shift() ?? null),
      stopped: () => false,
      now: () => new Date("2030-04-05T12:00:00Z"),
    });
    notes.on = false;
    expect([code, err]).toEqual([2, [`finance loans: ${UNEXPECTED}`]]);
    expect(out).not.toContain("loan-c: stored");
    expect(storedEntries(setup)).toHaveLength(before + 1);
    expect(notes.calls.at(-1)).toBe("close");
  });

  it("from closing the store: ignored", async () => {
    const setup = await machine({ stored: S });
    expect(await noted(setup, ["show"], [], "close")).toMatchObject({ code: 0, err: [] });
    const ran = await noted(setup, ENTER, ANSWERS, "close");
    expect(ran).toMatchObject({
      code: 0,
      err: [],
      added: [documentOf("loan-c", "2030-02-28", 1_015_000)],
    });
  });
});
