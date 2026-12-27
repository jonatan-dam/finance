// Helpers for the tests of src/check-command (T093; src/check-command/SPEC.md § Check command). Test code only; nothing
// here is the implementation. The setup is one user's machine: temporary directories for the config, the secrets and a
// real store, which is filled through `imports.commit`. Every value is synthetic.
//
// `command` runs one command. Whatever the test is about, it checks after every run: the code is 0, 1 or 2; the store
// file is closed and its rows are unchanged; every line has a form of the SPEC and holds no marker; code 1 means
// nothing on stdout; and code 0 or 2 means nothing on stderr and one line per configured account, in config order, and
// after them the one line of the transfers (T095), with the pairs and groups only when they are asked for. The last line
// is always that of the tax card (T102), also when no account is configured. With `--show-imports`, and only then, there
// is one line for the import of each account, in config order, directly before that of the transfers (T107). The command
// gets a directory `data` with synthetic files (check-tax-card.ts), and changes none of them.
import { existsSync } from "node:fs";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/check-command
import { type CheckCommandIo, runCheckCommand } from "../../src/check-command/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/config
import {
  configPathFromEnv,
  formatConfigIssues,
  type InstanceConfig,
  loadConfig,
} from "../../src/config/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { type IsoDate, ore, parseMoney } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/facts
import { loadData } from "../../src/facts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import { type StoredImportProgress, storedImportProgress } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import {
  type AccountBalanceCheck,
  type BalanceCheckInput,
  checkBalances,
  findTransfers,
  type TransferCheck,
  type TransferRecord,
} from "../../src/reconcile/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/tax
import { type TaxCardGap, taxCardGap, type TaxCardGapUnknown } from "../../src/tax/index.js";
import { dataDirOf, filesIn } from "./check-tax-card.js";
import { bankIn, profileIn, type Setup, setUp, withStore, writeConfig } from "./consent-give.js";
import { openFilesUnder } from "./files.js";
import { dumpStore } from "./import-data.js";
import { clone, type JsonObject } from "./json.js";
import { example, save, type StoredAccount, storedOf, TYPE } from "./reconcile.js";
import { fileSha } from "./scenarios.js";

export const PREFIX = "finance check: ";
export const SHOW = "--show-amounts";
export const SHOW_TRANSFERS = "--show-transfers";
export const SHOW_IMPORTS = "--show-imports";
export const USAGE = "usage: [--show-amounts] [--show-transfers] [--show-imports]";
export const NEEDS_TERMINAL = "--show-amounts needs a terminal as standard output";
export const NO_ACCOUNT = "no account is configured";
export const UNEXPECTED = "unexpected error";
/** The last line of a command when the config has no interest amounts, as in fixtures/config/valid.json. */
export const NO_CARD_INTEREST = "tax card: unknown, no-card-interest";
export const DATA_NOT_LOADED = "tax card: error, data-not-loaded";

// ---- The config ----

/** Changes the config document of the examples. */
export type Edit = (doc: JsonObject) => void;

/** The bank of an account: `bank-a` cannot be checked, `bank-b` can, and the balances of `bank-c` include pending. */
export type AccountPlan = { readonly id: string; readonly bank: "bank-a" | "bank-b" | "bank-c" };

export const DEFAULT_ACCOUNTS: readonly AccountPlan[] = [
  { id: "acc-001", bank: "bank-a" },
  { id: "acc-003", bank: "bank-b" },
  { id: "acc-004", bank: "bank-b" },
];
export const atBankB = (...ids: readonly string[]): AccountPlan[] =>
  ids.map((id) => ({ id, bank: "bank-b" }));

/** Writes the config of § Synthetic examples with these accounts, after `edits`. */
export function configure(
  setup: Setup,
  accounts: readonly AccountPlan[] = DEFAULT_ACCOUNTS,
  ...edits: readonly Edit[]
): void {
  writeConfig(setup, (doc) => {
    const [account] = doc.accounts as JsonObject[];
    if (account === undefined) throw new Error("test helper: the config has no account");
    const nickname = (id: string): string => `NICKMARK ${id}`;
    doc.accounts = accounts.map(({ id, bank }) => ({
      ...account,
      id,
      bank,
      nickname: nickname(id),
    }));
    doc.loans = []; // those of the fixture name acc-001
    const profile = profileIn(doc);
    profile.balance_type = TYPE;
    profile.balance_check = { includes_pending: false, sign: "owed_negative" };
    if (accounts.some(({ bank }) => bank === "bank-c")) {
      (doc.profiles as JsonObject)["profile-pending"] = {
        ...clone(profile),
        balance_check: { includes_pending: true, sign: "owed_negative" },
      };
      const bankC = { ...clone(bankIn(doc)), id: "bank-c", profile: "profile-pending" };
      (doc.banks as JsonObject[]).push(bankC);
    }
    for (const bank of doc.banks as JsonObject[]) bank.institution = "INSTMARK Bank";
    for (const edit of edits) edit(doc);
  });
}

export const toleranceOf =
  (ore: number): Edit =>
  (doc) => {
    (doc.alerts as JsonObject).balance_mismatch_tolerance_ore = ore;
  };

/** The config as src/config loads it. */
export function configOf(setup: Setup): InstanceConfig {
  const loaded = loadConfig(setup.configPath);
  if (!loaded.ok) throw new Error(`test helper: ${formatConfigIssues(loaded.error)}`);
  return loaded.value;
}

// ---- The store ----

/** What to store for each account: an example of src/reconcile such as "B3", an input, or the stored documents. */
export type Data = Readonly<Record<string, string | BalanceCheckInput | StoredAccount>>;

export function storedFor(accountId: string, data: Data[string]): StoredAccount {
  if (typeof data === "string") return storedOf(accountId, example(data).input);
  return "rules" in data ? storedOf(accountId, data) : data;
}

/** Makes the store file and fills it. */
export async function fill(setup: Setup, data: Data): Promise<void> {
  await withStore(setup, async ({ imports }) => {
    for (const [id, value] of Object.entries(data)) await save(imports, id, storedFor(id, value));
  });
}

export type MachineOptions = {
  readonly accounts?: readonly AccountPlan[];
  readonly edits?: readonly Edit[];
  /** Without it, no store file is made. */
  readonly data?: Data;
  /** Marked directory names (`MARK.path` of consent-give.ts). */
  readonly marked?: boolean;
};

/** A machine with the config, the secrets and the stored data. */
export async function machine(o: MachineOptions = {}): Promise<Setup> {
  const setup = setUp(o.marked);
  configure(setup, o.accounts, ...(o.edits ?? []));
  if (o.data !== undefined) await fill(setup, o.data);
  return setup;
}

/** The rows of the store as text, the hash of a file that is not a database, or null without a file. */
export function contents(setup: Setup): readonly string[] | string | null {
  if (!existsSync(setup.storePath)) return null;
  try {
    return dumpStore(setup.storePath);
  } catch {
    return fileSha(setup.storePath);
  }
}

/** What `checkBalances` gives for the stored data and the config. */
export const resultsOf = (setup: Setup): Promise<readonly AccountBalanceCheck[]> =>
  withStore(setup, ({ imports }) => checkBalances(imports, configOf(setup)));

/** What `findTransfers` gives for the stored data and the config. */
export const transfersOf = (setup: Setup): Promise<TransferCheck> =>
  withStore(setup, ({ imports }) => findTransfers(imports, configOf(setup)));

/** The result of `taxCardGap`, or that `data/` could not be loaded (§ Check command, "Internal"). */
export type TaxCardCheck =
  TaxCardGap | { readonly kind: "error"; readonly code: "data-not-loaded" };

/** What `taxCardGap` gives for the files of `dataDir` and the config. */
export function taxCardOf(setup: Setup, dataDir: string = dataDirOf(setup)): TaxCardCheck {
  const data = loadData(dataDir);
  if (!data.ok) return { kind: "error", code: "data-not-loaded" };
  return taxCardGap(data.value, configOf(setup).tax);
}

/** How far the import of one account has come, or why that could not be read (§ Check command, "Internal"). */
export type AccountImportCheck = {
  readonly accountId: string;
  readonly result:
    | StoredImportProgress
    | { readonly kind: "error"; readonly code: "storage" | "stored-invalid" };
};

/** What `storedImportProgress` gives for the stored data, for each configured account in config order. */
export const importsOf = (setup: Setup): Promise<readonly AccountImportCheck[]> =>
  withStore(setup, async ({ imports }) => {
    const checks: AccountImportCheck[] = [];
    for (const { id } of configOf(setup).accounts) {
      const found = await storedImportProgress(imports, id);
      const code =
        !found.ok && found.error.kind === "stored-invalid" ? "stored-invalid" : "storage";
      checks.push({ accountId: id, result: found.ok ? found.value : { kind: "error", code } });
    }
    return checks;
  });

// ---- Reading the lines ----

const DAY = "\\d{4}-\\d{2}-\\d{2}";
const AMOUNT = "-?\\d+\\.\\d{2}";
const COMPARED = new RegExp(
  "^(?<id>[^:]+): (?<kind>equal|mismatch|unconfirmed), compared (?<compared>\\d+), " +
    "newer not compared (?<newer>\\d+), gaps (?<gaps>\\d+)" +
    `(?:, from (?<from>${DAY}) to (?<to>${DAY}), difference (?<difference>${AMOUNT}) kr)?$`,
);
const NOT_COMPARED =
  /^(?<id>[^:]+): (?:unknown, (?<reason>not-configured|balance-includes-pending|too-few-balances)|error, (?<code>storage|stored-invalid|amount-out-of-range))$/;
const GAP = new RegExp(
  `^(?<id>[^:]+): gap from (?<from>${DAY}) to (?<to>${DAY}), ` +
    `difference (?<difference>${AMOUNT}) kr, (?<state>confirmed|not confirmed)$`,
);

/** The line of the transfers, by its kind. */
const TRANSFERS =
  /^transfers: (?:matched, pairs (?<pairs>\d+), ambiguous groups (?<groups>\d+)|not-configured|error, (?<id>[^:,]+), (?<code>storage|stored-invalid))$/;
/** The amount of a pair has no sign; that of a record in a group can have one. */
const PAIR = new RegExp(
  `^transfer from (?<from>[^:,]+) on (?<fromDay>${DAY}) to (?<to>[^:,]+) on (?<toDay>${DAY}), ` +
    "(?<amount>\\d+\\.\\d{2}) kr$",
);
const GROUPED = new RegExp(
  `^ambiguous group (?<group>\\d+): (?<id>[^:,]+) on (?<day>${DAY}), (?<amount>${AMOUNT}) kr$`,
);

/** The line of the tax card, by its kind. Of the amounts only the gap can have a sign. */
const TAX_CARD = new RegExp(
  "^tax card: (?:(?<computed>gap computed)" +
    "(?:, income year (?<year>\\d{4}), interest on the card (?<card>\\d+\\.\\d{2}) kr, " +
    `expected interest (?<expected>\\d+\\.\\d{2}) kr, gap (?<gap>${AMOUNT}) kr in yearly tax` +
    "(?:, too (?<way>much|little) is withheld)?)?" +
    "|unknown, (?<reason>no-card-interest|no-expected-interest|missing-year|proposal-year)" +
    "|unknown, (?<unknownValue>unknown-value)(?:, (?<source>" +
    "data/tax/\\d{4}\\.json#ordinary_income\\.(?:rate|rate_finnmark_nord_troms)|" +
    "tax\\.interest_deduction\\.scope))?" +
    "|error, (?<code>data-not-loaded))$",
);

/** The line of the import of an account, by its kind (T107). */
const IMPORT_START = "import of ";
const IMPORT = new RegExp(
  `^${IMPORT_START}(?<id>[^: ]+): (?:transactions up to (?<to>${DAY})|` +
    `never imported, last tried on (?<tried>${DAY})|never tried|` +
    "error, (?<code>storage|stored-invalid))$",
);

export const isGapLine = (line: string): boolean => GAP.test(line);

/** The lines of the accounts with their gaps, of the imports, of the transfers, of the pairs and groups, and of the tax card. */
export function partsOf(out: readonly string[]): {
  readonly accounts: readonly string[];
  /** Directly before the line of the transfers; the line of an import in another place stays where it is. */
  readonly imports: readonly string[];
  /** Undefined when there is none, as with no account in the config. */
  readonly transfers: string | undefined;
  readonly shown: readonly string[];
  /** The last line; undefined when that is not the line of the tax card. */
  readonly taxCard: string | undefined;
} {
  const last = out.at(-1);
  const taxCard = last?.startsWith("tax card: ") === true ? last : undefined;
  const others = taxCard === undefined ? out : out.slice(0, -1);
  const at = others.findIndex((line) => line.startsWith("transfers: "));
  if (at === -1) return { accounts: others, imports: [], transfers: undefined, shown: [], taxCard };
  const [before, shown] = [others.slice(0, at), others.slice(at + 1)];
  const end = before.findLastIndex((line) => !line.startsWith(IMPORT_START)) + 1;
  const [accounts, imports] = [before.slice(0, end), before.slice(end)];
  return { accounts, imports, transfers: others[at], shown, taxCard };
}

/** Of the lines before those of the imports and the transfers, those that are not the line of a gap: one per account. */
export const accountLinesOf = (out: readonly string[]): string[] =>
  partsOf(out).accounts.filter((line) => !isGapLine(line));

export function moneyOf(text: string | undefined): number {
  const parsed = parseMoney(text ?? "");
  if (!parsed.ok) throw new Error(`not an amount: ${text ?? "nothing"}`);
  return parsed.value;
}

/** What the lines of one account say, in the form of the results of `checkBalances`. */
export type Shown = {
  readonly accountId: string;
  /** The number of gaps that the line of the account names; 0 when nothing was compared. */
  readonly gapCount: number;
  readonly result: Readonly<Record<string, unknown>>;
};
/** `checks` in the form that `readBack` gives. */
export const shownOf = (checks: readonly AccountBalanceCheck[]): Shown[] =>
  checks.map(({ accountId, result }) => ({
    accountId,
    gapCount: "gaps" in result ? result.gaps.length : 0,
    result,
  }));
type ShownGap = {
  readonly from: string | undefined;
  readonly to: string | undefined;
  readonly difference: number;
  readonly confirmed: boolean;
};

/**
 * Reads the lines of the accounts of a command with `--show-amounts` back; throws at a line that has no form of the
 * SPEC. Those of the transfers are read by `readTransfers`.
 */
export function readBack(out: readonly string[]): Shown[] {
  const shown: Shown[] = [];
  let last: { readonly id: string; readonly gaps: ShownGap[] } | undefined;
  for (const line of partsOf(out).accounts) {
    const gap = GAP.exec(line)?.groups;
    if (gap !== undefined) {
      if (last === undefined || last.id !== gap.id)
        throw new Error(`a gap away from its account: ${line}`);
      last.gaps.push({
        from: gap.from,
        to: gap.to,
        difference: moneyOf(gap.difference),
        confirmed: gap.state === "confirmed",
      });
      continue;
    }
    const compared = COMPARED.exec(line)?.groups;
    const other = NOT_COMPARED.exec(line)?.groups;
    const accountId = compared?.id ?? other?.id;
    if (accountId === undefined) throw new Error(`not a line of the SPEC: ${line}`);
    if (compared === undefined) {
      last = undefined;
      const result =
        other?.reason === undefined
          ? { kind: "error", code: other?.code }
          : { kind: "unknown", reason: other.reason };
      shown.push({ accountId, gapCount: 0, result });
      continue;
    }
    const gaps: ShownGap[] = [];
    last = { id: accountId, gaps };
    shown.push({
      accountId,
      gapCount: Number(compared.gaps),
      result: {
        kind: compared.kind,
        from: compared.from,
        to: compared.to,
        compared: Number(compared.compared),
        newerNotCompared: Number(compared.newer),
        difference: moneyOf(compared.difference),
        gaps,
      },
    });
  }
  return shown;
}

/**
 * The lines without what `--show-amounts` adds to those of the accounts and to that of the tax card; those of the
 * imports and the transfers stay as they are.
 */
export function withoutAmounts(out: readonly string[]): string[] {
  const { accounts } = partsOf(out);
  return [
    ...accountLinesOf(out).map((line) => line.replace(/, from .*$/, "")),
    ...out
      .slice(accounts.length)
      .map((line) => line.replace(/^(tax card: .*(?:gap computed|unknown-value)), .*$/, "$1")),
  ];
}

/** The lines without what `--show-transfers` adds: those between that of the transfers and that of the tax card. */
export function withoutTransfers(out: readonly string[]): string[] {
  const { accounts, imports, transfers, taxCard } = partsOf(out);
  return [...accounts, ...imports, transfers, taxCard].filter((line) => line !== undefined);
}

/** The lines without what `--show-imports` adds. */
export const withoutImports = (out: readonly string[]): string[] =>
  out.filter((line) => !line.startsWith(IMPORT_START));

// ---- Reading the lines of the imports (T107) ----

/** What the line of an import says: the result without `triedOnOtherDay`. */
export type ShownImport = {
  readonly accountId: string;
  readonly result:
    | Exclude<AccountImportCheck["result"], { readonly kind: "never-imported" }>
    | { readonly kind: "never-imported"; readonly lastTried: IsoDate };
};

/** `checks` in the form that `readImports` gives. */
export const shownImportsOf = (checks: readonly AccountImportCheck[]): ShownImport[] =>
  checks.map(({ accountId, result }) => ({
    accountId,
    result:
      result.kind === "never-imported"
        ? { kind: "never-imported", lastTried: result.lastTried }
        : result,
  }));

/** Reads the lines of the imports of a command back; throws at a line that has no form of the SPEC. */
export const readImports = (out: readonly string[]): ShownImport[] =>
  partsOf(out).imports.map((line) => {
    const found = IMPORT.exec(line)?.groups;
    if (found?.id === undefined) throw new Error(`not a line of an import: ${line}`);
    const { id: accountId, to, tried, code } = found;
    if (to !== undefined) return { accountId, result: { kind: "imported", to } };
    if (tried !== undefined)
      return { accountId, result: { kind: "never-imported", lastTried: tried } };
    if (code === undefined) return { accountId, result: { kind: "never-tried" } };
    return {
      accountId,
      result: { kind: "error", code: code === "storage" ? "storage" : "stored-invalid" },
    };
  });

// ---- Reading the line of the tax card (T102) ----

/** What the line of the tax card says with `--show-amounts`: a gap without its sources, a reason without the year. */
export type ShownTaxCard =
  | Omit<Extract<TaxCardGap, { readonly kind: "gap" }>, "sources">
  | { readonly kind: "unknown"; readonly reason: TaxCardGapUnknown }
  | Extract<TaxCardCheck, { readonly kind: "error" }>;

/** `check` in the form that `readTaxCard` gives. */
export function shownTaxCardOf(check: TaxCardCheck): ShownTaxCard {
  if (check.kind === "error") return check;
  if (check.kind === "unknown") return { kind: "unknown", reason: check.reason };
  const { kind, year, cardInterest, expectedInterest, gap } = check;
  return { kind, year, cardInterest, expectedInterest, gap };
}

/**
 * Reads the line of the tax card of a command with `--show-amounts` back. Throws at a line without a form of the SPEC,
 * and at one whose last words do not fit the sign of the gap.
 */
export function readTaxCard(line = "none"): ShownTaxCard {
  const found = TAX_CARD.exec(line)?.groups;
  if (found === undefined) throw new Error(`not a line of the tax card: ${line}`);
  if (found.code !== undefined) return { kind: "error", code: "data-not-loaded" };
  if (found.reason !== undefined) {
    const kind = found.reason as Exclude<TaxCardGapUnknown["kind"], "unknown-value">;
    return { kind: "unknown", reason: { kind } };
  }
  if (found.unknownValue !== undefined) {
    if (found.source === undefined) throw new Error(`a line without the source: ${line}`);
    return { kind: "unknown", reason: { kind: "unknown-value", source: found.source } };
  }
  if (found.year === undefined) throw new Error(`a line without the amounts: ${line}`);
  const gap = moneyOf(found.gap);
  expect(found.way, line).toBe(gap === 0 ? undefined : gap > 0 ? "much" : "little");
  return {
    kind: "gap",
    year: Number(found.year),
    cardInterest: ore(moneyOf(found.card)),
    expectedInterest: ore(moneyOf(found.expected)),
    gap: ore(gap),
  };
}

// ---- Reading the lines of the transfers (T095) ----

/** A record as a line shows it: without its id. */
export type ShownRecord = Omit<TransferRecord, "id">;
/** What the lines of the transfers say, in the form of the result of `findTransfers`. */
export type ShownTransfers =
  | {
      readonly kind: "matched";
      readonly pairs: readonly { readonly from: ShownRecord; readonly to: ShownRecord }[];
      readonly ambiguous: readonly (readonly ShownRecord[])[];
    }
  | Exclude<TransferCheck, { readonly kind: "matched" }>;

const withoutId = ({ accountId, bookingDate, amount }: TransferRecord): ShownRecord => ({
  accountId,
  bookingDate,
  amount,
});
/** `check` in the form that `readTransfers` gives. */
export const shownTransfersOf = (check: TransferCheck): ShownTransfers =>
  check.kind === "matched"
    ? {
        kind: "matched",
        pairs: check.matches.pairs.map(({ from, to }) => ({
          from: withoutId(from),
          to: withoutId(to),
        })),
        ambiguous: check.matches.ambiguous.map((group) => group.map(withoutId)),
      }
    : check;

/**
 * Reads the lines from that of the transfers to that of the tax card back, for a command with `--show-transfers`. Throws
 * at a line without a form of the SPEC, a pair after a group, a group out of its turn, and other numbers than the line says.
 */
export function readTransfers(out: readonly string[]): ShownTransfers {
  const { transfers, shown } = partsOf(out);
  const line = TRANSFERS.exec(transfers ?? "")?.groups;
  if (line === undefined) throw new Error(`not a line of the transfers: ${transfers ?? "none"}`);
  if (line.pairs === undefined) {
    if (shown.length > 0) throw new Error(`a line after the end: ${String(shown[0])}`);
    if (line.id === undefined) return { kind: "not-configured" };
    const code = line.code === "storage" ? "storage" : "stored-invalid";
    return { kind: "error", accountId: line.id, code };
  }
  const record = (accountId = "", bookingDate = "", amount = 0): ShownRecord => ({
    accountId,
    bookingDate,
    amount: ore(amount),
  });
  const pairs: { readonly from: ShownRecord; readonly to: ShownRecord }[] = [];
  const ambiguous: ShownRecord[][] = [];
  for (const text of shown) {
    const pair = PAIR.exec(text)?.groups;
    const grouped = GROUPED.exec(text)?.groups;
    if (pair !== undefined && ambiguous.length === 0) {
      const amount = moneyOf(pair.amount);
      pairs.push({
        from: record(pair.from, pair.fromDay, -amount),
        to: record(pair.to, pair.toDay, amount),
      });
    } else if (grouped !== undefined) {
      const number = Number(grouped.group);
      if (number === ambiguous.length + 1) ambiguous.push([]);
      if (number !== ambiguous.length || number === 0)
        throw new Error(`a group out of its turn: ${text}`);
      ambiguous[number - 1]?.push(record(grouped.id, grouped.day, moneyOf(grouped.amount)));
    } else throw new Error(`not a line of the SPEC in this place: ${text}`);
  }
  expect([pairs.length, ambiguous.length], "the numbers in the line of the transfers").toEqual([
    Number(line.pairs),
    Number(line.groups),
  ]);
  return { kind: "matched", pairs, ambiguous };
}

// ---- One command ----

export type Ran = {
  readonly code: 0 | 1 | 2;
  readonly out: readonly string[];
  /** Without the prefix. */
  readonly err: readonly string[];
};

export type Over = Partial<
  Pick<CheckCommandIo, "args" | "env" | "repoDir" | "dataDir" | "stdoutIsTerminal">
> & {
  /** `out` and `err` throw on every line, after the test has noted it. */
  readonly deaf?: boolean;
  /** No line may hold one of these; the lines about the config may name its file. */
  readonly markers?: readonly string[];
  /** The test itself has the store open. SQLite then keeps files open until that connection has ended. */
  readonly storeOpenInTest?: boolean;
};

/** Besides the lines of `formatConfigIssues`, which `command` works out itself. */
const ERR_FORMS: readonly RegExp[] = [
  /^usage: \[--show-amounts\] \[--show-transfers\] \[--show-imports\]$/,
  /^--show-(?:amounts|transfers|imports) needs a terminal as standard output$/,
  /^secrets directory: [A-Za-z_. ]+$/,
  /^secret "store-(?:path|key)": [A-Za-z0-9_.\- ]+$/,
  /^store: (?:open-failed|schema-too-new|wrong-key|corrupt)$/,
  /^unexpected error$/,
];

/** Texts of every setup that no line may hold: nicknames, institutions and what the records and balances carry. */
const ALWAYS_HIDDEN = [
  ...["NICKMARK", "INSTMARK", "SYNTHETIC", "synthetic-ref", "raw:", TYPE],
  // A part of the store key.
  "7".repeat(16),
];

/** The `io` of a command on a terminal, with the lines it writes. */
export function ioOf(setup: Setup, o: Over = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const note = (lines: string[]) => (line: string) => {
    lines.push(line);
    if (o.deaf === true) throw new Error("synthetic failure of a closed output");
  };
  const dataDir = o.dataDir ?? dataDirOf(setup);
  const io: CheckCommandIo = {
    args: o.args ?? [],
    env: o.env ?? setup.env,
    repoDir: o.repoDir ?? setup.repoDir,
    dataDir,
    stdoutIsTerminal: o.stdoutIsTerminal ?? true,
    out: note(out),
    err: note(err),
  };
  return { io, dataDir, out, err };
}

export async function command(setup: Setup, o: Over = {}): Promise<Ran> {
  const { io, dataDir, out, err } = ioOf(setup, o);
  const before = contents(setup);
  const files = filesIn(dataDir);
  const code = await runCheckCommand(io);
  // Read at once: a store that is closed later than the command resolves is a fault.
  const open = openFilesUnder(setup.dataDir);
  expect([0, 1, 2]).toContain(code);
  if (o.storeOpenInTest !== true) expect(open, "open files of the store").toEqual([]);
  if (before !== null || code === 1)
    expect(contents(setup), "the rows of the store").toEqual(before);
  expect(filesIn(dataDir), "the files of the directory data").toEqual(files);
  expect(
    err.filter((line) => !line.startsWith(PREFIX)),
    "lines on stderr without the prefix",
  ).toEqual([]);
  const ran: Ran = { code, out, err: err.map((line) => line.slice(PREFIX.length)) };
  checkLines(io, ran, [...ALWAYS_HIDDEN, ...(o.markers ?? [])]);
  return ran;
}

function checkLines(io: CheckCommandIo, ran: Ran, markers: readonly string[]): void {
  const path = configPathFromEnv(io.env);
  const loaded = path.ok ? loadConfig(path.value) : path;
  const configLines = loaded.ok ? [] : formatConfigIssues(loaded.error).split("\n");
  const others = ran.err.filter((line) => !configLines.includes(line));
  expect(
    others.filter((line) => !ERR_FORMS.some((form) => form.test(line))),
    "lines on stderr without a form of § Messages",
  ).toEqual([]);
  for (const line of [...ran.out, ...others])
    for (const marker of markers) expect(line).not.toContain(marker);

  if (ran.code === 1) {
    expect(ran.out, "code 1 writes nothing on stdout").toEqual([]);
    expect(ran.err, "code 1 has a message").not.toEqual([]);
    return;
  }
  expect(ran.err, "code 0 or 2 writes nothing on stderr").toEqual([]);
  if (!loaded.ok) throw new Error("a config that is not valid must give exit code 1");
  const show = io.args.includes(SHOW);
  const { accounts, transfers, shown, taxCard } = partsOf(ran.out);
  // The line of the tax card: the last one, and with the amounts or the source only with the option for them.
  const card = TAX_CARD.exec(taxCard ?? "")?.groups;
  if (card === undefined)
    throw new Error(`the last line is not one of the tax card: ${ran.out.at(-1) ?? "none"}`);
  if (card.computed !== undefined) expect(card.year !== undefined, taxCard).toBe(show);
  if (card.unknownValue !== undefined) expect(card.source !== undefined, taxCard).toBe(show);
  if (show) readTaxCard(taxCard);

  const ids = loaded.value.accounts.map(({ id }) => id);
  if (ids.length === 0) {
    expect(ran.out).toEqual([NO_ACCOUNT, taxCard]);
    expect(ran.code, "2 exactly when the tax card is error").toBe(card.code === undefined ? 0 : 2);
    return;
  }
  for (const line of accounts) {
    const compared = COMPARED.exec(line)?.groups;
    const known = compared !== undefined || NOT_COMPARED.test(line) || (show && isGapLine(line));
    expect(known, `a form of § Output: ${line}`).toBe(true);
    if (compared !== undefined) expect(compared.from !== undefined, line).toBe(show);
  }
  expect(accountLinesOf(ran.out).map((line) => line.slice(0, line.indexOf(":")))).toEqual(ids);
  // The lines of the imports: one per account in config order, only with the option for them.
  const imports = readImports(ran.out);
  expect(
    imports.map(({ accountId }) => accountId),
    "the accounts in the lines of the imports",
  ).toEqual(io.args.includes(SHOW_IMPORTS) ? ids : []);
  // The lines of the transfers: one, and those of the pairs and groups only with the option for them.
  const line = TRANSFERS.exec(transfers ?? "")?.groups;
  if (line === undefined) throw new Error(`not a line of the transfers: ${transfers ?? "none"}`);
  expect(transfers === "transfers: not-configured", "not-configured without the section").toBe(
    loaded.value.reconcile === undefined,
  );
  if (line.id !== undefined) expect(ids).toContain(line.id);
  if (io.args.includes(SHOW_TRANSFERS)) readTransfers(ran.out);
  else expect(shown, "nothing between the transfers and the tax card").toEqual([]);

  const attention =
    line.code !== undefined ||
    card.code !== undefined ||
    imports.some(({ result }) => result.kind === "error") ||
    accountLinesOf(ran.out).some((text) => /: (?:mismatch|error),/.test(text));
  expect(ran.code, "2 exactly when a line says mismatch or error").toBe(attention ? 2 : 0);
}

/** The amounts and days in results, as they must not be shown without the option. */
export function hiddenTexts(checks: readonly AccountBalanceCheck[]): string[] {
  const days: IsoDate[] = [];
  const amounts: number[] = [];
  for (const { result } of checks) {
    if (result.kind === "unknown" || result.kind === "error") continue;
    for (const { from, to, difference } of [result, ...result.gaps]) {
      days.push(from, to);
      if (Math.abs(difference) >= 10_000) amounts.push(Math.abs(difference));
    }
  }
  return [
    ...days,
    ...amounts.map(String),
    ...amounts.map((ore) => `${String(ore).slice(0, -2)}.${String(ore).slice(-2)}`),
  ];
}
