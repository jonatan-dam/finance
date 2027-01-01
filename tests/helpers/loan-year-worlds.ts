// Generators and a reader of lines for the property tests of the command `year-end` (T167; src/loan-command/SPEC.md
// § Invariants, "For `year-end`"). Test code only; nothing here is the implementation. The worlds are generated as those of
// src/loan-command/payments.properties.test.ts: 1 to 4 loans on 1 to 3 accounts, 0 to 20 records for each account, import
// states, stored balances and facts; one in four has tidier data, so that several loans have an estimate. Every value is
// synthetic.
import * as fc from "fast-check";
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import { parseMoney } from "../../src/core/index.js";
import type { JsonObject } from "./json.js";
import {
  damage,
  type Entries,
  FACTS,
  factRate,
  loan,
  rateFact,
  type Setup,
} from "./loan-command.js";
import {
  type Account,
  type Accounts,
  build,
  type Fields,
  type Row,
  row,
  storeInvalidBalance,
} from "./loan-payments.js";

// ---- Generated worlds ----

const IDS = ["loan-a", "loan-2", "l3", "loan-2030-01-31"] as const;
const ACCOUNTS = ["acc-001", "acc-002", "acc-003"] as const;
/** Before, in and after the records. All are over at `AFTER_ALL`. */
export const YEARS = ["2028", "2029", "2030", "2031", "2032"] as const;
export const AFTER_ALL = "2033-02-01T12:00:00Z";

const dayArb = (from: string, to: string): fc.Arbitrary<string> =>
  fc
    .integer({ min: Date.parse(from) / 86_400_000, max: Date.parse(to) / 86_400_000 })
    .map((n) => new Date(n * 86_400_000).toISOString().slice(0, 10));

/** At least one of the three matchers, each with one of two values. */
const matchersArb = fc
  .record({
    payee_account: fc.option(fc.constantFrom("0000.00.00001", "0000.00.00002"), { freq: 4 }),
    kid: fc.option(fc.constantFrom("000111", "000222"), { freq: 2 }),
    payee_name_contains: fc.option(fc.constantFrom("Lender One", "Lender Two"), { freq: 1 }),
  })
  .map((matchers) => {
    const given = Object.entries(matchers).filter(([, value]) => value !== null);
    return Object.fromEntries(
      given.length > 0 ? given : [["payee_account", "0000.00.00001"]],
    ) as JsonObject;
  });

/** A serial loan with a term, or an annuity with only a fixed payment, which has no first payment day. */
const loanArb = fc
  .record({
    fixed: fc.oneof({ weight: 4, arbitrary: fc.constant(false) }, fc.constant(true)),
    rate: fc.oneof(
      fc.constantFrom("0", "12").map((value): JsonObject => ({ source: "config", value })),
      fc
        .constantFrom("example.loan_rate", "example.full")
        .map((prefix) => factRate(prefix).rate as JsonObject),
    ),
    start: fc.constantFrom("2029-11-01", "2030-01-01", "2030-12-01"),
    payment_day: fc.constantFrom(1, 20, 31),
    fees_per_payment_ore: fc.constantFrom(0, 5_000),
    accountId: fc.constantFrom(...ACCOUNTS, "acc-001"),
    matchers: matchersArb,
  })
  .map(({ fixed, start, accountId, matchers, ...rest }) => (id: string): JsonObject => {
    const doc: JsonObject = loan(id, {
      ...rest,
      detection: { from_account: accountId, ...matchers },
    });
    if (!fixed) return { ...doc, start_date: start };
    const ofTerm = ["principal_ore", "term_months", "start_date"];
    const kept = Object.entries(doc).filter(([key]) => !ofTerm.includes(key));
    return { ...Object.fromEntries(kept), amortisation: "annuity", monthly_payment_ore: 112_000 };
  });

/** The largest amount of a stored record. */
const LARGEST = 4_503_599_627_370_495;
const amountArb = fc.oneof(
  { weight: 24, arbitrary: fc.integer({ min: -130_000, max: -1 }) },
  { weight: 4, arbitrary: fc.integer({ min: 1, max: 60_000 }) },
  { weight: 1, arbitrary: fc.constantFrom(0, -LARGEST, LARGEST) },
);
const number = fc.constantFrom("00000000001", "00000000001", "00000000002", null);
const name = fc.constantFrom("Lender One AS", "Lender Two AS", null, null);
const NOBODY: Fields = {
  creditor_account: null,
  creditor_name: null,
  debtor_account: null,
  debtor_name: null,
};
const fieldsArb: fc.Arbitrary<Fields> = fc.record({
  creditor_account: number,
  creditor_name: name,
  debtor_account: number,
  debtor_name: name,
});
const recordsArb: fc.Arbitrary<readonly Row[]> = fc
  .array(
    fc.record({
      day: dayArb("2028-11-15", "2031-04-30"),
      amount: amountArb,
      description: fc.constantFrom("KID 000111", "KID 000222", "KID 000111 000222", "PAYMENT"),
      fields: fieldsArb,
      status: fc.oneof(
        { weight: 8, arbitrary: fc.constant("booked" as const) },
        fc.constantFrom("pending" as const, "vanished" as const),
      ),
    }),
    { maxLength: 20 },
  )
  .map((rows) => rows.map((r, i) => ({ ...r, id: `r${String(i)}` })));

/** What is stored for an account; null: nothing. */
const accountArb: fc.Arbitrary<Account | null> = fc
  .record({
    to: fc.oneof(dayArb("2029-11-01", "2031-06-30"), fc.constant("2033-01-31")),
    records: recordsArb,
    state: fc.oneof(
      { weight: 14, arbitrary: fc.constant("usable" as const) },
      fc.constantFrom("nothing", "no day", "state-invalid", "record-invalid", "record-damaged"),
    ),
  })
  .map(({ to, records, state }) => {
    if (state === "nothing") return null;
    if (state === "no day") return { to: null, records };
    if (state === "usable" || (state === "record-damaged" && records.length === 0))
      return { to, records };
    return { to, records, spoiled: state as NonNullable<Account["spoiled"]> };
  });

type Balances = {
  readonly entries: readonly (readonly [string, number])[];
  readonly state: "usable" | "invalid" | "damaged";
};
const balancesArb: fc.Arbitrary<Balances> = fc
  .record({
    entries: fc.array(
      fc.tuple(
        fc.oneof(dayArb("2028-11-01", "2031-12-31"), fc.constantFrom("2029-12-31", "2030-12-31")),
        fc.oneof(
          { weight: 20, arbitrary: fc.integer({ min: 100_000, max: 1_300_000 }) },
          { weight: 2, arbitrary: fc.constant(0) },
          { weight: 2, arbitrary: fc.constant(Number.MAX_SAFE_INTEGER) },
        ),
      ),
      { maxLength: 3 },
    ),
    state: fc.oneof(
      { weight: 30, arbitrary: fc.constant("usable" as const) },
      fc.constantFrom("invalid" as const, "damaged" as const),
    ),
  })
  // Without an entry there is nothing to damage.
  .map((b) => (b.state === "damaged" && b.entries.length === 0 ? { ...b, state: "usable" } : b));

export type Generated = {
  readonly loans: readonly JsonObject[];
  readonly facts: readonly JsonObject[];
  readonly balances: Readonly<Record<string, Balances>>;
  readonly accounts: Accounts;
};
const accountsArb = fc.tuple(accountArb, accountArb, accountArb).map(
  (all): Accounts =>
    Object.fromEntries(
      ACCOUNTS.flatMap((id, i) => {
        const account = all[i] ?? null;
        return account === null ? [] : [[id, account] as const];
      }),
    ),
);
const fourBalancesArb = fc.array(balancesArb, { minLength: 4, maxLength: 4 });
const anyWorldArb = (minLoans: number): fc.Arbitrary<Generated> =>
  fc
    .record({
      ids: fc.shuffledSubarray([...IDS], { minLength: minLoans, maxLength: 4 }),
      loans: fc.array(loanArb, { minLength: 4, maxLength: 4 }),
      balances: fourBalancesArb,
      known: fc.boolean(),
      accounts: accountsArb,
    })
    .map(({ ids, loans, balances, known, accounts }) => ({
      loans: ids.flatMap((id, i) => loans.slice(i, i + 1).map((make) => make(id))),
      facts: [
        ...(known ? FACTS : FACTS.slice(0, 1)),
        rateFact("example.full.p1", "2028-01-01", "2032-12-31", { value: "5.25" }),
      ],
      balances: Object.fromEntries(
        ids.flatMap((id, i) => balances.slice(i, i + 1).map((b) => [id, b] as const)),
      ),
      accounts,
    }));

const paidArb = fc.record({
  /** Payments on the 20th of this many months of 2030, from January. */
  months: fc.oneof(fc.constant(12), fc.integer({ min: 1, max: 12 })),
  amount: fc.integer({ min: 105_000, max: 125_000 }),
  /** The balance of 2030-12-31, when there is one. */
  end: fc.oneof(
    { weight: 9, arbitrary: fc.integer({ min: 0, max: 300_000 }) },
    { weight: 3, arbitrary: fc.constant(null) },
    { weight: 2, arbitrary: fc.constant(Number.MAX_SAFE_INTEGER) },
  ),
});
/**
 * A world in which every loan can have an estimate for 2030: a KID of its own, a stored balance at the start of the year,
 * payments in it, and an account that can be read and covers it.
 */
const tidyWorldArb = (minLoans: number): fc.Arbitrary<Generated> =>
  fc
    .record({
      world: anyWorldArb(minLoans),
      to: fc.constantFrom("2031-01-31", "2033-01-31"),
      paid: fc.array(paidArb, { minLength: 4, maxLength: 4 }),
    })
    .map(({ world, to, paid }) => {
      const each = world.loans.flatMap((doc, i) =>
        paid.slice(i, i + 1).map(({ months, amount, end }) => {
          const kid = `00070${String(i)}`;
          const from = accountOf(world, doc.id as string);
          const records = Array.from({ length: months }, (_, m) => {
            const month = String(m + 1).padStart(2, "0");
            return row(`${kid}-${month}`, `2030-${month}-20`, -amount, `KID ${kid}`, NOBODY);
          });
          return { id: doc.id as string, doc, kid, from, records, end };
        }),
      );
      const other = row("x0", "2028-12-31", -50_000, "GROCERY 1", NOBODY);
      const recordsOf = (account: string): readonly Row[] =>
        each.flatMap(({ from, records }) => (from === account ? records : []));
      return {
        ...world,
        loans: each.map(({ doc, from, kid }) => ({
          ...doc,
          detection: { from_account: from, kid },
        })),
        balances: Object.fromEntries(
          each.map(({ id, end }): [string, Balances] => {
            const last = end === null ? [] : [["2030-12-31", end] as const];
            return [id, { entries: [["2030-01-01", 1_200_000], ...last], state: "usable" }];
          }),
        ),
        accounts: Object.fromEntries(
          each.map(({ from }) => [from, { to, records: [other, ...recordsOf(from)] }]),
        ),
      };
    });

export const worldArb = (minLoans: number): fc.Arbitrary<Generated> =>
  fc.oneof(
    { weight: 3, arbitrary: anyWorldArb(minLoans) },
    { weight: 1, arbitrary: tidyWorldArb(minLoans) },
  );

export const idsOf = ({ loans }: Generated): string[] => loans.map(({ id }) => id as string);
const accountOf = ({ loans }: Generated, id: string): string => {
  const found = loans.find((l) => l.id === id);
  return (found?.detection as JsonObject).from_account as string;
};

/** A year, and a group of `min` to all of the loans in any order. */
export const commandArb = (
  world: fc.Arbitrary<Generated>,
  min = 1,
): fc.Arbitrary<{
  readonly world: Generated;
  readonly year: string;
  readonly group: readonly string[];
}> =>
  world.chain((w) =>
    fc.record({
      world: fc.constant(w),
      // More often the year in which most records are.
      year: fc.constantFrom(...YEARS, "2030", "2030", "2030"),
      group: fc.shuffledSubarray(idsOf(w), { minLength: min }),
    }),
  );

/** Other stored data for every loan but this one and for every account but its own. The config and the facts stay. */
export const othersChangedArb = (world: Generated, id: string): fc.Arbitrary<Generated> =>
  fc.tuple(accountsArb, fourBalancesArb).map(([accounts, balances]) => {
    const own = accountOf(world, id);
    const kept = world.accounts[own];
    const others = Object.entries(accounts).filter(([account]) => account !== own);
    return {
      ...world,
      accounts: Object.fromEntries(kept === undefined ? others : [...others, [own, kept] as const]),
      balances: Object.fromEntries(
        idsOf(world).map((other, i) => [
          other,
          (other === id ? world.balances[id] : balances[i]) ?? { entries: [], state: "usable" },
        ]),
      ),
    };
  });

/** The world with other records in every account. */
export const withRecords = (
  world: Generated,
  change: (rows: readonly Row[]) => readonly Row[],
): Generated => ({
  ...world,
  accounts: Object.fromEntries(
    Object.entries(world.accounts).map(([id, account]) => [
      id,
      { ...account, records: change(account.records ?? []) },
    ]),
  ),
});

/** Puts the world in a real store. */
export async function buildGenerated(world: Generated): Promise<Setup> {
  const { loans, facts, balances, accounts } = world;
  const entries: Entries = Object.fromEntries(
    Object.entries(balances).map(([id, b]) => [id, b.entries]),
  );
  const setup = await build({ loans, facts, balances: entries, accounts });
  for (const [id, { state }] of Object.entries(balances)) {
    if (state === "invalid") await storeInvalidBalance(setup, id);
    if (state === "damaged") damage(setup, id);
  }
  return setup;
}

/** The refusal of the first loan of the group whose stored balances cannot be read, or null. */
export function refusalOf({ balances }: Generated, group: readonly string[]): string | null {
  const id = group.find((one) => balances[one]?.state !== "usable");
  if (id === undefined) return null;
  const reason = balances[id]?.state === "damaged" ? "storage" : "stored-invalid";
  return `${id}: the stored balances cannot be read: ${reason}`;
}

// ---- Generated answers ----

/** The answers to one question. */
export type Typed = {
  readonly answers: readonly (string | null)[];
  /** How many of them are not usable. */
  readonly unusable: number;
  /** The figure in øre, null for an empty answer, or `ends` when the answers end the command. */
  readonly figure: bigint | null | "ends";
};
const unusableArb = (min: number, max: number): fc.Arbitrary<string[]> =>
  fc.array(fc.constantFrom("1.234", "-100", "kr 100", "1,5", "x"), {
    minLength: min,
    maxLength: max,
  });
/** From 0 to 10¹² øre, with a comma or a point, and whole kroner also without øre. */
const usableArb = fc
  .tuple(
    fc.oneof(
      { weight: 6, arbitrary: fc.integer({ min: 0, max: 1_000_000_000_000 }) },
      { weight: 3, arbitrary: fc.integer({ min: 0, max: 2_000_000 }) },
      fc.constantFrom(0, 1_000_000_000_000),
    ),
    fc.constantFrom(",", "."),
  )
  .map(([ore, point]) => {
    const [kroner, rest] = [String(Math.trunc(ore / 100)), String(ore % 100).padStart(2, "0")];
    const text = rest === "00" && point === "," ? kroner : `${kroner}${point}${rest}`;
    return { text, figure: BigInt(ore) };
  });
const emptyArb = fc.constantFrom("", "  ").map((text) => ({ text, figure: null }));
/** Answers that give a figure or an empty answer, after at most two that are not usable. */
export const givenArb: fc.Arbitrary<Typed> = fc
  .tuple(unusableArb(0, 2), fc.oneof({ weight: 3, arbitrary: usableArb }, emptyArb))
  .map(([bad, { text, figure }]) => ({ answers: [...bad, text], unusable: bad.length, figure }));
const endingArb: fc.Arbitrary<Typed> = fc.oneof(
  unusableArb(3, 3).map((bad) => ({ answers: bad, unusable: 3, figure: "ends" as const })),
  unusableArb(0, 2).map((bad) => ({
    answers: [...bad, null],
    unusable: bad.length,
    figure: "ends" as const,
  })),
);
export const typedArb = fc.oneof({ weight: 12, arbitrary: givenArb }, endingArb);

// ---- The lines read back ----

const KR = String.raw`(-?\d+\.\d{2}) kr`;
const DAY = String.raw`\d{4}-\d{2}-\d{2}`;
/** Every line of a loan, without its id at the start, in the order in which they come. */
const LINES = {
  entered: new RegExp(
    `^debt ${KR}, balance on ${DAY}, later records up to 31 December (?:\\d+|unknown)$`,
  ),
  "no-balance": /^debt unknown, no-balance$/,
  "payment-after": new RegExp(`^debt unknown, payment-after, newest balance ${KR} on ${DAY}$`),
  estimated: new RegExp(`^estimated interest ${KR}, fees not in it ${KR}, gaps (\\d+)$`),
  "no-estimate": /^interest unknown, no-estimate, gaps (\d+)$/,
  "not-imported": /^interest unknown, not imported$/,
  "not-readable": /^error, interest unknown, not readable$/,
  "not-covered": new RegExp(
    `^gap, (?:records from ${DAY} to ${DAY}|no booked record), needed from ${DAY} to ${DAY}$`,
  ),
  missing: new RegExp(`^gap, no payment for ${DAY}(?:, ${DAY})*$`),
  unclear: /^gap, unclear records [1-9]\d*$/,
  undivided: new RegExp(`^gap, payments without an estimate ${KR}$`),
  returned: new RegExp(`^gap, returned ${KR}$`),
  "config rate": /^rate \d+(?:\.\d+)? %, config$/,
  "fact rate": /^rate \d+(?:\.\d+)? %, fact example\.[a-z0-9_.]+ \[[VLU?]\]$/,
} as const;
export type Kind = keyof typeof LINES;
export const KINDS = Object.keys(LINES) as Kind[];
const DEBTS: readonly Kind[] = ["entered", "no-balance", "payment-after"];
const INTERESTS: readonly Kind[] = ["estimated", "no-estimate", "not-imported", "not-readable"];
const GAPS: readonly Kind[] = ["not-covered", "missing", "unclear", "undivided", "returned"];
const RATES: readonly Kind[] = ["config rate", "fact rate"];

type Line = { readonly kind: Kind; readonly text: string; readonly parts: readonly string[] };
export type Block = {
  readonly id: string;
  readonly kinds: readonly Kind[];
  readonly lines: readonly string[];
  /** The debt and the estimated interest in øre; null when unknown. */
  readonly debt: bigint | null;
  readonly interest: bigint | null;
  readonly gaps: number;
};
export type Compared = {
  readonly app: bigint | null;
  readonly withGaps: boolean;
  readonly figure: bigint | null;
  readonly difference: bigint | null;
};
export type Shown = {
  readonly blocks: readonly Block[];
  readonly debt: Compared;
  readonly interest: Compared;
};

const ore = (text: string | undefined): bigint => {
  const parsed = parseMoney(text ?? "");
  if (!parsed.ok) throw new Error(`test: not an amount: ${String(text)}`);
  return BigInt(parsed.value);
};
const oreOrNull = (text: string | undefined): bigint | null =>
  text === undefined ? null : ore(text);

function lineOf(id: string, text: string): Line {
  const rest = text.slice(id.length + 2);
  const kinds = KINDS.filter((kind) => LINES[kind].test(rest));
  const [kind] = kinds;
  if (kind === undefined || kinds.length > 1) throw new Error(`test: not one form: ${text}`);
  return { kind, text, parts: LINES[kind].exec(rest)?.slice(1) ?? [] };
}

/** The lines of one loan: exactly one for the debt, one for the interest, as many gaps as it says, and then the rates. */
function blockOf(id: string, texts: readonly string[]): Block {
  const lines = texts.map((text) => lineOf(id, text));
  const [debt, interest, ...rest] = lines;
  if (debt === undefined || interest === undefined) throw new Error(`test: no two lines: ${id}`);
  expect(DEBTS).toContain(debt.kind);
  expect(INTERESTS).toContain(interest.kind);
  const count = GAPS.filter((kind) => rest.some((line) => line.kind === kind)).length;
  // Each kind of gap at most once and in the order of the table, and then only rates, of an estimate.
  const expected = [
    ...GAPS.filter((kind) => rest.some((line) => line.kind === kind)),
    ...rest.slice(count).map(({ kind }) => kind),
  ];
  expect(rest.map(({ kind }) => kind)).toEqual(expected);
  for (const { kind } of rest.slice(count)) expect(RATES).toContain(kind);
  if (interest.kind !== "estimated") expect(rest).toHaveLength(count);
  const gaps = interest.kind === "estimated" ? interest.parts[2] : interest.parts[0];
  expect(Number(gaps ?? 0)).toBe(texts.filter((text) => text.startsWith(`${id}: gap, `)).length);
  return {
    id,
    kinds: lines.map(({ kind }) => kind),
    lines: texts,
    debt: debt.kind === "entered" ? ore(debt.parts[0]) : null,
    interest: interest.kind === "estimated" ? ore(interest.parts[0]) : null,
    gaps: count,
  };
}

const REST = `, tax return (?:${KR}|not given), (?:app minus tax return ${KR}|no difference)$`;
const comparedIn = (line: string, start: string): Compared => {
  const found = new RegExp(`^${start}${REST}`).exec(line);
  if (found === null) throw new Error(`test: no comparison: ${line}`);
  const [, app, gaps, figure, difference] = found;
  return {
    app: oreOrNull(app),
    withGaps: gaps !== undefined && gaps !== "",
    figure: oreOrNull(figure),
    difference: oreOrNull(difference),
  };
};

/** Reads the whole result: the line of the group, the lines of each loan in this order, and the two comparisons. */
export function read(out: readonly string[], year: string, group: readonly string[]): Shown {
  expect(out[0]).toBe(`year ${year}: ${group.join(", ")}, amounts of whole loans`);
  const lines = out.slice(1, -2);
  const blocks = group.map((id) =>
    blockOf(
      id,
      lines.filter((line) => line.startsWith(`${id}: `)),
    ),
  );
  expect(lines).toEqual(blocks.flatMap((block) => block.lines));
  const [debt = "", interest = ""] = out.slice(-2);
  return {
    blocks,
    debt: comparedIn(debt, `year ${year}: debt (?:${KR}()|unknown)`),
    interest: comparedIn(
      interest,
      `year ${year}: (?:estimated interest ${KR}( with gaps)?|interest unknown)`,
    ),
  };
}

export const outOfRange = (year: string): readonly string[] => [
  `year ${year}: error, out-of-range`,
];

/** Counts what the generated worlds had, so that no kind is left out. */
export const counter = () => {
  const seen = new Map<string, number>();
  return {
    add: (what: string): void => {
      seen.set(what, (seen.get(what) ?? 0) + 1);
    },
    expectAll: (...all: readonly string[]): void => {
      for (const what of all) expect(seen.get(what) ?? 0, what).toBeGreaterThan(0);
    },
  };
};
