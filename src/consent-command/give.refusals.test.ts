// T074, T075 and T077 consent command: the refusals at the start of `give`, and the arguments of every command (src/consent-command/SPEC.md § Arguments,
// § Start of a command, § Messages; acceptance criteria CC2 and CC24). Every refusal gives 1 with exactly its
// message, asks nothing, sends no request and changes no row. The worlds are marked: paths, arguments, wrong
// facts and credentials hold distinctive texts that no message may repeat.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { docD, emptyDoc, factId, KEYS } from "../../tests/helpers/consent-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  adapterIn,
  BANK,
  credentialsText,
  ERR_FORMS,
  give,
  good,
  MARK,
  MAX_DAYS_ID,
  OTHER_ERR_RUN_FORMS,
  profileIn,
  putSecret,
  type Ran,
  refused,
  run,
  SESSION_1,
  SESSION_2,
  withBankA,
  world,
  type World,
  writeFacts,
} from "../../tests/helpers/consent-give.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { consentRow, consentRows, putConsentRow } from "../../tests/helpers/consents.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { fact, unknownFact } from "../../tests/helpers/facts.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs, writeWithMode } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import { UNSTABLE_FIELDS } from "../adapters/enable-banking/index.js";
import { formatConfigIssues, loadConfig } from "../config/index.js";
import { formatSecretError } from "../secret-refs/index.js";

afterEach(removeTempDirs);

const USAGE = "usage: give <bank> | status [--check] | revoke [--forget] <bank>";
const NO_BANK = "the bank is not in the config, or does not use the aggregator";
const BAD_REDIRECT = "redirect_url must not have a parameter state, code or error";

/** What is wrong before the command starts. A later change of the same thing replaces an earlier one. */
type Stage = {
  args: string[];
  interactive: boolean;
  stopped: boolean;
  doc: unknown;
  config: ((doc: JsonObject) => void)[];
  /** Facts by id: replaced, or null when the file does not have it. */
  facts: Map<string, JsonObject | null>;
  /** Changes of files and of the environment, made last. */
  files: ((w: World) => void)[];
};

/** Something is stored already, so that a changed row would be seen. */
const KEPT = {
  ...emptyDoc(),
  toEnd: [{ sessionId: "S-0", validUntil: "2026-04-01T00:00:00.000Z" }],
};

/** Runs the command after `prepare`, and checks what every refusal has in common. */
async function refusal(prepare: (s: Stage) => void): Promise<{ ran: Ran; w: World }> {
  const s: Stage = {
    args: ["give", BANK],
    interactive: true,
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
  const ran = await give(w, [], { args: s.args, interactive: s.interactive, forms: false });
  expect(ran.code).toBe(1);
  expect(ran.out).toEqual([]);
  expect(ran.asked).toEqual([]);
  expect(w.agg.requests).toEqual([]);
  expect(consentRows(w.setup.storePath)).toEqual(before);
  return { ran, w };
}

/** Refused with exactly this one line, which holds no marker. */
async function expectRefused(prepare: (s: Stage) => void, message: string): Promise<void> {
  const { ran } = await refusal(prepare);
  expect(ran.err).toEqual([message]);
  for (const mark of Object.values(MARK)) expect(message).not.toContain(mark);
}

const missing = (name: string): string => formatSecretError({ kind: "missing", name });
const removeSecret = (name: string) => (w: World) => {
  rmSync(join(w.setup.secretsDir, name));
};

describe("CC2 step 1: the arguments", () => {
  const wrong: readonly (readonly string[])[] = [
    [],
    [""],
    ["give"],
    ["give", ""],
    ["give", "-x"],
    ["give", "--check"],
    ["give", "--forget", BANK],
    ["give", BANK, BANK],
    ["give", BANK, ""],
    [BANK, "give"],
    [BANK],
    ["Give", BANK],
    ["--help"],
    ["status", BANK],
    ["status", ""],
    ["status", "--check", "--check"],
    ["status", "--chec"],
    ["--check", "status"],
    ["revoke"],
    ["revoke", ""],
    ["revoke", "-x"],
    ["revoke", "--forget"],
    ["revoke", "--forget", ""],
    ["revoke", "--forget", "--forget"],
    ["revoke", "--forget", "--forget", BANK],
    ["revoke", `--forget=${BANK}`],
    ["revoke", BANK, "--forget"],
    ["revoke", "--check", BANK],
    ["revoke", BANK, BANK],
    ["give", BANK, MARK.argument],
    [MARK.argument, BANK],
    ["give", `--${MARK.argument}`],
  ];
  for (const args of wrong)
    it(`${JSON.stringify(args)} gives the usage message`, () =>
      expectRefused((s) => (s.args = [...args]), USAGE));

  it("give without a terminal", () =>
    expectRefused((s) => (s.interactive = false), "give needs a terminal"));
});

describe("CC2 step 2: the config", () => {
  it("FINANCE_CONFIG is not set", () =>
    expectRefused(
      (s) => s.files.push((w) => (w.setup.env.FINANCE_CONFIG = undefined)),
      "FINANCE_CONFIG is not set",
    ));

  it("no file at the path, and a config with two errors: one line per line of formatConfigIssues", async () => {
    for (const [prepare, count] of [
      [
        (s: Stage) =>
          s.files.push((w) => (w.setup.env.FINANCE_CONFIG = `${w.setup.configPath}-none`)),
        1,
      ],
      [
        (s: Stage) =>
          s.config.push((doc) => {
            adapterIn(doc).max_retries = -1;
            profileIn(doc).consent_days = 0;
          }),
        2,
      ],
    ] as const) {
      const { ran, w } = await refusal(prepare);
      const loaded = loadConfig(w.setup.env.FINANCE_CONFIG ?? "");
      if (loaded.ok) throw new Error("the config of this test should not be valid");
      const lines = formatConfigIssues(loaded.error).split("\n");
      expect(lines).toHaveLength(count);
      expect(ran.err).toEqual(lines);
    }
  });
});

describe("CC2 step 3: the bank", () => {
  for (const id of ["bank-x", "bank-a", "Bank-B", " bank-b", "constructor", MARK.argument])
    it(`${JSON.stringify(id)} is not a configured bank on this route`, () =>
      expectRefused((s) => {
        s.args = ["give", id];
        if (id === "bank-a") s.config.push(withBankA("acc-001"));
      }, NO_BANK));

  it("an error of checkBank gives its kind", async () => {
    for (const [edit, kind] of [
      [(p: JsonObject) => (p.booking_date_field = "status"), "unknown-field"],
      [(p: JsonObject) => (p.dedup_fields = [MARK.fact]), "unknown-field"],
      [(p: JsonObject) => (p.dedup_fields = [UNSTABLE_FIELDS[0] ?? ""]), "unstable-field"],
    ] as const)
      await expectRefused((s) => s.config.push((doc) => edit(profileIn(doc))), `${BANK}: ${kind}`);
  });

  it("no account is configured for the bank", () =>
    expectRefused(
      (s) =>
        s.config.push((doc) => {
          withBankA()(doc);
          for (const a of doc.accounts as JsonObject[]) a.bank = "bank-a";
        }),
      `${BANK}: no account is configured`,
    ));

  it("redirect_url has a parameter state, code or error, also an empty one or after another", async () => {
    for (const query of ["state=x", "code=x", "error=x", "a=1&code", "%73tate=x"])
      await expectRefused(
        (s) =>
          s.config.push((doc) => {
            adapterIn(doc).redirect_url = `https://app.example/consent/callback?${query}`;
          }),
        BAD_REDIRECT,
      );
  });
});

describe("CC2 step 4: the facts", () => {
  it("no facts file, a file that is not JSON, and one that is not a facts file", async () => {
    for (const change of [
      (w: World) => {
        rmSync(w.setup.factsPath);
      },
      (w: World) => writeWithMode(w.setup.factsPath, `{ ${MARK.fact}`),
      (w: World) => writeWithMode(w.setup.factsPath, `{ "_synthetic": true, "${MARK.fact}": 1 }`),
    ])
      await expectRefused((s) => s.files.push(change), "facts: cannot be read");
  });

  for (const id of [...KEYS.map(factId), MAX_DAYS_ID])
    it(`${id}: unknown, not in the file, and with a wrong form`, async () => {
      const unit = id === MAX_DAYS_ID ? "days" : "text";
      await expectRefused((s) => s.facts.set(id, unknownFact(id, unit)), `fact ${id}: unknown`);
      await expectRefused((s) => s.facts.set(id, null), `fact ${id}: unknown`);
      const wrong =
        id === MAX_DAYS_ID
          ? fact(id, { value: "100", unit: "text" })
          : fact(id, { value: ` ${MARK.fact} `, unit: "text" });
      await expectRefused((s) => s.facts.set(id, wrong), `fact ${id}: invalid`);
    });

  it("consent_days is one above the fact psd2.consent.max_days", () =>
    expectRefused(
      (s) => s.facts.set(MAX_DAYS_ID, fact(MAX_DAYS_ID, { value: "89", unit: "days" })),
      `${BANK}: consent-too-long`,
    ));
});

describe("CC2 step 5: the secrets", () => {
  it("FINANCE_SECRETS_DIR is not set, and a directory inside the repository", async () => {
    await expectRefused(
      (s) => s.files.push((w) => (w.setup.env.FINANCE_SECRETS_DIR = undefined)),
      formatSecretError({ kind: "not-configured" }),
    );
    await expectRefused(
      (s) => s.files.push((w) => (w.setup.env.FINANCE_SECRETS_DIR = w.setup.repoDir)),
      formatSecretError({ kind: "dir-in-repository" }),
    );
  });

  for (const name of ["store-path", "store-key", "enable-banking-app"])
    it(`the secret ${name} is missing`, () =>
      expectRefused((s) => s.files.push(removeSecret(name)), missing(name)));

  it("a store path that is relative, and a store key of 31 bytes", async () => {
    await expectRefused(
      (s) => s.files.push((w) => putSecret(w.setup, "store-path", `${MARK.path}/app.db\n`)),
      formatSecretError({ kind: "invalid-path", name: "store-path" }),
    );
    await expectRefused(
      (s) => s.files.push((w) => putSecret(w.setup, "store-key", "7".repeat(62))),
      formatSecretError({ kind: "invalid-key", name: "store-key" }),
    );
  });

  it("credentials without a key, and with an application id of a wrong form", async () => {
    for (const text of [
      `app-${MARK.credentials}\n`,
      credentialsText(`app ${MARK.credentials}`),
      credentialsText().replace("BEGIN", "BEGAN"),
    ])
      await expectRefused(
        (s) => s.files.push((w) => putSecret(w.setup, "enable-banking-app", text)),
        `${BANK}: the credentials do not have the right form`,
      );
  });
});

describe("CC2 steps 6 to 8: the store, the stored document and the stop signal", () => {
  it("the key of another store, and a store path that is a directory", async () => {
    await expectRefused(
      (s) => s.files.push((w) => putSecret(w.setup, "store-key", "8".repeat(64))),
      "store: wrong-key",
    );
    await expectRefused(
      (s) => s.files.push((w) => putSecret(w.setup, "store-path", w.setup.dataDir)),
      "store: open-failed",
    );
  });

  it("a stored document that is not valid, and a blob that does not open", async () => {
    const unreadable = `${BANK}: the stored consent cannot be read`;
    for (const doc of [null, { ...KEPT, [MARK.session]: 1 }, { ...KEPT, mayBeOpen: ["x"] }])
      await expectRefused((s) => (s.doc = doc), `${unreadable}: stored-invalid`);
    await expectRefused(
      (s) =>
        s.files.push((w) => {
          const row = consentRow(w.setup.storePath, BANK);
          putConsentRow(w.setup.storePath, { ...row, revision: row.revision + 1 });
        }),
      `${unreadable}: storage`,
    );
  });

  it("a stop signal that has come by step 8", () =>
    expectRefused((s) => (s.stopped = true), "stopped by a signal"));
});

/** One cause per check, in the order of § Start of a command. */
const CAUSES: readonly (readonly [string, (s: Stage) => void, string])[] = [
  ["wrong arguments", (s) => (s.args = ["give"]), USAGE],
  ["no terminal", (s) => (s.interactive = false), "give needs a terminal"],
  [
    "no config",
    (s) => s.files.push((w) => (w.setup.env.FINANCE_CONFIG = "")),
    "FINANCE_CONFIG is not set",
  ],
  ["unknown bank", (s) => (s.args = ["give", "bank-x"]), NO_BANK],
  [
    "error of checkBank",
    (s) => s.config.push((doc) => (profileIn(doc).dedup_fields = ["nope"])),
    `${BANK}: unknown-field`,
  ],
  [
    "no account",
    (s) =>
      s.config.push((doc) => {
        withBankA()(doc);
        for (const a of doc.accounts as JsonObject[]) a.bank = "bank-a";
      }),
    `${BANK}: no account is configured`,
  ],
  [
    "redirect_url with state",
    (s) => s.config.push((doc) => (adapterIn(doc).redirect_url = "https://app.example/?state=x")),
    BAD_REDIRECT,
  ],
  [
    "no facts file",
    (s) =>
      s.files.push((w) => {
        rmSync(w.setup.factsPath);
      }),
    "facts: cannot be read",
  ],
  ...KEYS.map(
    (key) =>
      [
        `${key} unknown`,
        (s: Stage) => s.facts.set(factId(key), unknownFact(factId(key))),
        `fact ${factId(key)}: unknown`,
      ] as const,
  ),
  [
    "max_days unknown",
    (s) => s.facts.set(MAX_DAYS_ID, unknownFact(MAX_DAYS_ID, "days")),
    `fact ${MAX_DAYS_ID}: unknown`,
  ],
  [
    "consent_days above the fact",
    (s) => s.facts.set(MAX_DAYS_ID, fact(MAX_DAYS_ID, { value: "89", unit: "days" })),
    `${BANK}: consent-too-long`,
  ],
  [
    "no secrets directory",
    (s) => s.files.push((w) => (w.setup.env.FINANCE_SECRETS_DIR = "")),
    formatSecretError({ kind: "not-configured" }),
  ],
  ["no store path", (s) => s.files.push(removeSecret("store-path")), missing("store-path")],
  ["no store key", (s) => s.files.push(removeSecret("store-key")), missing("store-key")],
  [
    "no credentials",
    (s) => s.files.push(removeSecret("enable-banking-app")),
    missing("enable-banking-app"),
  ],
  [
    "wrong credentials",
    (s) => s.files.push((w) => putSecret(w.setup, "enable-banking-app", "synthetic")),
    `${BANK}: the credentials do not have the right form`,
  ],
  [
    "wrong store key",
    (s) => s.files.push((w) => putSecret(w.setup, "store-key", "8".repeat(64))),
    "store: wrong-key",
  ],
  [
    "stored document not valid",
    (s) => (s.doc = { ...KEPT, extra: 1 }),
    `${BANK}: the stored consent cannot be read: stored-invalid`,
  ],
  ["stop signal", (s) => (s.stopped = true), "stopped by a signal"],
];

describe("CC2 with several causes, the first one in the order of § Start is reported", () => {
  for (const [i, [name, , message]] of CAUSES.entries())
    it(`${name}, with every later cause too`, () =>
      expectRefused((s) => {
        // From the last to this one, so that an earlier cause replaces a later one of the same thing.
        for (const [, apply] of CAUSES.slice(i).reverse()) apply(s);
      }, message));
});

describe("CC24 no valid form of the arguments is refused as not built", () => {
  it("status, status --check, revoke and revoke --forget each do their work", async () => {
    const first = `${BANK}: no consent`;
    for (const [args, line] of [
      [["status"], first],
      [["status", "--check"], first],
      [["revoke", BANK], `${BANK}: nothing is stored`],
      [["revoke", "--forget", BANK], `${BANK}: nothing is stored`],
    ] as const) {
      const ran = await run(await world(), args);
      expect(ran.code).toBe(0);
      expect(ran.err).toEqual([]);
      expect(ran.out[0]).toBe(line);
    }
  });

  it("no file of the module and no form in the tests has such a refusal", () => {
    const files = readdirSync("src/consent-command").filter(
      (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
    );
    expect(files).toContain("index.ts");
    const refusing = files.filter((name) =>
      /not[- _]?built/i.test(readFileSync(join("src/consent-command", name), "utf8")),
    );
    expect(refusing).toEqual([]);
    const refusal = "this command is not built yet";
    expect([...ERR_FORMS, ...OTHER_ERR_RUN_FORMS].some((form) => form.test(refusal))).toBe(false);
  });

  it("give for a bank that has a consent, usable or expired, is not refused", async () => {
    for (const validUntil of ["2026-05-30T10:00:00.000Z", "2020-01-01T00:00:00.000Z"]) {
      const doc = docD();
      doc.current.validUntil = validUntil;
      const w = await world({ doc, sessions: [SESSION_2] });
      const ran = await give(w, [refused]);
      expect(ran.code).toBe(2);
      expect(ran.calls).toEqual(["POST /auth"]);
      expect(ran.doc).toEqual(doc);
    }
  });

  it("a stop signal by step 8 is still a refusal for a bank that has a consent", () =>
    expectRefused((s) => {
      s.doc = docD();
      s.stopped = true;
    }, "stopped by a signal"));

  it("with current null and entries in toEnd and mayBeOpen, give goes on", async () => {
    const until = "2026-04-01T00:00:00.000Z";
    const w = await world({
      doc: { ...KEPT, mayBeOpen: [until] },
      open: { "S-0": until },
      sessions: [SESSION_1],
    });
    const ran = await give(w, [good, "1", "1", "y"]);
    expect(ran.code).toBe(0);
    expect(ran.calls).toEqual(["POST /auth", "POST /sessions", "DELETE S-0", "GET S-1"]);
    expect(ran.doc.current?.sessionId).toBe("S-1");
    expect(ran.doc.toEnd).toEqual([]);
    expect(ran.doc.mayBeOpen).toEqual([until]);
  });
});
