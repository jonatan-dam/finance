// T146 loan command: property tests of the invariants (src/loan-command/SPEC.md § Invariants; criterion LC12). Those of
// `parseKroner` and `dayIn` are in amount.test.ts and day.test.ts. Generated: a config of 0 to 4 loans, facts, stored
// entries, some of them not usable, and answers. `run` checks the invariants that hold for every command: the code, the
// closed store file, the unchanged entries, the one entry that is added after a `yes`, and what a line on stderr may hold.
import * as fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import { removeTempDirs } from "../../tests/helpers/files.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import type { Json, JsonObject } from "../../tests/helpers/json.js";
// eslint-disable-next-line no-restricted-imports -- shared test helpers, not another src module
import {
  AMOUNTS,
  CONFIRM,
  damage,
  FACTS,
  factRate,
  loan,
  machine,
  rateFact,
  run,
  type Setup,
  storedEntries,
  storeRaw,
} from "../../tests/helpers/loan-command.js";
import { formatConfigIssues, type LoanConfig, loadConfig } from "../config/index.js";
import { parseMoney } from "../core/index.js";
import { type FactIndex, loadFacts } from "../facts/index.js";
import {
  compareLoanBalances,
  type LoanBalance,
  type LoanBalanceComparison,
  readLoanBalances,
} from "../loans/index.js";

afterEach(removeTempDirs);

const LIMIT = { timeout: 120_000 };
const RUNS = { numRuns: 60, seed: 146 };
const MARKER = "answermark-lc12x";
const TODAY = "2030-04-05";

// ---- Generators ----

/** Ids with digits too: plain show holds no digit outside them. */
const IDS = ["loan-a", "loan-2", "l3", "loan-2030-01-31"] as const;

const dayArb = fc
  .integer({ min: Date.parse("2029-12-25"), max: Date.parse("2030-04-10") })
  .map((ms) => new Date(ms).toISOString().slice(0, 10));
const amountArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 1, arbitrary: fc.constantFrom(0, 1, Number.MAX_SAFE_INTEGER) },
  { weight: 5, arbitrary: fc.integer({ min: 900_000, max: 1_300_000 }) },
);
const loanArb: fc.Arbitrary<JsonObject> = fc.record({
  rate: fc.oneof(
    fc.constantFrom("0", "4.5", "12").map((value): JsonObject => ({ source: "config", value })),
    fc
      .constantFrom("example.loan_rate", "example.absent", "example.full")
      .map((prefix) => factRate(prefix).rate as JsonObject),
  ),
  term_months: fc.constantFrom(1, 3, 12),
  payment_day: fc.constantFrom(1, 20, 31),
  balance_tolerance_ore: fc.constantFrom(0, 5_000, 1_000_000),
});

type StoredLoan = {
  readonly entries: readonly (readonly [string, number | null])[];
  /** `invalid`: one more entry that is not valid. `damaged`: the newest entry does not open. */
  readonly state: "usable" | "invalid" | "damaged";
};
const storedArb: fc.Arbitrary<StoredLoan> = fc.record({
  entries: fc.array(fc.tuple(dayArb, fc.option<number>(amountArb, { freq: 6 })), {
    maxLength: 5,
  }),
  state: fc.oneof(
    { weight: 8, arbitrary: fc.constant("usable" as const) },
    { weight: 1, arbitrary: fc.constant("invalid" as const) },
    { weight: 1, arbitrary: fc.constant("damaged" as const) },
  ),
});

type World = {
  readonly loans: readonly JsonObject[];
  readonly stored: Readonly<Record<string, StoredLoan>>;
  readonly facts: readonly JsonObject[];
};
const worldArb = (minLoans: number): fc.Arbitrary<World> =>
  fc
    .record({
      ids: fc.shuffledSubarray([...IDS], { minLength: minLoans, maxLength: 4 }),
      loans: fc.array(loanArb, { minLength: 4, maxLength: 4 }),
      stored: fc.array(storedArb, { minLength: 4, maxLength: 4 }),
      known: fc.boolean(),
    })
    .map(({ ids, loans, stored, known }) => ({
      loans: ids.map((id, i) => loan(id, loans[i])),
      stored: Object.fromEntries(
        ids.map((id, i) => [id, stored[i] ?? { entries: [], state: "usable" as const }]),
      ),
      facts: [
        ...(known ? FACTS : FACTS.slice(0, 1)),
        rateFact("example.full.p1", "2029-01-01", "2030-12-31", { value: "5.25" }),
      ],
    }));

async function build({ loans, stored, facts }: World): Promise<Setup> {
  const setup = await machine({ loans, facts, stored: {} });
  for (const [id, { entries, state }] of Object.entries(stored)) {
    const documents: Json[] = entries.map(([day, balance]) => ({
      version: 1,
      loanId: id,
      day,
      balance,
    }));
    if (state === "invalid") documents.push({ version: 1, loanId: id });
    await storeRaw(setup, id, ...documents);
    if (state === "damaged" && entries.length > 0) damage(setup, id);
  }
  return setup;
}

// ---- What the functions of src/loans give for the same data ----

function read(setup: Setup): { loans: readonly LoanConfig[]; facts: FactIndex } {
  const config = loadConfig(setup.configPath);
  if (!config.ok) throw new Error(`test: ${formatConfigIssues(config.error)}`);
  const facts = loadFacts(setup.factsPath);
  if (!facts.ok) throw new Error("test: the facts are not valid");
  return { loans: config.value.loans, facts: facts.value };
}

/** The balances that count for the loan, from the stored entries; null when they cannot be read. */
function countingOf(setup: Setup, config: LoanConfig): readonly LoanBalance[] | null {
  const own = storedEntries(setup).filter((entry) => entry.startsWith(`${config.id} `));
  try {
    const documents = own.map(
      (entry) => JSON.parse(entry.split(" ").slice(2).join(" ")) as unknown,
    );
    const balances = readLoanBalances(config, documents);
    return balances.ok ? balances.value : null;
  } catch {
    return null; // a blob that does not open
  }
}

type Result = LoanBalanceComparison | { readonly kind: "error" | "none" };
function newestOf(setup: Setup, config: LoanConfig, facts: FactIndex): Result {
  const balances = countingOf(setup, config);
  if (balances === null) return { kind: "error" };
  try {
    return compareLoanBalances(config, balances.slice(-2), facts).at(-1) ?? { kind: "none" };
  } catch (error) {
    if (error instanceof RangeError) return { kind: "error" };
    throw error;
  }
}

/** The øre of the amounts of a line, in order, read back with `parseMoney`. */
const amountsIn = (line: string): number[] =>
  [...line.matchAll(/(\S+) kr\b/g)].map(([, text = ""]) => {
    const parsed = parseMoney(text);
    if (!parsed.ok) throw new Error(`test: not an amount: ${text}`);
    return parsed.value;
  });
const isRate = (line: string): boolean => line.includes(": rate from payment ");

// ---- show ----

describe("invariants of show", () => {
  it(
    "one line per loan in config order; the code is 2 exactly with an error; no digit without the option; amounts read back",
    LIMIT,
    async () => {
      const seen: Record<string, number> = { "no loan": 0 };
      const worlds = fc.oneof(
        { weight: 1, arbitrary: worldArb(0) },
        { weight: 4, arbitrary: worldArb(2) },
      );
      await fc.assert(
        fc.asyncProperty(worlds, async (world) => {
          const setup = await build(world);
          const plain = await run(setup, ["show"]);
          const all = await run(setup, ["show", AMOUNTS]);
          expect(plain.err).toEqual([]);
          expect(all.err).toEqual([]);
          expect(all.code).toBe(plain.code);
          expect(plain.code).toBe(plain.out.some((line) => line.includes(": error, ")) ? 2 : 0);
          const first = all.out.filter((line) => !isRate(line));
          if (world.loans.length === 0) {
            seen["no loan"] = (seen["no loan"] ?? 0) + 1;
            expect([plain.out, all.out]).toEqual([
              ["no loan is configured"],
              ["no loan is configured"],
            ]);
            return;
          }
          const { loans, facts } = read(setup);
          expect(plain.out).toHaveLength(loans.length);
          expect(first).toHaveLength(loans.length);
          for (const [i, config] of loans.entries()) {
            const [short = "", long = ""] = [plain.out[i], first[i]];
            expect(short.startsWith(`${config.id}: `)).toBe(true);
            expect(short.slice(config.id.length)).not.toMatch(/\d/);
            expect(long === short || long.startsWith(`${short}, `)).toBe(true);
            const result = newestOf(setup, config, facts);
            seen[result.kind] = (seen[result.kind] ?? 0) + 1;
            expect(short.includes(": error, ")).toBe(result.kind === "error");
            const expected =
              result.kind === "compared"
                ? [result.balance.balance, result.expected, result.difference]
                : "balance" in result
                  ? [result.balance.balance]
                  : null;
            if (expected !== null) expect(amountsIn(long)).toEqual(expected);
            const rates = all.out.filter((l) => isRate(l) && l.startsWith(`${config.id}: `));
            const steps = result.kind === "compared" ? result.rateSteps : [];
            expect(rates).toHaveLength(steps.length);
            // Directly after the line of their loan.
            const at = all.out.indexOf(long);
            expect(all.out.slice(at + 1, at + 1 + rates.length)).toEqual(rates);
          }
        }),
        RUNS,
      );
      for (const kind of ["no loan", "none", "first", "compared", "no-forecast", "error"])
        expect(seen[kind] ?? 0, kind).toBeGreaterThan(0);
    },
  );
});

// ---- enter and withdraw ----

const dayAnswer = fc.oneof(
  { weight: 5, arbitrary: dayArb },
  { weight: 1, arbitrary: fc.constantFrom("", "10.02.2030", "2030-02-30", MARKER, null) },
);
const amountAnswer = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.constantFrom("0", "10150", "11 000,00", "12000.50", "90071992547409,91"),
  },
  { weight: 1, arbitrary: fc.constantFrom("1.234", "-1", "", MARKER, null) },
);
const lastAnswer = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom("yes", " yes ") },
  { weight: 1, arbitrary: fc.constantFrom("y", "YES", "no", "", MARKER, null) },
);

describe("invariants of enter and withdraw", () => {
  it(
    "what is added is accepted by readLoanBalances and changes the balance of that loan on that day only",
    LIMIT,
    async () => {
      const seen: Record<string, number> = {};
      await fc.assert(
        fc.asyncProperty(
          worldArb(1),
          fc.constantFrom("enter", "withdraw"),
          fc.nat(),
          fc.array(dayAnswer, { minLength: 3, maxLength: 3 }),
          fc.array(amountAnswer, { minLength: 3, maxLength: 3 }),
          lastAnswer,
          fc.nat(),
          async (world, command, pick, days, amounts, last, pickDay) => {
            const setup = await build(world);
            const { loans } = read(setup);
            const config = loans[pick % loans.length];
            if (config === undefined) throw new Error("test: no loan");
            const before = countingOf(setup, config);
            // Mostly a day with a balance, or a withdrawal would seldom come to its end.
            const known = (before ?? []).filter(({ day }) => day <= TODAY);
            if (command === "withdraw" && known.length > 0)
              days = [...days.slice(0, 2), known[pickDay % known.length]?.day ?? null];
            const queues: Record<string, (string | null)[]> = {
              day: [...days],
              amount: [...amounts],
              last: [last],
            };
            const answers = Array.from({ length: 7 }, () => ({ prompt }: { prompt: string }) => {
              const kind =
                prompt === CONFIRM ? "last" : prompt.startsWith("day") ? "day" : "amount";
              const next = queues[kind]?.shift();
              if (next === undefined)
                throw new Error(`test: more than the allowed questions: ${kind}`);
              return next;
            });
            const ran = await run(setup, [command, config.id], { answers, secret: [MARKER] });
            const outcome = `${command} ${String(ran.code)}`;
            seen[outcome] = (seen[outcome] ?? 0) + 1;
            expect(ran.err).not.toContain("unexpected error");
            if (ran.code !== 0) return;
            const [added] = ran.added as { loanId: string; day: string; balance: number | null }[];
            if (added === undefined || before === null) throw new Error("test: nothing was added");
            expect(added.loanId).toBe(config.id);
            expect(added.balance === null).toBe(command === "withdraw");
            const others = before.filter(({ day }) => day !== added.day);
            const now = added.balance === null ? [] : [added];
            const wanted = [
              ...others,
              ...now.map(({ loanId, day, balance }) => ({ loanId, day, balance })),
            ];
            expect(countingOf(setup, config)).toEqual(
              wanted.sort((a, b) => (a.day < b.day ? -1 : 1)),
            );
          },
        ),
        { ...RUNS, numRuns: 120 },
      );
      for (const outcome of [
        "enter 0",
        "enter 1",
        "enter 2",
        "withdraw 0",
        "withdraw 1",
        "withdraw 2",
      ])
        expect(seen[outcome] ?? 0, outcome).toBeGreaterThan(0);
    },
  );
});
