// T192 alert command: the examples X1 to X16 (src/alert-command/SPEC.md § Synthetic examples; criterion AC12). A real
// store in a temporary directory and a mail server that the test plays. `command` also checks after every run what holds
// for all of them (tests/helpers/alert-command.ts).
import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  ACCEPTS,
  alertMachine,
  type AlertMachine,
  command,
  damageList,
  DEFAULT_DATA,
  E,
  E_DUE,
  listOf,
  LOGIN_REFUSED,
  noBanks,
  type Over,
  S,
  saveListAsOther,
  WITHOUT_ACC_001,
  withoutMailServer,
} from "../../tests/helpers/alert-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { SUBJECT, TEXT } from "../../tests/helpers/alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { contents } from "../../tests/helpers/check-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { interestOf, missingDataDir } from "../../tests/helpers/check-tax-card.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Setup } from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { STOPPED_TEXT } from "../../tests/helpers/import-alerts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { readJson } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { TAX_TEXT } from "../../tests/helpers/tax-card-alerts.js";

afterEach(removeTempDirs);

type RawRun = {
  readonly login?: "refused";
  readonly lines: readonly (keyof typeof LINES)[] | null;
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly list:
    | { readonly revision: number; readonly keys: readonly string[] }
    | "damaged"
    | "no store file"
    | null;
  readonly exit: 0 | 1 | 2;
};
type RawExample = {
  readonly name: string;
  readonly setup: readonly string[];
  readonly list?: readonly string[];
  readonly runs: readonly RawRun[];
};
const { examples } = readJson("fixtures/alert-command/examples.json") as unknown as {
  readonly examples: readonly RawExample[];
};
if (
  examples.map(({ name }) => name.split(" ")[0]).join() !==
  Array.from({ length: 16 }, (_, i) => `X${String(i + 1)}`).join()
)
  throw new Error("the fixture must hold X1 to X16, each once");

const LINES = {
  "ending 14": TEXT.ending(14),
  gap: TEXT.gap,
  "too much": TAX_TEXT["too much"],
  stopped: STOPPED_TEXT,
} as const;
const keyOf = (key: string): string => ({ E, S })[key] ?? key;

/** What each word of `setup` changes: the machine, or the command on it. */
type Change = {
  readonly machine?: (e: RawExample) => AlertMachine;
  readonly after?: (setup: Setup) => void;
  readonly over?: (setup: Setup) => Over;
};
const CHANGES: Readonly<Record<string, Change>> = {
  "E is due": { machine: () => E_DUE },
  list: { machine: ({ list = [] }) => ({ list: list.map(keyOf) }) },
  "acc-003 as B3": { machine: () => ({ data: { ...DEFAULT_DATA, "acc-003": "B3" } }) },
  // Only together with the one above, in X6.
  "nothing for acc-001": { machine: () => ({ data: { ...WITHOUT_ACC_001, "acc-003": "B3" } }) },
  interest: { machine: () => ({ edits: [interestOf(10_000_000, 15_000_000)] }) },
  "consent of bank-a not valid": { machine: () => ({ consents: { "bank-a": "invalid" } }) },
  "no data": { over: (setup) => ({ dataDir: missingDataDir(setup) }) },
  "list damaged": { after: damageList },
  "clock not valid": { over: () => ({ now: () => new Date(Number.NaN) }) },
  "no mail server and no store": {
    machine: () => ({ edits: [withoutMailServer], store: false }),
  },
  "no bank and no store": {
    machine: () => ({ accounts: [], edits: [noBanks], store: false }),
  },
  "another command saves": {
    over: (setup) => ({
      onConnect: () => {
        saveListAsOther(setup, 1);
      },
    }),
  },
  argument: { over: () => ({ args: ["--show-amounts"] }) },
};

describe("AC12 the examples of the SPEC", () => {
  it.each(examples.map((e) => [e.name, e] as const))("%s", async (_name, e) => {
    const changes = e.setup.map((word) => {
      const change = CHANGES[word];
      if (change === undefined) throw new Error(`the fixture has an unknown setup: ${word}`);
      return change;
    });
    const machines = changes.map(({ machine }) => machine?.(e) ?? {});
    const setup = await alertMachine({
      ...machines.reduce<AlertMachine>((all, machine) => ({ ...all, ...machine }), {}),
      edits: machines.flatMap(({ edits = [] }) => edits),
    });
    for (const { after } of changes) after?.(setup);
    const before = contents(setup);

    expect(e.runs.length).toBeGreaterThan(0);
    for (const expected of e.runs) {
      const over: Over = Object.assign({}, ...changes.map((c) => c.over?.(setup) ?? {})) as Over;
      const { ran, mails } = await command(setup, {
        ...over,
        answers: expected.login === "refused" ? LOGIN_REFUSED : ACCEPTS,
      });
      expect(ran).toEqual({ code: expected.exit, out: expected.out, err: expected.err });
      expect(mails.map(({ subject, lines }) => ({ subject, lines }))).toEqual(
        expected.lines === null
          ? []
          : [{ subject: SUBJECT, lines: expected.lines.map((name) => LINES[name]) }],
      );
      if (expected.list === "no store file") expect(existsSync(setup.storePath)).toBe(false);
      else if (expected.list === "damaged") expect(contents(setup)).toEqual(before);
      else
        expect(await listOf(setup)).toEqual(
          expected.list === null
            ? { revision: 0, keys: [] }
            : { revision: expected.list.revision, keys: expected.list.keys.map(keyOf) },
        );
    }
  });
});
