// Helpers for the tests that run the import command and then the check command on one store, for one account at an SB1
// bank (T189; src/reconcile/SPEC.md § Acceptance criteria on the SB1 route, BV5 to BV8). Test code only; nothing here is
// the implementation. The bank is the fake of import-command-sb1.ts, and only the stored access is put in the store by
// the test, before the first import. `importOn` and `checkLine` run one command each, with the general rules that
// import-command.ts and check-command.ts check after every run. Every token, id, date and amount is synthetic.
import { expect } from "vitest";
import { accountLinesOf, command as checkCommand } from "./check-command.js";
import { docA } from "./consent-sb1.js";
import { at, type Edit, type Ran } from "./import-command.js";
import {
  bankOf,
  dateText,
  headerOf,
  importedOf,
  itemsText,
  onlySb1,
  reconfigure,
  run,
  SB1_BANK,
  type Sb1World,
  sb1World,
} from "./import-command-sb1.js";
import type { JsonObject } from "./json.js";
import { reply } from "./sb1.js";
import type { Members } from "./sb1-parse.js";

/** `acc` of the criteria. */
export const ACCOUNT = "acc-001";
const ACCOUNT_KEY = "K-1";
/** The commands of one test need more time than a small test has on a busy machine. */
export const CHAIN_LIMIT_MS = 30_000;

// ---- What the bank answers ----

export type Item = {
  readonly name: string;
  /** The day on which the item was performed. */
  readonly day: string;
  /** Signed øre; negative is money out. */
  readonly ore: number;
};
export type Answer = {
  readonly booked: readonly Item[];
  readonly pending?: readonly Item[];
  /** The answer has errors, so it does not count as complete. */
  readonly errors?: boolean;
  /** `balance` in øre. */
  readonly balance: number;
  /** `availableBalance` in øre; the same as `balance` unless given. */
  readonly available?: number;
};

/** Øre as the bank writes an amount: -4500 is `-45.00`. */
function amountText(ore: number): string {
  const digits = String(Math.abs(ore)).padStart(3, "0");
  return `${ore < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
const membersOf = ({ name, day, ore }: Item, isPending: boolean): Members => ({
  id: isPending ? undefined : JSON.stringify(`SYN-${name}`),
  bookingStatus: isPending ? '"PENDING"' : '"BOOKED"',
  date: dateText(day),
  interestDate: dateText(day),
  amount: amountText(ore),
  description: JSON.stringify(name),
});

// ---- The chain ----

const onlyAccount: Edit = (doc) => {
  doc.accounts = (doc.accounts as JsonObject[]).filter(({ id }) => id === ACCOUNT);
};
const withProfile =
  (profile: JsonObject | null): Edit =>
  (doc) => {
    if (profile === null) return;
    (doc.profiles as JsonObject)["profile-own"] = profile;
    bankOf(doc, SB1_BANK).profile = "profile-own";
  };
const editsFor = (profile: JsonObject | null): readonly Edit[] => [
  onlySb1,
  onlyAccount,
  withProfile(profile),
];

/** A machine with one SB1 bank and `acc`, the bank's profile (null for the default one), and an empty store. */
export function chainWith(profile: JsonObject | null): Promise<Sb1World> {
  const { links } = docA().current;
  return sb1World({
    config: editsFor(profile),
    consents: [],
    document: docA({ links: links.filter(({ accountId }) => accountId === ACCOUNT) }),
  });
}
/** Writes the config again with another profile. */
export const setProfile = (w: Sb1World, profile: JsonObject | null): void => {
  reconfigure(w, ...editsFor(profile));
};

/** The import command at 06:05 of `day`, with this answer from the bank; gives the line of `acc`. */
export async function importOn(w: Sb1World, day: string, answer: Answer): Promise<string> {
  const { booked, pending = [], balance, available = balance } = answer;
  const items = [
    ...booked.map((item) => membersOf(item, false)),
    ...pending.map((item) => membersOf(item, true)),
  ];
  w.bank.answers[ACCOUNT_KEY] = itemsText(
    items,
    answer.errors === true ? { errors: '["SYNTHETIC"]' } : {},
  );
  w.bank.on = (op, _key, _n, req) => {
    // Any other request, also one without the access token, gets the usual answer of the fake.
    if (op !== "balance" || headerOf(req, "authorization") !== `Bearer ${w.bank.access}`)
      return undefined;
    const text =
      `{"accounts":[{"key":"${ACCOUNT_KEY}","name":"SYNTH ACCOUNT","currencyCode":"NOK",` +
      `"balance":${amountText(balance)},"availableBalance":${amountText(available)}}]}`;
    return reply(200, text);
  };
  const ran: Ran = await run(w, at("06:05", day));
  expect(ran.out, "one line, that of the account").toHaveLength(1);
  return ran.out[0] ?? "";
}

/** The line of `acc` from the check command, which gives 0: none of its results here is a mismatch or an error. */
export async function checkLine(w: Sb1World): Promise<string> {
  const { code, out } = await checkCommand(w.setup);
  const lines = accountLinesOf(out);
  expect(lines, "one line, that of the account").toHaveLength(1);
  expect(code, lines[0]).toBe(0);
  return lines[0] ?? "";
}

/** The stored records of `acc`. */
export const recordsOf = async (w: Sb1World): Promise<JsonObject[]> =>
  (await importedOf(w, ACCOUNT)).records;
