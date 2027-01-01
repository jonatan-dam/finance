// Helpers for the tests of the command `payments` (T164; src/loan-command/SPEC.md § Payments, § Synthetic examples V1 to V9).
// Test code only; nothing here is the implementation. A world is the machine of tests/helpers/loan-command.ts with records
// and import states put in its real store. Every value is synthetic, and the check digits of the account numbers are wrong.
//
// `pay` runs one form of the command. After every run it checks, besides what `run` checks, that no row of any table in the
// store has changed.
import { existsSync } from "node:fs";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/ingest
import type { IngestRecord } from "../../src/ingest/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/store
import type { ImportDocument } from "../../src/store/index.js";
import { withStore, writeConfig } from "./consent-give.js";
import { changeRow, dumpStore, recordKey } from "./import-data.js";
import { clone, type JsonObject } from "./json.js";
import {
  AMOUNTS,
  documentOf,
  type Entries,
  FACTS,
  loanC,
  loanQ,
  machine,
  type Ran,
  run,
  type RunOptions,
  type Setup,
  store,
  storeRaw,
} from "./loan-command.js";
import { withRaw } from "./scenarios.js";
import { EMPTY_STATE } from "./schedule.js";

export const PLAIN = ["payments"] as const;
export const ALL = ["payments", AMOUNTS] as const;
/** Both forms of the command. */
export const FORMS = [PLAIN, ALL] as const;

/** The key of the store (`setUp`): 32 bytes 0x77. */
const KEY = new Uint8Array(32).fill(0x77);

// ---- Records ----

export type Fields = Readonly<Record<string, string | null>>;
const NO_FIELDS = {
  creditor_account: null,
  creditor_name: null,
  debtor_account: null,
  debtor_name: null,
};
/** `P` and `D` of the examples. */
export const P: Fields = { ...NO_FIELDS, creditor_account: "00000000001" };
export const D: Fields = { ...NO_FIELDS, debtor_account: "00000000001" };

/** A stored record as the examples write it: the booking date, the signed øre, the description and the fields. */
export type Row = {
  readonly id: string;
  readonly day: string;
  readonly amount: number;
  readonly description: string;
  readonly fields: Fields;
  /** `booked` unless given. */
  readonly status?: IngestRecord["status"];
};
export const row = (
  id: string,
  day: string,
  amount: number,
  description: string,
  fields: Fields = P,
): Row => ({ id, day, amount, description, fields });

/**
 * The record as `src/ingest` stores it. One that is not booked has no booked key. It keeps its booking date, which a bank
 * can deliver and `src/ingest` accepts, so that only the status says that it does not count.
 */
export function recordOf(accountId: string, r: Row): IngestRecord {
  const { status = "booked" } = r;
  const booked = status === "booked";
  return {
    id: r.id,
    accountId,
    status,
    pendingKey: booked ? null : `pending-${r.id}`,
    bookedKey: booked ? `booked-${r.id}` : null,
    stableId: null,
    amount: r.amount as IngestRecord["amount"],
    bookingDate: r.day,
    transactionDate: r.day,
    description: r.description,
    fields: r.fields,
    rawRef: "raw-1",
    lastSeen: `seen-${r.id}`,
    staleFlagged: false,
  };
}

const KID_C = "KID 000111";
const KID_Q = "KID 000222";
export const R1 = row("r1", "2030-01-05", -50_000, "GROCERY 1", {
  ...NO_FIELDS,
  creditor_account: "00000000009",
});
export const R2 = row("r2", "2030-01-20", -112_000, KID_C);
export const R3 = row("r3", "2030-01-21", -106_000, KID_Q);
export const R4 = row("r4", "2030-02-20", -111_000, KID_C);
export const R5 = row("r5", "2030-02-20", -105_500, KID_Q);
export const R6 = row("r6", "2030-03-20", -105_000, KID_Q);
export const R7 = row("r7", "2030-03-21", -110_000, "PAYMENT");
export const R8 = row("r8", "2030-03-25", 5_000, KID_Q, D);
/** "Records R" of the examples. */
export const R: readonly Row[] = [R1, R2, R3, R4, R5, R6, R7, R8];

// ---- What is stored for an account ----

export type Account = {
  /** The imported day; null when a state is saved that has none. */
  readonly to: string | null;
  readonly records?: readonly Row[];
  /** Replaces the state by a document that is not a valid one, or changes stored bytes so that they do not open. */
  readonly spoiled?: "state-invalid" | "state-damaged" | "record-invalid" | "record-damaged";
};
/** An account that is not named has nothing stored. */
export type Accounts = Readonly<Record<string, Account>>;

/** A document that is no record, as one more stored record of the account. */
const NOT_A_RECORD: ImportDocument = {
  id: "not-a-record",
  document: { _synthetic: true, note: "not a record" },
};

/** Writes the imported day and adds these records in one commit, as an import does. */
export async function importInto(
  setup: Setup,
  accountId: string,
  { to, records = [], spoiled }: Account,
): Promise<void> {
  const documents = records.map((r) => ({ id: r.id, document: recordOf(accountId, r) }));
  await withStore(setup, async ({ imports }) => {
    const before = await imports.state(accountId);
    if (!before.ok) throw new Error("test helper: the import state cannot be read");
    const state =
      spoiled === "state-invalid"
        ? { _synthetic: true, importedTo: to }
        : { ...EMPTY_STATE, importedTo: to };
    const insertRecords = [...documents, ...(spoiled === "record-invalid" ? [NOT_A_RECORD] : [])];
    const done = await imports.commit(accountId, before.value.revision, { state, insertRecords });
    if (!done.ok) throw new Error(`test helper: nothing was imported: ${done.error.kind}`);
  });
  const damaged = Buffer.from("not a sealed blob, synthetic bytes");
  if (spoiled === "state-damaged")
    changeRow(setup.storePath, "import_accounts", accountId, { blob: damaged });
  if (spoiled === "record-damaged") {
    const first = documents[0]?.id ?? "";
    const { changes } = withRaw(setup.storePath, (db) =>
      db
        .prepare("UPDATE import_records SET document = ? WHERE account_id = ? AND record_key = ?")
        .run(damaged, accountId, recordKey(KEY, accountId, first)),
    );
    if (Number(changes) !== 1) throw new Error("test helper: there is no record to damage");
  }
}

// ---- Worlds ----

/** `detection` of the examples: the account, the lender's account number and a KID. */
export const rules = (kid: string, accountId = "acc-001"): JsonObject => ({
  detection: { from_account: accountId, payee_account: "0000.00.00001", kid },
});
export const payC = (over: JsonObject = {}): JsonObject => loanC({ ...rules("000111"), ...over });
export const payQ = (over: JsonObject = {}): JsonObject => loanQ({ ...rules("000222"), ...over });

/** The stored balance that each loan of the examples has. */
export const START: Entries = {
  "loan-c": [["2030-01-10", 1_200_000]],
  "loan-q": [["2030-01-10", 1_200_000]],
};

export type World = {
  /** Default: `loan-c` and `loan-q`. */
  readonly loans?: readonly JsonObject[];
  readonly facts?: readonly JsonObject[];
  /** Default: `START`. */
  readonly balances?: Entries;
  /** The loan that has one more stored balance, which is not valid. */
  readonly invalidBalanceOf?: string;
  readonly accounts: Accounts;
};

/** The accounts that `writeConfig` puts in the config. */
const CONFIGURED = ["acc-001", "acc-002", "acc-003", "acc-004"];

export async function build(world: World): Promise<Setup> {
  const { loans = [payC(), payQ()], facts = FACTS, balances = START, accounts } = world;
  const setup = await machine({ loans: [], facts, stored: {} });
  const named = loans.map((loan) => (loan.detection as JsonObject).from_account as string);
  const more = [...new Set(named)].filter((id) => !CONFIGURED.includes(id));
  writeConfig(setup, (doc) => {
    doc.loans = clone([...loans]);
    const list = doc.accounts as JsonObject[];
    for (const id of more) list.push({ ...list[0], id, nickname: `nick-${id}` });
  });
  await store(setup, balances);
  if (world.invalidBalanceOf !== undefined)
    await storeInvalidBalance(setup, world.invalidBalanceOf);
  for (const [id, account] of Object.entries(accounts)) await importInto(setup, id, account);
  return setup;
}

/** Adds a balance that is not valid: `readLoanBalances` refuses its version. */
export const storeInvalidBalance = (setup: Setup, loanId: string): Promise<void> =>
  storeRaw(setup, loanId, { ...documentOf(loanId, "2030-03-01", 1_100_000), version: 2 });

// ---- One command ----

const rowsOf = (setup: Setup): readonly string[] | null =>
  existsSync(setup.storePath) ? dumpStore(setup.storePath) : null;

/** One form of the command, after which every row of the store must be what it was. */
export async function pay(setup: Setup, form: readonly string[], o: RunOptions = {}): Promise<Ran> {
  const before = rowsOf(setup);
  const ran = await run(setup, form, o);
  if (before !== null) expect(rowsOf(setup), "the rows of the store").toEqual(before);
  return ran;
}

/** What the command gives when it was not refused: the code, and these lines on stdout and nothing on stderr. */
export const shows = (
  code: 0 | 2,
  ...out: readonly string[]
): { readonly code: 0 | 2; readonly out: readonly string[]; readonly err: readonly string[] } => ({
  code,
  out,
  err: [],
});

// ---- The examples (§ Synthetic examples, V1 to V8) ----

export type Example = {
  readonly name: string;
  readonly world: World;
  readonly code: 0 | 2;
  /** The lines of `payments`. */
  readonly plain: readonly string[];
  /** The lines of `payments --show-amounts`. */
  readonly all: readonly string[];
};

const TO = "2030-04-05";
/** An imported day and records of `acc-001`. */
export const inFirst = (to: string | null, ...records: readonly Row[]): Accounts => ({
  "acc-001": { to, records },
});

const COVERED = ", records from 2030-01-05 to 2030-04-05";
const C_LINE = "loan-c: payments 2, returns 0, unclear 1, missing 1";
const Q_LINE = "loan-q: payments 3, returns 1, unclear 1, missing 0";
const C_UNCLEAR = "loan-c: unclear 1, kid not found";
const Q_UNCLEAR = "loan-q: unclear 1, kid not found, also loan-c";

/** The lines of `loan-c` in V2 between its loan line and its unclear line. */
const C_DETAILS: readonly string[] = [
  "loan-c: year 2030 (in part), paid 2230.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 1, missing 1, estimate: fee 0.00 kr, interest 230.00 kr, principal 2000.00 kr",
  "loan-c: payment 1120.00 kr on 2030-01-20, due 2030-01-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr",
  "loan-c: payment 1110.00 kr on 2030-02-20, due 2030-02-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr",
  "loan-c: no payment for 2030-03-20",
];
const C_RECORD = "loan-c: unclear payment 1100.00 kr on 2030-03-21";
/** The lines of `loan-q` in V2 between its loan line and its unclear line, with this number of unclear records. */
const qDetails = (unclear: 0 | 1): readonly string[] => [
  `loan-q: year 2030 (in part), paid 3165.00 kr, without estimate 1050.00 kr, returned 50.00 kr, unclear ${String(unclear)}, missing 0, estimate: fee 0.00 kr, interest 115.00 kr, principal 2000.00 kr`,
  "loan-q: payment 1060.00 kr on 2030-01-21, due 2030-01-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 60.00 kr, principal 1000.00 kr",
  "loan-q: payment 1055.00 kr on 2030-02-20, due 2030-02-20, estimate from the balance on 2030-01-10: fee 0.00 kr, interest 55.00 kr, principal 1000.00 kr",
  "loan-q: payment 1050.00 kr on 2030-03-20, due 2030-03-20, no estimate, no-rate",
  "loan-q: return 50.00 kr on 2030-03-25",
];
const Q_RECORD = "loan-q: unclear payment 1100.00 kr on 2030-03-21";
/** All lines of `loan-q` in V2. */
const Q_ALL: readonly string[] = [`${Q_LINE}${COVERED}`, ...qDetails(1), Q_UNCLEAR, Q_RECORD];

/** V1 and V2: the same data, without and with the option. */
export const V1_V2: Example = {
  name: "V1 and V2",
  world: { accounts: inFirst(TO, ...R) },
  code: 0,
  plain: [C_LINE, `${C_UNCLEAR}, also loan-q`, Q_LINE, Q_UNCLEAR],
  all: [`${C_LINE}${COVERED}`, ...C_DETAILS, `${C_UNCLEAR}, also loan-q`, C_RECORD, ...Q_ALL],
};

/** The data of V3, with other data for `acc-003`. */
export const worldV3 = (third: Account | null): World => ({
  loans: [
    payC(),
    payQ(rules("000222", "acc-002")),
    { ...payC(rules("000111", "acc-003")), id: "loan-e" },
  ],
  accounts: { ...inFirst(TO, R1, R2, R4, R7), ...(third === null ? {} : { "acc-003": third }) },
});
export const V3_PLAIN = [C_LINE, C_UNCLEAR, "loan-q: payments unknown, not imported"] as const;
export const V3_ALL: readonly string[] = [
  `${C_LINE}${COVERED}`,
  ...C_DETAILS,
  C_UNCLEAR,
  C_RECORD,
  "loan-q: payments unknown, not imported",
];
const E_INVALID = "loan-e: error, payments unknown, stored-invalid";
export const V3: Example = {
  name: "V3",
  world: worldV3({ to: TO, spoiled: "record-invalid" }),
  code: 2,
  plain: [...V3_PLAIN, E_INVALID],
  all: [...V3_ALL, E_INVALID],
};

const NONE = "payments 0, returns 0, unclear 0, missing unknown";
const NO_RECORD = "no booked record up to 2030-04-05";
export const V4: Example = {
  name: "V4",
  world: { accounts: inFirst(TO) },
  code: 0,
  plain: [`loan-c: ${NONE}`, `loan-q: ${NONE}`],
  all: [`loan-c: ${NONE}, ${NO_RECORD}`, `loan-q: ${NONE}, ${NO_RECORD}`],
};

/** The lines of a loan in V5, whose record fits every rule of the other loan too. */
const v5Lines = (id: string, other: string): { plain: string[]; all: string[] } => {
  const line = `${id}: payments 0, returns 0, unclear 1, missing 1`;
  const unclear = `${id}: unclear 1, every rule fits, also ${other}`;
  return {
    plain: [line, unclear],
    all: [
      `${line}, records from 2030-01-05 to 2030-02-10`,
      `${id}: year 2030 (in part), paid 0.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 1, missing 1, estimate: fee 0.00 kr, interest 0.00 kr, principal 0.00 kr`,
      `${id}: no payment for 2030-01-20`,
      unclear,
      `${id}: unclear payment 1120.00 kr on 2030-01-20`,
    ],
  };
};
const [V5_C, V5_Q] = [v5Lines("loan-c", "loan-q"), v5Lines("loan-q", "loan-c")];
export const V5: Example = {
  name: "V5",
  world: { loans: [payC(), payQ(rules("000111"))], accounts: inFirst("2030-02-10", R1, R2) },
  code: 0,
  plain: [...V5_C.plain, ...V5_Q.plain],
  all: [...V5_C.all, ...V5_Q.all],
};

const C_BALANCES = "loan-c: error, balances, stored-invalid";
export const V6: Example = {
  name: "V6",
  world: { ...V1_V2.world, invalidBalanceOf: "loan-c" },
  code: 2,
  plain: [C_BALANCES, Q_LINE, Q_UNCLEAR],
  all: [C_BALANCES, ...Q_ALL],
};
/** LY9: V5 with the balance of V6. `loan-c` still counts in the search, so its record stays unclear for `loan-q`. */
export const V5_WITH_V6: Example = {
  name: "V5 with the balance of V6",
  world: { ...V5.world, invalidBalanceOf: "loan-c" },
  code: 2,
  plain: [C_BALANCES, ...V5_Q.plain],
  all: [C_BALANCES, ...V5_Q.all],
};

const Q_WITHOUT_R7 = "loan-q: payments 3, returns 1, unclear 0, missing 0";
/** The lines of `loan-q` when r7 has nothing to do with it: V7, and LY9 with a KID in r7. */
export const Q_CLEAR = {
  plain: [Q_WITHOUT_R7],
  all: [`${Q_WITHOUT_R7}${COVERED}`, ...qDetails(0)],
};
/** The largest amount that a stored record can have; three of them are more than Money can hold. */
const LARGEST = -4_503_599_627_370_495;
export const V7: Example = {
  name: "V7",
  world: {
    balances: { "loan-q": START["loan-q"] ?? [] },
    accounts: inFirst(
      TO,
      ...[R1, R3, R5, R6, R8],
      ...[R2, R4, { ...R2, id: "r9", day: "2030-03-20" }].map((r) => ({ ...r, amount: LARGEST })),
    ),
  },
  code: 2,
  plain: ["loan-c: error, out-of-range", ...Q_CLEAR.plain],
  all: ["loan-c: error, out-of-range", ...Q_CLEAR.all],
};

/** The data of V8, with other records or another imported day. */
export const worldV8 = (to: string, ...records: readonly Row[]): World => ({
  loans: [payC({ start_date: "2030-12-01" })],
  balances: { "loan-c": [["2030-12-10", 1_200_000]] },
  accounts: inFirst(to, ...records),
});
export const V8_RECORDS = [
  { ...R1, day: "2030-01-01" },
  { ...R2, day: "2030-12-20" },
  { ...R4, day: "2031-01-20" },
] as const;
const V8_LINE = "loan-c: payments 2, returns 0, unclear 0, missing 0";
export const V8: Example = {
  name: "V8",
  world: worldV8("2031-02-01", ...V8_RECORDS),
  code: 0,
  plain: [V8_LINE],
  all: [
    `${V8_LINE}, records from 2030-01-01 to 2031-02-01`,
    "loan-c: year 2030, paid 1120.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr",
    "loan-c: year 2031 (in part), paid 1110.00 kr, without estimate 0.00 kr, returned 0.00 kr, unclear 0, missing 0, estimate: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr",
    "loan-c: payment 1120.00 kr on 2030-12-20, due 2030-12-20, estimate from the balance on 2030-12-10: fee 0.00 kr, interest 120.00 kr, principal 1000.00 kr",
    "loan-c: payment 1110.00 kr on 2031-01-20, due 2031-01-20, estimate from the balance on 2030-12-10: fee 0.00 kr, interest 110.00 kr, principal 1000.00 kr",
  ],
};

/** V9: only `loan-c`, whose rate is in the config, so that the facts of the repository do not matter. */
export const V9: { readonly world: World; readonly plain: readonly string[] } = {
  world: { loans: [payC()], accounts: inFirst(TO, R1, R2, R4, R7) },
  plain: [C_LINE, C_UNCLEAR],
};

export const EXAMPLES: readonly Example[] = [V1_V2, V3, V4, V5, V6, V7, V8];

// ---- The same worlds with markers (LY11) ----

/** The markers that `marked` puts in a world, one for each kind of text that no line may hold. */
export const PRIVATE = {
  record: "recordmark-ly11x",
  description: "DESCRIPTIONMARK-LY11X",
  field: "FIELDMARK-LY11X",
  account: "accountmark-ly11x",
  payee: "PAYEEMARK",
  kid: "kidmark",
  lender: "LENDERNAMEMARK-LY11X",
} as const;

const markedAccount = (id: string): string => `${PRIVATE.account}-${id}`;
const markedKid = (text: string): string => text.replace(/\b000(?=\d{3}\b)/, `${PRIVATE.kid}000`);
/** An account number of the lender or of a record: with a marker, so that equal ones stay equal. */
const markedNumber = (text: string): string => `${PRIVATE.payee}${text}`;

function markedRow(r: Row): Row {
  const fields: Record<string, string | null> = { ...r.fields };
  for (const side of ["creditor", "debtor"]) {
    const number = fields[`${side}_account`] ?? null;
    if (number === null) continue;
    fields[`${side}_account`] = markedNumber(number);
    fields[`${side}_name`] = `${PRIVATE.lender} ${PRIVATE.field}`;
  }
  fields.end_to_end_id = `${PRIVATE.field}-reference`;
  return {
    ...r,
    id: `${PRIVATE.record}-${r.id}`,
    description: `${markedKid(r.description)} ${PRIVATE.description}`,
    fields,
  };
}

/** The same world with a marker in every text that is private. Its lines must be exactly those without markers. */
export function marked(world: World): World {
  const { loans = [payC(), payQ()], accounts } = world;
  return {
    ...world,
    loans: loans.map((loan) => {
      const detection = loan.detection as Record<string, string>;
      return {
        ...loan,
        detection: {
          from_account: markedAccount(detection.from_account ?? ""),
          payee_account: markedNumber(detection.payee_account ?? ""),
          kid: markedKid(detection.kid ?? ""),
          payee_name_contains: PRIVATE.lender,
        },
      };
    }),
    accounts: Object.fromEntries(
      Object.entries(accounts).map(([id, account]) => [
        markedAccount(id),
        { ...account, records: (account.records ?? []).map(markedRow) },
      ]),
    ),
  };
}
