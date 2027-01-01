// Shared helpers for the tests of cut lists (src/adapters/sb1/sb1.cut-lists.*.test.ts, T201): a fake server with a
// limit, a history, an order in which it cuts, and changes between requests (SPEC.md § Acceptance criteria of cut
// lists). Everything is synthetic. Test code only; nothing here is implementation.
import { item, type Members, parsed, parseText } from "./sb1-parse.js";
import { reply, type Reply } from "./sb1.js";
import {
  type Answering,
  fetchAccount,
  type FetchRequest,
  type ReaderHarness,
  requestsOf,
  valueOf,
} from "./sb1-reader.js";

/** One transaction of the fake server. Each has another amount, so that it can be found again in a batch. */
export type FakeItem = {
  /** Whole kroner; the amount of the item is minus this. */
  readonly kroner: number;
  /** The day in Norway, `YYYY-MM-DD`. */
  readonly day: string;
  /** Other members of the item, such as a `bookingStatus` that cannot be read. */
  readonly over?: Members;
};

/** The JSON text of `date`: noon in UTC, which is the same day in Norway. */
export const noonOf = (day: string): string => String(Date.parse(`${day}T12:00:00Z`));

/** The JSON text of an item of the fake server. */
export const textOfItem = ({ kroner, day, over }: FakeItem): string =>
  item({ date: noonOf(day), amount: `-${String(kroner)}.00`, ...over });

/** The body of an answer with these items. */
export const bodyOf = (items: readonly string[], errors?: string): string =>
  `{"transactions":[${items.join(",")}]${errors === undefined ? "" : `,"errors":${errors}`}}`;

/** One item for each of these days, with the amounts 1, 2, 3 and so on. */
export const onDays = (...days: readonly string[]): FakeItem[] =>
  days.map((day, i) => ({ kroner: i + 1, day }));

export type FakeServer = {
  /** The most items in one answer. */
  readonly limit: number;
  /** Every item that the server holds when request `n` arrives, counted from 1. */
  readonly holds: (n: number) => readonly FakeItem[];
  /** The order in which items are kept: the first `limit` of them are given. Without it, the order of `holds`. */
  readonly order?: (items: readonly FakeItem[]) => readonly FakeItem[];
  /** True for a server that gives items of any day. */
  readonly ignoresDays?: boolean;
  /** An answer that takes the place of the list for request `n`, such as a 503. */
  readonly instead?: (n: number) => Reply | undefined;
  /** The JSON text of `errors` in the answer to request `n`. */
  readonly errors?: (n: number) => string | undefined;
};

/** The answers of a fake server for `readerHarness`. */
export function answersOf(server: FakeServer): Answering {
  const { limit, holds, ignoresDays = false } = server;
  const order = server.order ?? ((items: readonly FakeItem[]) => items);
  return (query, n) => {
    const instead = server.instead?.(n);
    if (instead !== undefined) return instead;
    const from = query.get("from") ?? "";
    const to = query.get("to") ?? "";
    const asked = holds(n).filter(({ day }) => ignoresDays || (from <= day && day <= to));
    const given = order(asked).slice(0, limit);
    return reply(200, bodyOf(given.map(textOfItem), server.errors?.(n)));
  };
}

/** `longer` and `others` of a stored text. */
export function numbersOf(page: string): { longer: number | null; others: number | null } {
  const { longer, others } = JSON.parse(page) as { longer: number | null; others: number | null };
  return { longer, others };
}

/** Fetches with the setup, parses what would be stored, and gives what § Synthetic examples of cut lists names. */
export async function fetchAndParse(h: ReaderHarness, over: Partial<FetchRequest> = {}) {
  const fetched = await fetchAccount(h, over);
  const { pages } = valueOf(fetched.transactions);
  const [page = ""] = pages;
  const { batch, incomplete, skipped } = parsed(parseText(page));
  return {
    page,
    batch,
    incomplete,
    skipped,
    longer: numbersOf(page).longer,
    requests: requestsOf(fetched),
    /** The amounts of the batch in whole kroner, as `FakeItem.kroner`. */
    kroner: batch.transactions.map(({ amount }) => 0 - amount / 100),
  };
}
