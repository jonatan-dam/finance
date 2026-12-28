// New and stored entries (SPEC.md § Entries, T138).
import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import { compareDays, isDay } from "./dates.js";
import { invalidField, isObject, normaliseText } from "./rules.js";
import type {
  InvestmentDocument,
  InvestmentDraft,
  InvestmentFund,
  InvestmentInputError,
  InvestmentMovement,
  Investments,
} from "./types.js";

type DraftOf<Kind extends InvestmentDraft["kind"]> = Extract<
  InvestmentDraft,
  { readonly kind: Kind }
>;

// ---- What the rules need to know of a document ----

/** The day of an entry, or null when it has none. */
function dayOf(document: InvestmentDocument): IsoDate | null {
  switch (document.kind) {
    case "fund":
      return null;
    case "opening":
      return document.opening?.day ?? null;
    case "movement":
      return document.movement?.day ?? null;
    case "value":
      return document.day;
  }
}

/** The id of the fund that must be there already, or null when none must. */
function neededFund(document: InvestmentDocument): string | null {
  switch (document.kind) {
    case "fund":
      return document.fund === null ? document.fundId : null;
    case "opening":
    case "value":
      return document.fundId;
    case "movement":
      return document.movement?.fundId ?? null;
  }
}

// ---- New entry ----

/** Throws unless the content is null or an object. Fixed message: no value that was entered. */
function checkContent(content: unknown): void {
  if (content !== null && !isObject(content))
    throw new TypeError("the content of the draft is neither null nor an object");
}

/** A new document with exactly the keys of its type. Its values are not checked yet. */
function documentFrom(draft: InvestmentDraft): InvestmentDocument {
  if (!isObject(draft)) throw new TypeError("the draft is not an object");
  switch (draft.kind) {
    case "fund": {
      const { fundId, fund } = draft;
      checkContent(fund);
      const content = fund && { name: normaliseText(fund.name), group: normaliseText(fund.group) };
      return { version: 1, kind: "fund", fundId, fund: content };
    }
    case "opening": {
      const { fundId, opening } = draft;
      checkContent(opening);
      const content = opening && { day: opening.day, paidIn: opening.paidIn };
      return { version: 1, kind: "opening", fundId, opening: content };
    }
    case "movement": {
      const { movementId, movement } = draft;
      checkContent(movement);
      const content = movement && {
        fundId: movement.fundId,
        type: movement.type,
        day: movement.day,
        amount: movement.amount,
      };
      return { version: 1, kind: "movement", movementId, movement: content };
    }
    case "value": {
      const { fundId, day, value } = draft;
      return { version: 1, kind: "value", fundId, day, value };
    }
    default:
      throw new TypeError("the draft has none of the four kinds");
  }
}

/** The first entry rule that the document breaks, or null. */
function inputError(
  document: InvestmentDocument,
  current: Investments,
  today: IsoDate,
): InvestmentInputError | null {
  const field = invalidField(document);
  if (field !== null) return { kind: "invalid-input", field };
  const day = dayOf(document);
  if (day !== null && compareDays(day, today) > 0) return { kind: "day-in-future" };
  const needed = neededFund(document);
  if (needed !== null && !current.funds.some(({ fundId }) => fundId === needed))
    return { kind: "unknown-fund" };
  if (document.kind === "fund" && document.fund !== null) {
    const { fundId, fund } = document;
    // A stored name can have another Unicode form, so the text rule is used on both names.
    if (current.funds.some((f) => f.fundId !== fundId && normaliseText(f.name) === fund.name))
      return { kind: "name-taken" };
  }
  return null;
}

/** Check one entry and make the document to store. `today` is the current day in the user's time zone. */
export function createInvestmentDocument(
  draft: InvestmentDraft,
  current: Investments,
  today: IsoDate,
): MoneyResult<InvestmentDocument, InvestmentInputError> {
  if (!isDay(today)) throw new TypeError("today is not a valid calendar date");
  const document = documentFrom(draft);
  const error = inputError(document, current, today);
  return error === null ? { ok: true, value: document } : { ok: false, error };
}

// ---- Stored documents ----

function hasExactKeys(x: unknown, keys: readonly string[]): boolean {
  return (
    isObject(x) &&
    Reflect.ownKeys(x).length === keys.length &&
    keys.every((key) => Object.hasOwn(x, key))
  );
}

/** Null, or an object with exactly these keys. */
function isContent(x: unknown, keys: readonly string[]): boolean {
  return x === null || hasExactKeys(x, keys);
}

/** The version is 1, and the keys of the document and of its content are exactly those of its kind. */
function hasDocumentKeys(x: unknown): x is InvestmentDocument {
  if (!isObject(x) || x.version !== 1) return false;
  switch (x.kind) {
    case "fund":
      return (
        hasExactKeys(x, ["version", "kind", "fundId", "fund"]) &&
        isContent(x.fund, ["name", "group"])
      );
    case "opening":
      return (
        hasExactKeys(x, ["version", "kind", "fundId", "opening"]) &&
        isContent(x.opening, ["day", "paidIn"])
      );
    case "movement":
      return (
        hasExactKeys(x, ["version", "kind", "movementId", "movement"]) &&
        isContent(x.movement, ["fundId", "type", "day", "amount"])
      );
    case "value":
      return hasExactKeys(x, ["version", "kind", "fundId", "day", "value"]);
    default:
      return false;
  }
}

/**
 * The last document of each key, null for a withdrawal. A key keeps the place at which it was first set, and that is
 * the order in which ids were first added: so no key is ever deleted.
 */
type Latest = {
  readonly funds: Map<string, DraftOf<"fund">["fund"]>;
  readonly openings: Map<string, DraftOf<"opening">["opening"]>;
  readonly movements: Map<string, DraftOf<"movement">["movement"]>;
  /** By fund, then by day. */
  readonly values: Map<string, Map<IsoDate, Money | null>>;
};

function keep(latest: Latest, document: InvestmentDocument): void {
  switch (document.kind) {
    case "fund":
      latest.funds.set(document.fundId, document.fund);
      break;
    case "opening":
      latest.openings.set(document.fundId, document.opening);
      break;
    case "movement":
      latest.movements.set(document.movementId, document.movement);
      break;
    case "value": {
      const days = latest.values.get(document.fundId) ?? new Map<IsoDate, Money | null>();
      latest.values.set(document.fundId, days.set(document.day, document.value));
      break;
    }
  }
}

/** The movements that count, by fund, each list by day and then in the order of the ids. */
function movementsByFund(latest: Latest): Map<string, InvestmentMovement[]> {
  const byFund = new Map<string, InvestmentMovement[]>();
  for (const [movementId, movement] of latest.movements) {
    if (movement === null) continue;
    const { fundId, type, day, amount } = movement;
    const list = byFund.get(fundId) ?? [];
    list.push({ movementId, type, day, amount });
    byFund.set(fundId, list);
  }
  // The sort is stable, so movements of one day stay in the order of the ids.
  for (const list of byFund.values()) list.sort((a, b) => compareDays(a.day, b.day));
  return byFund;
}

function valuesOf(latest: Latest, fundId: string): InvestmentFund["values"] {
  return [...(latest.values.get(fundId) ?? [])]
    .flatMap(([day, value]) => (value === null ? [] : [{ day, value }]))
    .sort((a, b) => compareDays(a.day, b.day));
}

function countingFunds(latest: Latest): InvestmentFund[] {
  const movements = movementsByFund(latest);
  const funds: InvestmentFund[] = [];
  for (const [fundId, fund] of latest.funds) {
    if (fund === null) continue;
    const opening = latest.openings.get(fundId) ?? null;
    funds.push({
      fundId,
      name: fund.name,
      group: fund.group,
      opening: opening && { day: opening.day, paidIn: opening.paidIn },
      movements: movements.get(fundId) ?? [],
      values: valuesOf(latest, fundId),
    });
  }
  return funds;
}

/** Check the stored documents, in the order in which they were added, and return what counts. */
export function readInvestments(
  documents: readonly unknown[],
): MoneyResult<Investments, { readonly kind: "stored-invalid" }> {
  if (!Array.isArray(documents)) throw new TypeError("documents is not an array");
  const latest: Latest = {
    funds: new Map(),
    openings: new Map(),
    movements: new Map(),
    values: new Map(),
  };
  // `for…of` also meets a hole in the array, as undefined.
  for (const document of documents as readonly unknown[]) {
    if (!hasDocumentKeys(document) || invalidField(document) !== null)
      return { ok: false, error: { kind: "stored-invalid" } };
    const needed = neededFund(document);
    // A withdrawn fund is still a key, so its entries stay valid.
    if (needed !== null && !latest.funds.has(needed))
      return { ok: false, error: { kind: "stored-invalid" } };
    keep(latest, document);
  }
  return { ok: true, value: { funds: countingFunds(latest) } };
}
