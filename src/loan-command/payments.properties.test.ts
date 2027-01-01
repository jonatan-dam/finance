// T164 loan command, `payments`: property tests of the T152 invariants (src/loan-command/SPEC.md § Invariants, "For
// `payments`"; criterion LY12). Generated: a config of 0 to 4 loans on 1 to 3 accounts, 0 to 20 records for each account,
// import states, stored balances and facts. After every run `pay` checks that no row of the store has changed, that the store
// file is closed, and that `ask`, `now` and `stopped` were not called.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  damage,
  type Entries,
  FACTS,
  factRate,
  loan,
  rateFact,
} from "../../tests/helpers/loan-command.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  type Account,
  type Accounts,
  ALL,
  build,
  type Fields,
  pay,
  PLAIN,
  type Row,
  storeInvalidBalance,
} from "../../tests/helpers/loan-payments.js";
import { parseMoney } from "../core/index.js";

afterEach(removeTempDirs);

const LIMIT = { timeout: 120_000 };
const RUNS = { numRuns: 100, seed: 164 };

// ---- Generators ----

/** Ids with digits too: plain `payments` has no digit outside them but for the numbers. */
const IDS = ["loan-a", "loan-2", "l3", "loan-2030-01-31"] as const;
const ACCOUNTS = ["acc-001", "acc-002", "acc-003"] as const;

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
const loanArb = fc.record({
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
});
const loanFrom = (id: string, l: typeof loanArb extends fc.Arbitrary<infer T> ? T : never) => {
  const { fixed, rate, start, payment_day, fees_per_payment_ore, accountId, matchers } = l;
  const doc: JsonObject = loan(id, {
    rate,
    payment_day,
    fees_per_payment_ore,
    detection: { from_account: accountId, ...matchers },
  });
  if (!fixed) return { ...doc, start_date: start };
  const ofTerm = ["principal_ore", "term_months", "start_date"];
  const rest = Object.fromEntries(Object.entries(doc).filter(([key]) => !ofTerm.includes(key)));
  return { ...rest, amortisation: "annuity", monthly_payment_ore: 112_000 };
};

/** The largest amount of a stored record. */
const LARGEST = 4_503_599_627_370_495;
const amountArb = fc.oneof(
  { weight: 12, arbitrary: fc.integer({ min: -130_000, max: -1 }) },
  { weight: 3, arbitrary: fc.integer({ min: 1, max: 60_000 }) },
  { weight: 1, arbitrary: fc.constantFrom(0, -LARGEST, LARGEST) },
);
const number = fc.constantFrom("00000000001", "00000000001", "00000000002", null);
const name = fc.constantFrom("Lender One AS", "Lender Two AS", null, null);
const fieldsArb: fc.Arbitrary<Fields> = fc.record({
  creditor_account: number,
  creditor_name: name,
  debtor_account: number,
  debtor_name: name,
});
const recordsArb: fc.Arbitrary<readonly Row[]> = fc
  .array(
    fc.record({
      day: dayArb("2029-11-15", "2031-04-30"),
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
    to: dayArb("2029-11-01", "2031-06-30"),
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
const balancesArb: fc.Arbitrary<Balances> = fc.record({
  entries: fc.array(
    fc.tuple(
      dayArb("2029-11-01", "2031-01-31"),
      fc.oneof(
        { weight: 6, arbitrary: fc.integer({ min: 100_000, max: 1_300_000 }) },
        fc.constantFrom(0, Number.MAX_SAFE_INTEGER),
      ),
    ),
    { maxLength: 3 },
  ),
  state: fc.oneof(
    { weight: 12, arbitrary: fc.constant("usable" as const) },
    fc.constantFrom("invalid" as const, "damaged" as const),
  ),
});

type Generated = {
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
const worldArb = (minLoans: number): fc.Arbitrary<Generated> =>
  fc
    .record({
      ids: fc.shuffledSubarray([...IDS], { minLength: minLoans, maxLength: 4 }),
      loans: fc.array(loanArb, { minLength: 4, maxLength: 4 }),
      balances: fc.array(balancesArb, { minLength: 4, maxLength: 4 }),
      known: fc.boolean(),
      accounts: accountsArb,
    })
    .map(({ ids, loans, balances, known, accounts }) => ({
      loans: ids.flatMap((id, i) => loans.slice(i, i + 1).map((l) => loanFrom(id, l))),
      facts: [
        ...(known ? FACTS : FACTS.slice(0, 1)),
        rateFact("example.full.p1", "2029-01-01", "2031-12-31", { value: "5.25" }),
      ],
      balances: Object.fromEntries(
        ids.flatMap((id, i) => balances.slice(i, i + 1).map((b) => [id, b] as const)),
      ),
      accounts,
    }));

/** Puts the world in a real store and runs both forms. */
async function runBoth({ loans, facts, balances, accounts }: Generated) {
  const entries: Entries = Object.fromEntries(
    Object.entries(balances).map(([id, b]) => [id, b.entries]),
  );
  const setup = await build({ loans, facts, balances: entries, accounts });
  for (const [id, b] of Object.entries(balances)) {
    if (b.state === "invalid") await storeInvalidBalance(setup, id);
    if (b.state === "damaged" && b.entries.length > 0) damage(setup, id);
  }
  return { plain: await pay(setup, PLAIN), all: await pay(setup, ALL) };
}

// ---- The lines read back ----

const KR = String.raw`(-?\d+\.\d{2}) kr`;
const DAY = String.raw`\d{4}-\d{2}-\d{2}`;
const COUNT = String.raw`(\d+|unknown)`;
const MATCHER = "(?:payee_account|kid|payee_name_contains)";
const PARTS = `fee ${KR}, interest ${KR}, principal ${KR}`;
/** Every line that `payments` can print, without the id of its loan at the start. */
const LINES = {
  unknown: /^payments unknown, not imported$/,
  error:
    /^error, (?:payments unknown, (?:storage|stored-invalid)|balances, (?:storage|stored-invalid)|out-of-range)$/,
  loan: new RegExp(
    `^payments (\\d+), returns (\\d+), unclear (\\d+), missing ${COUNT}(?:, records from ${DAY} to ${DAY}|, no booked record up to ${DAY})?$`,
  ),
  year: new RegExp(
    `^year (\\d{4})(?: \\(in part\\))?, paid ${KR}, without estimate ${KR}, returned ${KR}, unclear (\\d+), missing ${COUNT}, estimate: ${PARTS}$`,
  ),
  estimated: new RegExp(
    `^payment ${KR} on ${DAY}, due ${DAY}, estimate from the balance on ${DAY}: ${PARTS}$`,
  ),
  notDivided: new RegExp(
    `^payment ${KR} on ${DAY}, due ${DAY}, no estimate, (?:no-balance|no-rate|after-return|above-balance)$`,
  ),
  return: new RegExp(`^return ${KR} on ${DAY}$`),
  missing: new RegExp(`^no payment for ${DAY}$`),
  unclear: new RegExp(
    `^unclear (\\d+), (?:every rule fits|${MATCHER}(?: and ${MATCHER})? not found)(?:, also [a-z0-9-]+)*$`,
  ),
  record: new RegExp(`^unclear (?:payment|return) ${KR} on ${DAY}$`),
} as const;
type Kind = keyof typeof LINES;
const KINDS = Object.keys(LINES) as Kind[];
/** The lines that a loan starts with, and those that plain `payments` can have. */
const FIRST: readonly Kind[] = ["unknown", "error", "loan"];
const IN_PLAIN: readonly Kind[] = [...FIRST, "unclear"];

type Line = {
  readonly kind: Kind;
  readonly text: string;
  /** What the groups of the expression took, in order. */
  readonly parts: readonly string[];
};
type Block = { readonly id: string; readonly lines: readonly Line[] };

/** The lines of each loan. Fails when a line has no form of the SPEC, or when the lines of a loan do not stand together. */
function blocksOf(out: readonly string[]): Block[] {
  const blocks: { id: string; lines: Line[] }[] = [];
  for (const text of out) {
    const at = text.indexOf(": ");
    const [id, rest] = [text.slice(0, at), text.slice(at + 2)];
    const kinds = KINDS.filter((kind) => LINES[kind].test(rest));
    const [kind] = kinds;
    if (kind === undefined || kinds.length > 1) throw new Error(`test: not one form: ${text}`);
    const parts = LINES[kind].exec(rest)?.slice(1) ?? [];
    if (FIRST.includes(kind)) blocks.push({ id, lines: [] });
    const block = blocks.at(-1);
    if (block?.id !== id) throw new Error(`test: not with the lines of its loan: ${text}`);
    block.lines.push({ kind, text, parts });
  }
  return blocks;
}

const ore = (text: string | undefined): bigint => {
  const parsed = parseMoney(text ?? "");
  if (!parsed.ok) throw new Error(`test: not an amount: ${String(text)}`);
  return BigInt(parsed.value);
};
const sum = (values: readonly bigint[]): bigint => values.reduce((a, b) => a + b, 0n);
const total = (values: readonly (string | undefined)[]): number =>
  values.reduce((n, text) => n + Number(text), 0);

const linesIn = ({ lines }: Block, ...kinds: readonly Kind[]): Line[] =>
  lines.filter(({ kind }) => kinds.includes(kind));

/** The invariants about the numbers and the amounts of one loan with numbers, with `--show-amounts`. */
function expectSumsHold(block: Block): void {
  const [first] = linesIn(block, "loan");
  const [payments, returns, unclear, missing] = first?.parts ?? [];
  const paid = linesIn(block, "estimated", "notDivided");
  const returned = linesIn(block, "return");
  const years = linesIn(block, "year");
  expect(payments).toBe(String(paid.length));
  expect(returns).toBe(String(returned.length));
  expect(missing === "unknown" ? 0 : Number(missing)).toBe(linesIn(block, "missing").length);
  const groups = linesIn(block, "unclear");
  expect(Number(unclear)).toBe(total(groups.map(({ parts }) => parts[0])));
  expect(Number(unclear)).toBe(linesIn(block, "record").length);

  // Over the year lines: [year, paid, without estimate, returned, unclear, missing, fee, interest, principal].
  expect(total(years.map(({ parts }) => parts[4]))).toBe(Number(unclear));
  const missed = years.map(({ parts }) => parts[5]);
  if (missing === "unknown") expect(missed).toEqual(years.map(() => "unknown"));
  else expect(total(missed)).toBe(Number(missing));
  const ofYears = (at: number): bigint => sum(years.map(({ parts }) => ore(parts[at])));
  expect(ofYears(1)).toBe(sum(paid.map(({ parts }) => ore(parts[0]))));
  expect(ofYears(3)).toBe(sum(returned.map(({ parts }) => ore(parts[0]))));
  for (const { parts } of years)
    expect(ore(parts[1])).toBe(sum([parts[2], ...parts.slice(6)].map(ore)));
  const names = years.map(({ parts }) => parts[0] ?? "");
  expect(names).toEqual([...new Set(names)].sort());

  for (const { parts } of linesIn(block, "estimated"))
    expect(ore(parts[0])).toBe(sum(parts.slice(1).map(ore)));
}

/** Counts what the generated worlds had, so that no kind is left out. */
const counter = () => {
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

describe("LY12 invariants of `payments`", () => {
  it(
    "the code, one block of lines for each loan, the two forms next to each other, and the sums of each loan",
    LIMIT,
    async () => {
      const seen = counter();
      const worlds = fc.oneof(
        { weight: 1, arbitrary: worldArb(0) },
        { weight: 5, arbitrary: worldArb(2) },
      );
      await fc.assert(
        fc.asyncProperty(worlds, async (world) => {
          const { plain, all } = await runBoth(world);
          expect([plain.err, all.err]).toEqual([[], []]);
          expect(all.code).toBe(plain.code);
          expect(plain.code).toBe(plain.out.some((line) => line.includes(": error, ")) ? 2 : 0);
          seen.add(`code ${String(plain.code)}`);
          if (world.loans.length === 0) {
            seen.add("no loan");
            const line = ["no loan is configured"];
            expect([plain.out, all.out]).toEqual([line, line]);
            return;
          }
          const ids = world.loans.map(({ id }) => id as string);
          const [short, long] = [blocksOf(plain.out), blocksOf(all.out)];
          expect(short.map(({ id }) => id)).toEqual(ids);
          expect(long.map(({ id }) => id)).toEqual(ids);

          // Plain `payments` is in the output with the option: each line unchanged, or the loan line as the beginning.
          const kept = long.flatMap((block) => linesIn(block, ...IN_PLAIN));
          expect(kept).toHaveLength(plain.out.length);
          for (const [i, { kind, text }] of kept.entries()) {
            const line = plain.out[i] ?? "";
            if (kind === "loan") expect(text.startsWith(`${line}, `), text).toBe(true);
            else expect(text).toBe(line);
          }

          for (const line of plain.out) {
            // The longest id first, because one can be a part of another.
            const byLength = [...IDS].sort((a, b) => b.length - a.length);
            const rest = byLength.reduce((text, id) => text.replaceAll(id, ""), line);
            expect(rest.replace(/\b(payments|returns|unclear|missing) \d+/g, "$1")).not.toMatch(
              /\d/,
            );
          }

          for (const block of long) {
            for (const { kind, text } of block.lines) {
              seen.add(kind);
              const word = /\b(?:fee|interest|principal)\b/.exec(text)?.index;
              if (word !== undefined) expect(text.slice(0, word)).toContain("estimate");
            }
            const [first] = block.lines;
            if (first?.kind === "loan") {
              if (first.parts[3] === "unknown") seen.add("missing unknown");
              expectSumsHold(block);
            } else expect(block.lines).toHaveLength(1);
          }
        }),
        RUNS,
      );
      seen.expectAll("no loan", "code 0", "code 2", "missing unknown", ...KINDS);
    },
  );

  it("a loan whose account was not imported or cannot be read has no number", LIMIT, async () => {
    const seen = counter();
    await fc.assert(
      fc.asyncProperty(worldArb(1), async (world) => {
        const { plain, all } = await runBoth(world);
        for (const [i, { detection }] of world.loans.entries()) {
          const account = world.accounts[(detection as JsonObject).from_account as string];
          const state =
            account === undefined || (account.to === null && account.spoiled === undefined)
              ? "not imported"
              : account.spoiled === undefined
                ? "read"
                : "not readable";
          seen.add(state);
          for (const { out } of [plain, all]) {
            const block = blocksOf(out)[i];
            const text = block?.lines.map((line) => line.text.slice(block.id.length)) ?? [];
            const damaged = account?.spoiled === "record-damaged" ? "storage" : "stored-invalid";
            if (state === "not imported")
              expect(text).toEqual([": payments unknown, not imported"]);
            else if (state === "not readable")
              expect(text).toEqual([`: error, payments unknown, ${damaged}`]);
            else expect(text[0]).not.toContain("payments unknown");
          }
        }
      }),
      { ...RUNS, numRuns: 60 },
    );
    seen.expectAll("not imported", "not readable", "read");
  });

  it(
    "changing the stored data of one account changes no line of a loan of another account",
    LIMIT,
    async () => {
      const seen = counter();
      await fc.assert(
        fc.asyncProperty(
          worldArb(2),
          fc.constantFrom(...ACCOUNTS),
          accountArb,
          async (world, changed, other) => {
            const others = Object.entries(world.accounts).filter(([id]) => id !== changed);
            const accounts = Object.fromEntries(
              other === null ? others : [...others, [changed, other] as const],
            );
            const before = await runBoth(world);
            const after = await runBoth({ ...world, accounts });
            for (const form of ["plain", "all"] as const) {
              const [was, is] = [blocksOf(before[form].out), blocksOf(after[form].out)];
              for (const [i, { detection }] of world.loans.entries()) {
                if ((detection as JsonObject).from_account !== changed) {
                  seen.add("other account");
                  expect(is[i]).toEqual(was[i]);
                } else if (JSON.stringify(is[i]) !== JSON.stringify(was[i])) seen.add("changed");
              }
            }
          },
        ),
        { ...RUNS, numRuns: 50 },
      );
      seen.expectAll("other account", "changed");
    },
  );

  it("the order in which the records were stored changes no line", LIMIT, async () => {
    const seen = counter();
    await fc.assert(
      fc.asyncProperty(worldArb(1), fc.infiniteStream(fc.nat()), async (world, keys) => {
        /** The world with other records in every account. */
        const withRecords = (change: (rows: readonly Row[]) => readonly Row[]): Generated => ({
          ...world,
          accounts: Object.fromEntries(
            Object.entries(world.accounts).map(([id, account]) => [
              id,
              { ...account, records: change(account.records ?? []) },
            ]),
          ),
        });
        const shuffled = (rows: readonly Row[]): readonly Row[] => {
          const records = rows
            .map((r) => ({ r, key: keys.next().value as number }))
            .sort((a, b) => a.key - b.key)
            .map(({ r }) => r);
          if (records.some((r, i) => r !== rows[i])) seen.add("another order");
          return records;
        };
        const before = await runBoth(world);
        const after = await runBoth(withRecords(shuffled));
        expect([after.plain, after.all]).toEqual([before.plain, before.all]);

        // The store gives the records by id, so here the ids follow the order too. Each day has one record: of two on a
        // day, the id says which one comes first.
        const oneADay = (rows: readonly Row[]): readonly Row[] =>
          rows.filter((r, i) => rows.findIndex(({ day }) => day === r.day) === i);
        const single = await runBoth(withRecords(oneADay));
        const renamed = await runBoth(
          withRecords((rows) =>
            shuffled(oneADay(rows)).map((r, i) => ({ ...r, id: `n${String(i).padStart(2, "0")}` })),
          ),
        );
        expect([renamed.plain, renamed.all]).toEqual([single.plain, single.all]);
        if (single.all.out.some((line) => line.includes(", records from "))) seen.add("covered");
      }),
      { ...RUNS, numRuns: 50 },
    );
    seen.expectAll("another order", "covered");
  });
});
