// Helpers for the tests of the alert for an import that fails or stops (T108; src/alerts/SPEC.md § Import that fails or
// stops). Test code only; nothing here is the implementation. The text and the form of the key as the SPEC states them,
// builders for accounts, days counted without `Date.UTC` (which reads the years 0 to 99 as 1900 to 1999), and the
// examples I1 to I24 and Q1 to Q6. All data is synthetic.
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import type { AccountImport, AlertConditions, ImportProgress } from "../../src/alerts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
import { at, messageOf } from "./alerts.js";
import { readJson } from "./json.js";

// ---- Text and key (SPEC § Import that fails or stops, Text and Key) ----

export const STOPPED_TEXT =
  "The import of at least one account fails or has stopped, so new transactions are missing. To see which: pnpm finance:check --show-imports";

export const stoppedKey = (accountId: string): string => `import-stopped:${accountId}`;

/** Where the key of one account is in the result. */
export type Outcome = "due" | "over" | "none";

/** The whole result of `importAlerts` for these accounts, in this order. */
export const resultOf = (
  ...accounts: readonly (readonly [accountId: string, outcome: Outcome])[]
): AlertConditions => ({
  due: accounts
    .filter(([, outcome]) => outcome === "due")
    .map(([id]) => ({ key: stoppedKey(id), text: STOPPED_TEXT })),
  over: accounts.filter(([, outcome]) => outcome === "over").map(([id]) => stoppedKey(id)),
});

// ---- Days ----

const DAY_MS = 86_400_000;

/** The first and the last day that a stored day can be. */
export const FIRST_DAY: IsoDate = "0000-01-01";
export const LAST_DAY: IsoDate = "9999-12-31";

/** A number that goes up by one per calendar day; 1970-01-01 is 0. */
export function numberOfDay(day: IsoDate): number {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(ms)) throw new Error(`test helper: no valid day ${day}`);
  return ms / DAY_MS;
}

/** The day with this number, which must be in the years 0000 to 9999. */
export function dayOfNumber(n: number): IsoDate {
  if (n < numberOfDay(FIRST_DAY) || n > numberOfDay(LAST_DAY))
    throw new Error(`test helper: day number ${String(n)} is outside the years 0000 to 9999`);
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** The day `n` calendar days after `day` (negative n: before). */
export const shift = (day: IsoDate, n: number): IsoDate => dayOfNumber(numberOfDay(day) + n);

// ---- The file with the examples ----

type RawExample = {
  readonly name: string;
  readonly progress: ImportProgress;
  readonly max_age_days?: number;
  readonly timezone?: string;
  readonly consent_end?: string | null;
  readonly now?: string;
  readonly result: Outcome;
};

type RawRun = {
  readonly name: string;
  readonly accounts: readonly {
    readonly id: string;
    readonly as: string;
    readonly consent_end?: string;
  }[];
  readonly sentKeys: readonly string[];
  readonly lines: readonly string[] | null;
  readonly keysIfSent: readonly string[];
  readonly keysIfNotSent: readonly string[];
};

const FILE = readJson("fixtures/alerts/import-alert-examples.json") as unknown as {
  readonly account: string;
  readonly max_age_days: number;
  readonly timezone: string;
  readonly consent_end: string;
  readonly now: string;
  readonly examples: readonly RawExample[];
  readonly runs: readonly RawRun[];
};

export type ImportRules = { readonly maxAgeDays: number; readonly timezone: string };

/** The rules, the time, the day of that time and the end of the consent in the examples. */
export const IMPORT_RULES: ImportRules = { maxAgeDays: FILE.max_age_days, timezone: FILE.timezone };
export const NOW = at(FILE.now);
export const TODAY: IsoDate = FILE.now.slice(0, 10);
export const CONSENT_END = at(FILE.consent_end);

// ---- Accounts ----

export const imported = (to: IsoDate): ImportProgress => ({ kind: "imported", to });
export const neverImported = (lastTried: IsoDate, triedOnOtherDay: boolean): ImportProgress => ({
  kind: "never-imported",
  lastTried,
  triedOnOtherDay,
});
export const NEVER_TRIED: ImportProgress = { kind: "never-tried" };
export const STORED_INVALID: ImportProgress = { kind: "stored-invalid" };

/** An account; its consent has not ended at `NOW` unless another end is given. */
export const account = (
  accountId: string,
  progress: ImportProgress,
  consentEnd: AccountImport["consentEnd"] = CONSENT_END,
): AccountImport => ({ accountId, consentEnd, progress });

// ---- Examples ----

const endOf = (raw: string | null): AccountImport["consentEnd"] =>
  raw === null || raw === "unreadable" ? raw : at(raw);

export const IMPORT_EXAMPLES = FILE.examples.map((e) => ({
  name: e.name,
  accounts: [
    account(
      FILE.account,
      e.progress,
      endOf(e.consent_end === undefined ? FILE.consent_end : e.consent_end),
    ),
  ],
  rules: {
    maxAgeDays: e.max_age_days ?? FILE.max_age_days,
    timezone: e.timezone ?? FILE.timezone,
  } satisfies ImportRules,
  now: at(e.now ?? FILE.now),
  expected: resultOf([FILE.account, e.result]),
}));

/** The progress of the example with this number, such as "I3". */
function progressOf(number: string): ImportProgress {
  const example = FILE.examples.find(({ name }) => name.split(" ")[0] === number);
  if (example === undefined) throw new Error(`test helper: there is no example ${number}`);
  return example.progress;
}

export const RUN_EXAMPLES = FILE.runs.map((run) => ({
  name: run.name,
  accounts: run.accounts.map(({ id, as, consent_end }) =>
    account(id, progressOf(as), endOf(consent_end ?? FILE.consent_end)),
  ),
  sentKeys: run.sentKeys,
  expected: {
    message: run.lines === null ? null : messageOf(...run.lines),
    keysIfSent: run.keysIfSent,
    keysIfNotSent: run.keysIfNotSent,
  },
}));
