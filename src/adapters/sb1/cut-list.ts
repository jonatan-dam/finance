// When a list of transactions is whole (SPEC.md § Cut lists, What "shown" means and Assessment). The reader and the
// parser both use these functions, so that they cannot disagree. Pure; whatever is unclear counts as not whole.

import { hasErrors } from "./accounts-answer.js";
import { dayOf, daysFrom } from "./day.js";
import { get } from "./json.js";

/** A list is close when its last day is at most this many days after its first. A rule of the SPEC, not a fact. */
const CLOSE_DAYS = 2;

/** The items of an answer that can be judged: null without a list `transactions`, and for an answer with errors. */
export function itemsToJudge(answer: unknown): readonly unknown[] | null {
  const list = get(answer, "transactions");
  return Array.isArray(list) && !hasErrors(answer) ? (list as readonly unknown[]) : null;
}

/** Whether all items lie so near each other that dividing the window could not help. */
function isClose(items: readonly unknown[]): boolean {
  let first: string | null = null;
  let last: string | null = null;
  for (const item of items) {
    const day = dayOf(get(item, "date"));
    if (day === null) return false;
    // Compared as texts: `YYYY-MM-DD` sorts by day. The order of the items is not assumed.
    if (first === null || day < first) first = day;
    if (last === null || day > last) last = day;
  }
  if (first === null || last === null) return false;
  const latest = daysFrom(first, CLOSE_DAYS);
  return latest !== null && last <= latest;
}

/**
 * Whether the list was shown to be whole. `longer` is the number of items in the answer for the longer period, and
 * `others` the highest number in an answer for another account; null when there is none.
 */
export function isWhole(
  items: readonly unknown[],
  longer: number | null,
  others: number | null,
): boolean {
  if (items.length < Math.max(1, longer ?? 0)) return true;
  return others !== null && items.length < others && isClose(items);
}
