// What is stored already for a row of a file (SPEC.md § Which fund a row means and § Entries that are stored already,
// T140). What counts comes only from the result of `readInvestments`; the documents tell what was there before.
import type { IsoDate, Money } from "../core/index.js";
import type { MovementRow, OpeningRow, ValueRow } from "./file-row.js";
import { normaliseText } from "./rules.js";
import type { InvestmentDocument, Investments, MovementType } from "./types.js";

/** The fund that a name means: a stored one, a new one (null), or the rule that the row breaks. */
export type NamedFund =
  | { readonly ok: true; readonly fundId: string | null }
  | { readonly ok: false; readonly rule: "ambiguous-fund" | "former-fund" };

export type StoredEntries = {
  /** `name` is a name after the text rule. */
  readonly fundNamed: (name: string) => NamedFund;
  readonly entryState: (
    fundId: string,
    row: OpeningRow | ValueRow,
  ) => "stored" | "corrected" | "differs" | "new";
  /** `earlier` is the number of earlier rows in the file with the same content. */
  readonly movementState: (
    fundId: string,
    row: MovementRow,
    earlier: number,
  ) => "stored" | "corrected" | "new";
  /** Every id that a document has, as a `fundId` or as a `movementId`. */
  readonly ids: ReadonlySet<string>;
};

// ---- Keys and contents as texts. Ids, days, types and amounts hold no ";" ----

/** An amount that is not known is a content of its own, and not 0. */
const amountText = (amount: Money | null): string => (amount === null ? "unknown" : String(amount));

const openingKey = (fundId: string): string => `opening;${fundId}`;
const openingContent = (day: IsoDate, paidIn: Money | null): string =>
  `${day};${amountText(paidIn)}`;
const valueKey = (fundId: string, day: IsoDate): string => `value;${fundId};${day}`;

/** The content of a movement, with its fund, as one text. */
export const movementContent = (
  fundId: string,
  type: MovementType,
  day: IsoDate,
  amount: Money,
): string => `${fundId};${type};${day};${amountText(amount)}`;

function addTo(sets: Map<string, Set<string>>, key: string, item: string): void {
  const set = sets.get(key);
  if (set === undefined) sets.set(key, new Set([item]));
  else set.add(item);
}

// ---- What was there before ----

type History = {
  /** Every name that a fund has or had. */
  readonly names: Set<string>;
  readonly ids: Set<string>;
  /** The contents that each opening and value has or had, by key. A withdrawal has none. */
  readonly entries: Map<string, Set<string>>;
  /** The ids of the movements that have or had a content, by content. */
  readonly movementIds: Map<string, Set<string>>;
};

function remember(history: History, document: InvestmentDocument): void {
  switch (document.kind) {
    case "fund":
      history.ids.add(document.fundId);
      if (document.fund !== null) history.names.add(normaliseText(document.fund.name));
      break;
    case "opening": {
      const { fundId, opening } = document;
      if (opening !== null)
        addTo(history.entries, openingKey(fundId), openingContent(opening.day, opening.paidIn));
      break;
    }
    case "movement": {
      const { movementId, movement } = document;
      history.ids.add(movementId);
      if (movement !== null) {
        const { fundId, type, day, amount } = movement;
        addTo(history.movementIds, movementContent(fundId, type, day, amount), movementId);
      }
      break;
    }
    case "value": {
      const { fundId, day, value } = document;
      if (value !== null) addTo(history.entries, valueKey(fundId, day), amountText(value));
      break;
    }
  }
}

function historyOf(documents: readonly InvestmentDocument[]): History {
  const history: History = {
    names: new Set(),
    ids: new Set(),
    entries: new Map(),
    movementIds: new Map(),
  };
  for (const document of documents) remember(history, document);
  return history;
}

// ---- What counts ----

type Counting = {
  /** The ids of the funds with each name. */
  readonly fundIds: Map<string, Set<string>>;
  /** The content of each opening and value, by key. */
  readonly entries: Map<string, string>;
  /** The number of movements with each content. */
  readonly movements: Map<string, number>;
};

function countingEntries(current: Investments): Counting {
  const counting: Counting = { fundIds: new Map(), entries: new Map(), movements: new Map() };
  for (const { fundId, name, opening, movements, values } of current.funds) {
    addTo(counting.fundIds, normaliseText(name), fundId);
    if (opening !== null)
      counting.entries.set(openingKey(fundId), openingContent(opening.day, opening.paidIn));
    for (const { day, value } of values)
      counting.entries.set(valueKey(fundId, day), amountText(value));
    for (const { type, day, amount } of movements) {
      const content = movementContent(fundId, type, day, amount);
      counting.movements.set(content, (counting.movements.get(content) ?? 0) + 1);
    }
  }
  return counting;
}

// ---- Both together ----

/** `current` is what `readInvestments` gave for `documents`. */
export function storedEntries(
  documents: readonly InvestmentDocument[],
  current: Investments,
): StoredEntries {
  const counting = countingEntries(current);
  const history = historyOf(documents);
  return {
    ids: history.ids,
    fundNamed: (name) => {
      const [fundId, ...others] = counting.fundIds.get(name) ?? [];
      if (others.length > 0) return { ok: false, rule: "ambiguous-fund" };
      if (fundId !== undefined) return { ok: true, fundId };
      return history.names.has(name)
        ? { ok: false, rule: "former-fund" }
        : { ok: true, fundId: null };
    },
    entryState: (fundId, row) => {
      const isOpening = row.kind === "opening";
      const key = isOpening ? openingKey(fundId) : valueKey(fundId, row.day);
      const content = isOpening ? openingContent(row.day, row.amount) : amountText(row.amount);
      const counts = counting.entries.get(key);
      if (counts === content) return "stored";
      if (history.entries.get(key)?.has(content) === true) return "corrected";
      return counts === undefined ? "new" : "differs";
    },
    movementState: (fundId, row, earlier) => {
      const content = movementContent(fundId, row.kind, row.day, row.amount);
      if (earlier < (counting.movements.get(content) ?? 0)) return "stored";
      // The ids hold the movements that count too, so their number is that of `stored` and `corrected` together.
      return earlier < (history.movementIds.get(content)?.size ?? 0) ? "corrected" : "new";
    },
  };
}
