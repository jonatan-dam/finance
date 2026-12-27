// The pure comparison of saved balances with booked records (SPEC.md § Balance check, T089). All sums are `bigint`,
// so a partial sum outside the safe range does no harm and the order of the records never decides.
import { type IsoDate, type Money, ore } from "../core/index.js";
import type {
  BalanceCheckInput,
  BalanceCheckRules,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
  BookedAmount,
  SavedBalance,
} from "./types.js";

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** A used balance with the exact sum of the records that count for it. */
export type UsedBalance = { readonly balance: SavedBalance; readonly records: bigint };

/** An open gap, from the day of the used balance before the one that opened it to the day of that one. */
type OpenGap = {
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly difference: bigint;
  /** Index of the used balance that opened the gap. */
  readonly openedBy: number;
};

/** Throws `RangeError` for the faults of SPEC § Wrong input that do not depend on which balances are used. */
export function checkInput({ balances, records, rules }: BalanceCheckInput): void {
  const isNumber = (n: number) => Number.isSafeInteger(n) && n >= 1;
  if (!balances.every(({ number }) => isNumber(number)))
    throw new RangeError("balances: a number is not a safe integer of at least 1");
  if (new Set(balances.map(({ number }) => number)).size !== balances.length)
    throw new RangeError("balances: two balances have the same number");
  if (!records.every(({ number }) => isNumber(number)))
    throw new RangeError("records: a number is not a safe integer of at least 1");
  if (!Number.isSafeInteger(rules.toleranceOre) || rules.toleranceOre < 0)
    throw new RangeError("toleranceOre: not a safe integer of at least 0");
}

/** The value as `Money`; throws `RangeError` outside the safe range, with a message that names only the arguments. */
export function exactMoney(value: bigint, names = "balances and records"): Money {
  if (value < -MAX_SAFE || value > MAX_SAFE)
    throw new RangeError(`${names}: a result is outside the safe integer range`);
  return ore(Number(value));
}

/** The amount of a balance, with the sign turned round for "owed_positive" (SPEC § Gaps). */
export function signedAmount({ amount }: SavedBalance, sign: BalanceCheckRules["sign"]): bigint {
  return sign === "owed_positive" ? -BigInt(amount) : BigInt(amount);
}

type Numbered = { readonly number: number };

export function byNumber<T extends Numbered>(items: readonly T[]): readonly T[] {
  return [...items].sort((a, b) => a.number - b.number);
}

/** The lowest number of a record and the earliest booking date with it; null without records. `sorted` is by number. */
function firstImport(
  sorted: readonly BookedAmount[],
): { readonly number: number; readonly earliest: IsoDate } | null {
  const first = sorted[0];
  if (first === undefined) return null;
  let earliest = first.bookingDate;
  for (const { number, bookingDate } of sorted) {
    if (number !== first.number) break;
    if (bookingDate < earliest) earliest = bookingDate;
  }
  return { number: first.number, earliest };
}

/** The balances that pass the four rules of SPEC § Which balances are used. Both lists are sorted by number. */
export function usedBalances(
  balances: readonly SavedBalance[],
  records: readonly BookedAmount[],
  importedTo: IsoDate | null,
  rules: BalanceCheckRules,
): readonly UsedBalance[] {
  const first = firstImport(records);
  const used: UsedBalance[] = [];
  let next = 0;
  let sum = 0n;
  let latest: IsoDate | null = null;
  for (const balance of balances) {
    for (let r = records[next]; r !== undefined && r.number <= balance.number; r = records[next]) {
      sum += BigInt(r.amount);
      if (latest === null || r.bookingDate > latest) latest = r.bookingDate;
      next += 1;
    }
    const { number, day, balanceType, referenceDate } = balance;
    if (balanceType !== rules.balanceType || (rules.from !== null && day < rules.from)) continue;
    if (importedTo === null || day > importedTo) continue;
    if (referenceDate !== null && latest !== null && latest > referenceDate) continue;
    if (first !== null && number < first.number && first.earliest <= day) continue;
    used.push({ balance, records: sum });
  }
  return used;
}

export function within(value: bigint, tolerance: bigint): boolean {
  return value >= -tolerance && value <= tolerance;
}

/**
 * Removes the run of gaps that `step` solves within the tolerance: the one whose last gap is newest, and of those
 * the shortest (SPEC § Gaps, step 3). False when there is none.
 */
function removeSolvedRun(gaps: OpenGap[], step: bigint, tolerance: bigint): boolean {
  for (let last = gaps.length - 1; last >= 0; last -= 1) {
    let rest = step;
    for (let first = last; first >= 0; first -= 1) {
      const gap = gaps[first];
      if (gap === undefined) break;
      rest += gap.difference;
      if (within(rest, tolerance)) {
        gaps.splice(first, last - first + 1);
        return true;
      }
    }
  }
  return false;
}

/** The drift of the newest used balance, and the gaps that are still open (SPEC § Gaps). */
function openGaps(
  used: readonly UsedBalance[],
  { sign, toleranceOre }: BalanceCheckRules,
): { readonly drift: Money; readonly gaps: readonly OpenGap[] } {
  const tolerance = BigInt(toleranceOre);
  const gaps: OpenGap[] = [];
  let previous: { readonly day: IsoDate; readonly start: bigint } | null = null;
  let newestDrift = exactMoney(0n);
  for (const [index, { balance, records }] of used.entries()) {
    const unexplained = signedAmount(balance, sign) - records;
    // Only these values, the drift and the step must be in the safe range (SPEC § Wrong input).
    exactMoney(records);
    exactMoney(unexplained);
    const { day, start }: { readonly day: IsoDate; readonly start: bigint } = previous ?? {
      day: balance.day,
      start: unexplained,
    };
    const drift = unexplained - start;
    const step = gaps.reduce((rest, { difference }) => rest - difference, drift);
    newestDrift = exactMoney(drift);
    exactMoney(step);
    // For the first balance the step is 0, so it never opens a gap.
    if (!within(step, tolerance) && !removeSolvedRun(gaps, step, tolerance))
      gaps.push({ from: day, to: balance.day, difference: step, openedBy: index });
    previous = { day: balance.day, start };
  }
  return { drift: newestDrift, gaps };
}

function kindOf(gaps: readonly BalanceGap[]): BalanceComparison["kind"] {
  if (gaps.length === 0) return "equal";
  return gaps.some(({ confirmed }) => confirmed) ? "mismatch" : "unconfirmed";
}

/** Compares the saved balances of one account with its booked records. Pure. `RangeError` as in §Wrong input. */
export function compareBalances(input: BalanceCheckInput): BalanceComparison | BalanceUnknown {
  checkInput(input);
  const { importedTo, rules } = input;
  const balances = byNumber(input.balances);
  const used = usedBalances(balances, byNumber(input.records), importedTo, rules);
  const first = used[0]?.balance;
  const newest = used.at(-1)?.balance;
  if (first === undefined || newest === undefined || used.length < 2)
    return { kind: "unknown", reason: "too-few-balances" };

  const { drift, gaps: open } = openGaps(used, rules);
  const gaps = open.map(({ from, to, difference, openedBy }) => ({
    from,
    to,
    difference: exactMoney(difference),
    confirmed: openedBy < used.length - 1,
  }));
  return {
    kind: kindOf(gaps),
    from: first.day,
    to: newest.day,
    compared: used.length,
    newerNotCompared: balances.filter(({ number }) => number > newest.number).length,
    difference: drift,
    gaps,
  };
}
