// Helpers for the tests of src/loan-command (T146; src/loan-command/SPEC.md § Loan command). Test code only; nothing here
// is the implementation. A machine is one user's: temporary directories for the config, the secrets, the facts and a real
// store. Every value is synthetic.
//
// `run` runs one command with prepared answers. Whatever the test is about, it checks after every run what holds for all of
// them (§ Invariants): the code is 0, 1 or 2; the store file is closed; every entry that was stored is still there,
// unchanged; one entry is added with code 0 of `enter` and `withdraw`, after a `yes` that came after the summary, and none
// otherwise; code 1 means one or more lines on stderr; `show` and `payments` ask nothing and do not use the clock or the stop
// signal; `year-end` may ask and read the stop signal, reads the clock at most once and adds nothing (T167);
// and no line holds a marker, nor a line on stderr a digit but those of a loan id and of the fixed example.
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/loan-command
import { type LoanCommandIo, runLoanCommand } from "../../src/loan-command/index.js";
import { MARK, type Setup, setUp, withStore, writeConfig } from "./consent-give.js";
import { docOf, fact, unknownFact } from "./facts.js";
import { openFilesUnder, writeWithMode } from "./files.js";
import { clone, type Json, type JsonObject, repoPath } from "./json.js";
import { loanRow, loanRows, openEntry, putLoanRow } from "./loan-balances.js";

export type { Setup } from "./consent-give.js";

export const PREFIX = "finance loans: ";
export const AMOUNTS = "--show-amounts";
export const USAGE =
  "usage: show [--show-amounts] | payments [--show-amounts] | enter <loan> | withdraw <loan> | year-end <year> <loan> ...";
export const UNEXPECTED = "unexpected error";
export const NOW = "2030-04-05T12:00:00Z";

export const ENTER_DAY = "day of the balance, YYYY-MM-DD, or Enter for today: ";
export const WITHDRAW_DAY = "day to withdraw, YYYY-MM-DD: ";
export const AMOUNT = "debt in kroner, for example 1234567,89: ";
export const CONFIRM = "type yes to store this: ";

/** The only amounts that a line on stderr may hold. */
const EXAMPLE = "1234567,89 or 1 234 567,89";
export const badForm = (id: string): string =>
  `${id}: the day is not usable: write it as YYYY-MM-DD`;
export const afterToday = (id: string): string => `${id}: the day is not usable: it is after today`;
export const noneForDay = (id: string): string =>
  `${id}: the day is not usable: no balance counts for it`;
export const badAmount = (id: string): string =>
  `${id}: the amount is not usable: write kroner without a sign, for example ${EXAMPLE}`;
export const nothingStored = (id: string): string => `${id}: nothing was stored`;

/** Texts of the config that no line may hold, besides the paths of the machine. */
const NICKNAME = "NICKMARK";
const LENDER = "LENDERMARK";
/** The key of the store (`setUp`): 32 bytes 0x77. */
const KEY = new Uint8Array(32).fill(0x77);
const KEY_HEX = "7".repeat(64);

// ---- The config and the facts (§ Synthetic examples) ----

/** A loan of the examples: serial, 12 months from 2030-01-01, payment day 20. `over` replaces fields. */
export const loan = (id: string, over: JsonObject = {}): JsonObject => ({
  id,
  nickname: `${NICKNAME} ${id}`,
  kind: "other",
  amortisation: "serial",
  rate: { source: "config", value: "12" },
  principal_ore: 1_200_000,
  term_months: 12,
  start_date: "2030-01-01",
  payment_day: 20,
  detection: { from_account: "acc-001", payee_name_contains: LENDER },
  balance_entry: "monthly_manual",
  ...over,
});

export const PREFIX_OF_Q = "example.loan_rate";
export const factRate = (prefix: string): JsonObject => ({
  rate: { source: "fact", fact_prefix: prefix },
});
/** `loan-c`: the config rate 12 % and the tolerance 5 000. `loan-q`: the fact series and the tolerance 0. */
export const loanC = (over: JsonObject = {}): JsonObject =>
  loan("loan-c", { balance_tolerance_ore: 5_000, ...over });
export const loanQ = (over: JsonObject = {}): JsonObject =>
  loan("loan-q", { ...factRate(PREFIX_OF_Q), ...over });

export const rateFact = (id: string, from: string, to: string, over: JsonObject = {}): JsonObject =>
  fact(id, { value: "6", unit: "percent_per_year", applies_from: from, applies_to: to, ...over });

/** The facts of the examples: known in January with label L, unknown in February and March. */
export const FACTS: readonly JsonObject[] = [
  rateFact(`${PREFIX_OF_Q}.p1`, "2030-01-01", "2030-01-31", { label: "L" }),
  {
    ...unknownFact(`${PREFIX_OF_Q}.p2`, "percent_per_year"),
    applies_from: "2030-02-01",
    applies_to: "2030-03-31",
  },
];

// ---- The machine ----

/** What is stored for each loan, in the order in which it was added: a day and the øre, or null for a withdrawal. */
export type Entries = Readonly<Record<string, readonly (readonly [string, number | null])[]>>;

export const documentOf = (loanId: string, day: string, balance: number | null): JsonObject => ({
  version: 1,
  loanId,
  day,
  balance,
});

/** "Stored S" of the examples. */
export const S: Entries = {
  "loan-c": [
    ["2030-01-31", 1_100_000],
    ["2030-02-28", 1_015_000],
  ],
  "loan-q": [
    ["2030-02-10", 1_100_000],
    ["2030-02-28", 1_000_000],
  ],
};
export const JANUARY: Entries = { "loan-c": [["2030-01-31", 1_100_000]] };

export type MachineOptions = {
  /** Default: `loan-c` and `loan-q`. */
  readonly loans?: readonly JsonObject[];
  readonly facts?: readonly JsonObject[];
  readonly timezone?: string;
  /** Without it, no store file is made. */
  readonly stored?: Entries;
};

export async function machine(o: MachineOptions = {}): Promise<Setup> {
  const setup = setUp(true);
  writeConfig(setup, (doc) => {
    doc.loans = clone([...(o.loans ?? [loanC(), loanQ()])]);
    if (o.timezone !== undefined) (doc.sync as JsonObject).timezone = o.timezone;
  });
  writeWithMode(setup.factsPath, JSON.stringify(docOf(clone([...(o.facts ?? FACTS)]))));
  if (o.stored !== undefined) await store(setup, o.stored);
  return setup;
}

/** Adds documents of any form for one loan, as another program would. */
export async function storeRaw(
  setup: Setup,
  loanId: string,
  ...documents: readonly Json[]
): Promise<void> {
  await withStore(setup, async ({ loanBalances }) => {
    for (const document of documents) {
      const added = await loanBalances.add(loanId, document);
      if (!added.ok) throw new Error("test helper: the entry was not stored");
    }
  });
}

export async function store(setup: Setup, entries: Entries): Promise<void> {
  await withStore(setup, () => Promise.resolve());
  for (const [id, list] of Object.entries(entries))
    await storeRaw(setup, id, ...list.map(([day, balance]) => documentOf(id, day, balance)));
}

/** Puts another blob in place of the newest entry of the loan, so that `list` gives `storage`. */
export function damage(setup: Setup, loanId: string): void {
  const newest = loanRows(setup.storePath, loanId).length;
  const row = loanRow(setup.storePath, loanId, newest);
  putLoanRow(setup.storePath, { ...row, blob: Buffer.from(row.blob).reverse() });
}

/** Every stored entry as text, by loan and number: the bytes when a blob does not open. */
export function storedEntries(setup: Setup): string[] {
  if (!existsSync(setup.storePath)) return [];
  return loanRows(setup.storePath).map(({ loanId, number, blob }) => {
    const text = openEntry(KEY, loanId, number, blob);
    return `${loanId} ${String(number)} ${text ?? blob.toString("hex")}`;
  });
}

/** The document of one of the entries that `storedEntries` gives. */
export const entryDocument = (entry: string): Json =>
  JSON.parse(entry.split(" ").slice(2).join(" ")) as Json;

// ---- One command ----

/** What had been written and stored when a question was asked. */
export type Moment = {
  readonly prompt: string;
  readonly out: readonly string[];
  readonly err: readonly string[];
  readonly entries: readonly string[];
};
/** An answer, or what to do when the question is asked. */
export type Answer = string | null | ((at: Moment) => string | null | Promise<string | null>);

export type RunOptions = Partial<Omit<LoanCommandIo, "args" | "now">> & {
  readonly answers?: readonly Answer[];
  readonly now?: string | (() => Date);
  /** Texts that no line may hold, besides the markers of every machine. */
  readonly secret?: readonly string[];
};

export type Ran = {
  readonly code: number;
  /** The lines on stdout. */
  readonly out: readonly string[];
  /** The lines on stderr, without `finance loans: `. */
  readonly err: readonly string[];
  readonly prompts: readonly string[];
  readonly moments: readonly Moment[];
  /** The documents that the command added. */
  readonly added: readonly Json[];
};

export async function run(setup: Setup, args: readonly string[], o: RunOptions = {}): Promise<Ran> {
  const { answers = [], now = NOW, secret = [], ...io } = o;
  const before = storedEntries(setup);
  const [out, err]: [string[], string[]] = [[], []];
  const moments: Moment[] = [];
  const given: (string | null)[] = [];
  const used = { now: 0, stopped: 0 };
  const code = await runLoanCommand({
    env: setup.env,
    repoDir: setup.repoDir,
    factsPath: setup.factsPath,
    stdoutIsTerminal: true,
    interactive: true,
    ...io,
    args,
    out: (line) => {
      out.push(line);
      io.out?.(line);
    },
    err: (line) => {
      err.push(line);
      io.err?.(line);
    },
    ask: async (prompt) => {
      const at = { prompt, out: [...out], err: [...err], entries: storedEntries(setup) };
      moments.push(at);
      if (io.ask !== undefined) return io.ask(prompt);
      const answer = answers[moments.length - 1];
      if (answer === undefined) throw new Error(`test: no answer was prepared for "${prompt}"`);
      const text = typeof answer === "function" ? await answer(at) : answer;
      given.push(text);
      return text;
    },
    stopped: () => {
      used.stopped += 1;
      return io.stopped?.() ?? false;
    },
    now: () => {
      used.now += 1;
      return typeof now === "string" ? new Date(now) : now();
    },
  });

  // After every run (§ Invariants).
  expect([0, 1, 2]).toContain(code);
  expect(openFilesUnder(setup.dataDir), "the store file is closed").toEqual([]);
  const after = storedEntries(setup);
  expect(after, "the stored entries are unchanged").toEqual(expect.arrayContaining(before));
  const added = after.filter((entry) => !before.includes(entry));
  expect(after).toHaveLength(before.length + added.length);
  const changes = args[0] === "enter" || args[0] === "withdraw";
  expect(added, "how many entries were added").toHaveLength(changes && code === 0 ? 1 : 0);
  if (added.length === 1) {
    const last = moments.at(-1);
    expect(last?.prompt).toBe(CONFIRM);
    expect(given.at(-1)?.trim()).toBe("yes");
    expect(last?.out.length, "lines of the summary").toBeGreaterThan(0);
  }
  for (const at of moments) expect(at.entries, "stored before the answer").toEqual(before);
  if (changes || args[0] === "year-end")
    expect(used.now, "how often the clock was read").toBeLessThanOrEqual(1);
  else expect([moments.length, used.now, used.stopped]).toEqual([0, 0, 0]);
  if (code === 1) expect(err.length).toBeGreaterThan(0);

  const ids = [
    ...new Set([...before, ...after].map((entry) => entry.split(" ")[0] ?? "")),
    ...args,
  ];
  const markers = [MARK.path, NICKNAME, LENDER, KEY_HEX, ...secret];
  // Only the lines of `formatConfigIssues` name the config file, and hold what it says about the config.
  const ofConfig = `${PREFIX}${setup.configPath}: `;
  for (const line of [...out, ...err].filter((text) => !text.startsWith(ofConfig))) {
    expect(line).not.toMatch(/[\r\n]/);
    for (const marker of markers) expect(line).not.toContain(marker);
  }
  for (const line of err) {
    expect(line.startsWith(PREFIX), line).toBe(true);
    if (line.startsWith(ofConfig)) continue;
    const rest = line.slice(PREFIX.length).replace(EXAMPLE, "");
    const id = ids.find((name) => rest.startsWith(`${name}: `)) ?? "";
    expect(rest.slice(id.length), "an amount or a day on stderr").not.toMatch(/\d/);
  }
  return {
    code,
    out,
    err: err.map((line) => line.slice(PREFIX.length)),
    prompts: moments.map(({ prompt }) => prompt),
    moments,
    added: added.map(entryDocument),
  };
}

/** What a refusal at the start gives: code 1, its lines, and nothing on stdout or asked. */
export function expectRefused(ran: Ran, ...lines: readonly string[]): void {
  expect(ran).toMatchObject({ code: 1, out: [], err: lines, prompts: [] });
}

// ---- The internal functions ----

/** Loads an internal file of the module. There is no stub of it, so it is found when the tests run. */
export async function internal<T>(name: "amount" | "day"): Promise<T> {
  const path = repoPath(`src/loan-command/${name}.ts`);
  if (!existsSync(path)) throw new Error(`not implemented: src/loan-command/${name}.ts`);
  return (await import(/* @vite-ignore */ pathToFileURL(path).href)) as T;
}
