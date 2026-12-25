// T077 consent command: the refusals at the start of `status`, `status --check`, `revoke` and `revoke --forget`
// (src/consent-command/SPEC.md § Start of a command, "Details (T077)"; acceptance criterion CC29). Each command has
// only the steps of its row there: a cause of another step must not refuse it. The worlds are marked, and no command
// has a terminal or may ask a question.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { emptyDoc, factId, KEYS } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  adapterIn,
  BANK,
  breakBankIds,
  CREDENTIALS,
  damage,
  MARK,
  MAX_DAYS_ID,
  profileIn,
  putSecret,
  type Ran,
  run,
  withoutRoute,
  world,
  type World,
  writeFacts,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRows } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fact, unknownFact } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

const NO_BANK = "the bank is not in the config, or does not use the aggregator";
const COMMANDS = {
  status: ["status"],
  "status --check": ["status", "--check"],
  revoke: ["revoke", BANK],
  "revoke --forget": ["revoke", "--forget", BANK],
} as const;
type Command = keyof typeof COMMANDS;
const ALL = Object.keys(COMMANDS) as Command[];
const WITH_FACTS: readonly Command[] = ["status --check", "revoke"];
const REVOKES: readonly Command[] = ["revoke", "revoke --forget"];

/** What is wrong before the command starts. A later change of the same thing replaces an earlier one. */
type Stage = {
  args: string[];
  stopped: boolean;
  doc: unknown;
  config: ((doc: JsonObject) => void)[];
  /** Facts by id: replaced, or null when the file does not have it. */
  facts: Map<string, JsonObject | null>;
  /** Changes of files, of the store and of the environment, made last. */
  files: ((w: World) => void)[];
};

/** Something is stored that every command would show, end or remove. */
const KEPT = {
  ...emptyDoc(),
  toEnd: [{ sessionId: "S-0", validUntil: "2026-04-01T00:00:00.000Z" }],
};

async function start(
  command: Command,
  prepare: (s: Stage) => void,
): Promise<{ ran: Ran; w: World; before: unknown }> {
  const s: Stage = {
    args: [...COMMANDS[command]],
    stopped: false,
    doc: KEPT,
    config: [],
    facts: new Map(),
    files: [],
  };
  prepare(s);
  const w = await world({
    marked: true,
    doc: s.doc,
    config: (doc) => {
      for (const edit of s.config) edit(doc);
    },
  });
  writeFacts(w.setup, (facts) =>
    facts.flatMap((f) => {
      const changed = s.facts.get(f.id as string);
      return changed === undefined ? [f] : changed === null ? [] : [changed];
    }),
  );
  for (const change of s.files) change(w);
  w.signal.stopped = s.stopped;
  const before = consentRows(w.setup.storePath);
  return { ran: await run(w, s.args, { forms: false }), w, before };
}

/** Refused with exactly these lines, without a request, a change or a line on stdout. */
async function expectRefused(
  command: Command,
  prepare: (s: Stage) => void,
  lines: readonly string[] | ((w: World) => readonly string[]),
): Promise<void> {
  const { ran, w, before } = await start(command, prepare);
  expect(ran.err, command).toEqual(typeof lines === "function" ? lines(w) : lines);
  expect(ran.code, command).toBe(1);
  expect(ran.out, command).toEqual([]);
  expect(w.agg.requests, command).toEqual([]);
  expect(consentRows(w.setup.storePath), command).toEqual(before);
}

const missing = (name: string): string => formatSecretError({ kind: "missing", name });
const removeSecret = (name: string) => (s: Stage) =>
  s.files.push((w) => {
    rmSync(join(w.setup.secretsDir, name));
  });
const secret = (name: string, text: string) => (s: Stage) =>
  s.files.push((w) => putSecret(w.setup, name, text));
/** Replaces the last argument, which is the bank. */
const bank = (id: string) => (s: Stage) => s.args.splice(-1, 1, id);

type Cause = readonly [
  name: string,
  commands: readonly Command[],
  apply: (s: Stage) => unknown,
  message: string,
];
/** One cause per check, in the order of § Start, with the commands that have its step. */
const CAUSES: readonly Cause[] = [
  [
    "no config",
    ALL,
    (s) => s.files.push((w) => (w.setup.env.FINANCE_CONFIG = "")),
    "FINANCE_CONFIG is not set",
  ],
  ["a bank that has not the form of an id", REVOKES, bank(`Bank ${MARK.argument}`), NO_BANK],
  ["a bank that is not configured", ["revoke"], bank("bank-x"), NO_BANK],
  ["a bank on another route", ["revoke"], bank("bank-a"), NO_BANK],
  [
    "no facts file",
    WITH_FACTS,
    (s) =>
      s.files.push((w) => {
        rmSync(w.setup.factsPath);
      }),
    "facts: cannot be read",
  ],
  ...KEYS.map(
    (key): Cause => [
      `${key} unknown`,
      WITH_FACTS,
      (s) => s.facts.set(factId(key), unknownFact(factId(key))),
      `fact ${factId(key)}: unknown`,
    ],
  ),
  [
    "no secrets directory",
    ALL,
    (s) => s.files.push((w) => (w.setup.env.FINANCE_SECRETS_DIR = "")),
    formatSecretError({ kind: "not-configured" }),
  ],
  ["no store path", ALL, removeSecret("store-path"), missing("store-path")],
  ["no store key", ALL, removeSecret("store-key"), missing("store-key")],
  ["no credentials", ["revoke"], removeSecret(CREDENTIALS), missing(CREDENTIALS)],
  [
    "wrong credentials",
    ["revoke"],
    secret(CREDENTIALS, MARK.credentials),
    `${BANK}: the credentials do not have the right form`,
  ],
  ["the key of another store", ALL, secret("store-key", "8".repeat(64)), "store: wrong-key"],
  ["a bank that is neither configured nor stored", ["revoke --forget"], bank("bank-x"), NO_BANK],
  [
    "a document that the store cannot open",
    REVOKES,
    (s) =>
      s.files.push((w) => {
        damage(w.setup);
      }),
    `${BANK}: the stored consent cannot be read: storage`,
  ],
  [
    "a document that is not valid",
    ["revoke"],
    (s) => (s.doc = { ...KEPT, [MARK.session]: 1 }),
    `${BANK}: the stored consent cannot be read: stored-invalid`,
  ],
  ["a stop signal", ALL, (s) => (s.stopped = true), "stopped by a signal"],
];
const causesOf = (command: Command): readonly Cause[] =>
  CAUSES.filter(([, commands]) => commands.includes(command));

describe("CC29 each cause refuses the commands that have its step", () => {
  for (const [name, commands, apply, message] of CAUSES)
    it(`${name}: ${commands.join(", ")}`, async () => {
      for (const command of commands) await expectRefused(command, apply, [message]);
      for (const mark of Object.values(MARK)) expect(message).not.toContain(mark);
    });

  it("a config with two errors gives one line per line of formatConfigIssues", async () => {
    for (const command of ALL)
      await expectRefused(
        command,
        (s) =>
          s.config.push((doc) => {
            adapterIn(doc).max_retries = -1;
            profileIn(doc).consent_days = 0;
          }),
        (w) => {
          const loaded = loadConfig(w.setup.configPath);
          if (loaded.ok) throw new Error("the config of this test should not be valid");
          const lines = formatConfigIssues(loaded.error).split("\n");
          expect(lines).toHaveLength(2);
          return lines;
        },
      );
  });

  it("a facts file that is not JSON, and each fact that is not in the file or has a wrong form", async () => {
    for (const command of WITH_FACTS) {
      await expectRefused(
        command,
        (s) => s.files.push((w) => writeWithMode(w.setup.factsPath, `{ ${MARK.fact}`)),
        ["facts: cannot be read"],
      );
      for (const id of KEYS.map(factId)) {
        await expectRefused(command, (s) => s.facts.set(id, null), [`fact ${id}: unknown`]);
        const wrong = fact(id, { value: ` ${MARK.fact} `, unit: "text" });
        await expectRefused(command, (s) => s.facts.set(id, wrong), [`fact ${id}: invalid`]);
      }
    }
  });

  it("a secrets directory inside the repository, a relative store path, a short store key and a store that does not open", async () => {
    for (const command of ALL) {
      await expectRefused(
        command,
        (s) => s.files.push((w) => (w.setup.env.FINANCE_SECRETS_DIR = w.setup.repoDir)),
        [formatSecretError({ kind: "dir-in-repository" })],
      );
      await expectRefused(command, secret("store-path", `${MARK.path}/app.db\n`), [
        formatSecretError({ kind: "invalid-path", name: "store-path" }),
      ]);
      await expectRefused(command, secret("store-key", "7".repeat(62)), [
        formatSecretError({ kind: "invalid-key", name: "store-key" }),
      ]);
      await expectRefused(
        command,
        (s) => s.files.push((w) => putSecret(w.setup, "store-path", w.setup.dataDir)),
        ["store: open-failed"],
      );
    }
  });

  it("revoke --forget of an id that is not configured, when bankIds() fails", () =>
    expectRefused(
      "revoke --forget",
      (s) => {
        bank("bank-x")(s);
        s.files.push((w) => {
          breakBankIds(w.setup);
        });
      },
      ["store: storage"],
    ));
});

describe("CC29 with several causes, the first one in the order of § Start is reported", () => {
  for (const command of ALL) {
    const causes = causesOf(command);
    for (const [i, [name, , , message]] of causes.entries())
      it(`${command}: ${name}, with every later cause too`, () =>
        expectRefused(
          command,
          (s) => {
            // From the last to this one, so that an earlier cause replaces a later one of the same thing.
            for (const [, , apply] of causes.slice(i).reverse()) apply(s);
          },
          [message],
        ));
  }
});

/** Causes of steps that only `give` has. */
const ONLY_GIVE: readonly ((s: Stage) => unknown)[] = [
  (s) => s.config.push((doc) => (profileIn(doc).dedup_fields = ["nope"])),
  (s) => s.config.push((doc) => (adapterIn(doc).redirect_url = "https://app.example/?state=x")),
  (s) =>
    s.config.push((doc) => {
      for (const a of doc.accounts as JsonObject[]) a.bank = "bank-a";
    }),
  (s) => s.facts.set(MAX_DAYS_ID, unknownFact(MAX_DAYS_ID, "days")),
  (s) => s.facts.set(MAX_DAYS_ID, fact(MAX_DAYS_ID, { value: "89", unit: "days" })),
];

describe("CC29 a cause of a step that a command does not have does not refuse it", () => {
  /** The exit code with each such cause by itself. A document that cannot be read gives 2 in `status`. */
  const codeOf = async (command: Command, apply: (s: Stage) => unknown): Promise<number | null> => {
    const { ran } = await start(command, apply);
    expect(ran.out.length + ran.err.length).toBeGreaterThan(0);
    return ran.code;
  };

  it("what only give checks: checkBank, redirect_url, the accounts and psd2.consent.max_days", async () => {
    for (const command of ALL)
      for (const apply of ONLY_GIVE) expect(await codeOf(command, apply), command).toBe(0);
  });

  it("status and revoke --forget: the facts and the credentials", async () => {
    let count = 0;
    for (const [name, commands, apply] of CAUSES) {
      if (!/facts file|unknown$|credentials$/.test(name)) continue;
      for (const command of ["status", "revoke --forget"] as const) {
        expect(commands).not.toContain(command);
        expect(await codeOf(command, apply), `${command}: ${name}`).toBe(0);
        count += 1;
      }
    }
    expect(count).toBe(2 * (KEYS.length + 3));
  });

  it("status and status --check: credentials or a document that cannot be used give 2, not a refusal", async () => {
    for (const apply of [
      removeSecret(CREDENTIALS),
      secret(CREDENTIALS, "synthetic"),
      (s: Stage) => (s.doc = null),
      (s: Stage) =>
        s.files.push((w) => {
          damage(w.setup);
        }),
    ])
      expect(await codeOf("status --check", apply)).toBe(2);
    expect(await codeOf("status", (s) => (s.doc = null))).toBe(2);
  });

  it("status --check without a bank on this route reads no facts, and revoke --forget of a configured bank no bankIds()", async () => {
    const noFacts = (s: Stage): void => {
      s.config.push(withoutRoute);
      s.files.push((w) => {
        rmSync(w.setup.factsPath);
      });
    };
    expect(await codeOf("status --check", noFacts)).toBe(0);
    const noList = (s: Stage) =>
      s.files.push((w) => {
        breakBankIds(w.setup);
      });
    expect(await codeOf("revoke --forget", noList)).toBe(0);
  });

  it("a document that is not valid does not refuse revoke --forget", async () => {
    expect(await codeOf("revoke --forget", (s) => (s.doc = null))).toBe(0);
  });
});
