// Helpers for the tests of the imports in the check command (T107; src/check-command/SPEC.md § Output, Imports). Test code
// only; nothing here is the implementation. The combinations of the three options, import states and how they get into
// the store, and the setup of the examples K36 to K45. All values are synthetic.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { FetchState } from "../../src/ingest/index.js";
import {
  type Data,
  type Edit,
  SHOW,
  SHOW_IMPORTS,
  SHOW_TRANSFERS,
  storedFor,
} from "./check-command.js";
import type { Setup } from "./consent-give.js";
import type { JsonObject } from "./json.js";
import { NOTHING_STORED } from "./reconcile.js";
import { withRaw } from "./scenarios.js";

export const IMPORTS_NEED_TERMINAL = "--show-imports needs a terminal as standard output";

// ---- The options ----

const ordersOf = (options: readonly string[]): string[][] =>
  options.length === 0
    ? [[]]
    : options.flatMap((first) =>
        ordersOf(options.filter((option) => option !== first)).map((rest) => [first, ...rest]),
      );
/** Every combination of the three options, in every order: 16 lists. */
export const ALL_OPTION_LISTS: readonly (readonly string[])[] = [
  [],
  [SHOW],
  [SHOW_TRANSFERS],
  [SHOW_IMPORTS],
  ...ordersOf([SHOW, SHOW_TRANSFERS]),
  ...ordersOf([SHOW, SHOW_IMPORTS]),
  ...ordersOf([SHOW_TRANSFERS, SHOW_IMPORTS]),
  ...ordersOf([SHOW, SHOW_TRANSFERS, SHOW_IMPORTS]),
];
/** Those with `--show-imports`: 11 lists. */
export const IMPORT_LISTS = ALL_OPTION_LISTS.filter((args) => args.includes(SHOW_IMPORTS));

// ---- The config ----

/** After how many days without an import the alert is due; the check command does not read it. */
export const maxAgeOf =
  (days: number): Edit =>
  (doc) => {
    (doc.alerts as JsonObject).import_max_age_days = days;
  };

// ---- Import states ----

/** U of src/ingest/SPEC.md § Synthetic examples: tried on two days, the last one 2026-03-10, and never imported. */
export const U: FetchState = {
  attempts: 2,
  lastAttempt: { at: { day: "2026-03-10", time: "06:05" }, countThatDay: 1 },
  pausedUntil: null,
  expiredConsent: null,
  importedTo: null,
  raws: [{ number: 2, day: "2026-03-10" }],
  pendingTransactions: null,
  pendingBalance: null,
};
/** U with one more key. */
export const NOT_VALID = { ...U, note: "SYNTHETIC extra key" };
/** U with this imported day. */
export const importedUpTo = (importedTo: IsoDate): FetchState => ({ ...U, importedTo });

/** `data` with this import state for the account, in place of the one it has. */
export function withState(data: Data, accountId: string, state: unknown): Data {
  const stored = data[accountId];
  const usual = stored === undefined ? NOTHING_STORED : storedFor(accountId, stored);
  return { ...data, [accountId]: { ...usual, state } };
}

/** Damages the stored bytes of the import state of an account, so that reading it gives a storage error. */
export function damageState({ storePath }: Setup, accountId: string): void {
  withRaw(storePath, (db) => {
    const { changes } = db
      .prepare("UPDATE import_accounts SET document = x'00' WHERE account_id = ?")
      .run(accountId);
    expect(Number(changes)).toBe(1);
  });
}

// ---- The examples ----

/** What an example of fixtures/check-command/examples.json says about the import states. */
export type ImportSetup = {
  readonly import_states?: Readonly<Record<string, "U" | "not valid">>;
};

/** `data` with the import states of an example; as it is when the example names none. */
export const withStates = (
  { import_states }: ImportSetup,
  data: Data | undefined,
): Data | undefined =>
  import_states === undefined
    ? data
    : Object.entries(import_states).reduce<Data>(
        (all, [id, name]) => withState(all, id, name === "U" ? U : NOT_VALID),
        data ?? {},
      );
