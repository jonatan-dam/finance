// Makes the documents that a form would save, and compares them with what is stored (SPEC § Investment forms, Saving,
// steps 6 to 9; T216). It computes no figure.

import type { IsoDate, Money, MoneyResult } from "../core/index.js";
import {
  createInvestmentDocument,
  type InvestmentDocument,
  type InvestmentDraft,
  type InvestmentFund,
  type Investments,
  type MovementType,
} from "../investments/index.js";
import { refusedEntry } from "./investment-messages.js";
import type { StoredEntries } from "./investments.js";
import type { EntryName } from "./routes.js";
import { fail, type FieldError, ok } from "./rules.js";

/** The key of an entry as one text: the kind and the id, for a value also the day. */
function keyOf(entry: InvestmentDraft): string {
  switch (entry.kind) {
    case "fund":
    case "opening":
      return JSON.stringify([entry.kind, entry.fundId]);
    case "movement":
      return JSON.stringify([entry.kind, entry.movementId]);
    case "value":
      return JSON.stringify([entry.kind, entry.fundId, entry.day]);
  }
}

const fundOf = ({ funds }: Investments, id: string): InvestmentFund | undefined =>
  funds.find(({ fundId }) => fundId === id);

/** The documents, each checked with the same day and the same entries, or the message for the first one refused. */
export function documentsFrom(
  drafts: readonly InvestmentDraft[],
  investments: Investments,
  today: IsoDate,
): MoneyResult<readonly InvestmentDocument[], FieldError> {
  const documents: InvestmentDocument[] = [];
  for (const draft of drafts) {
    const created = createInvestmentDocument(draft, investments, today);
    if (!created.ok) return fail(refusedEntry(created.error, draft.kind));
    documents.push(created.value);
  }
  return ok(documents);
}

/** True when what counts for the key of `document` is equal to it in every field. */
export function countsAlready(document: InvestmentDocument, investments: Investments): boolean {
  switch (document.kind) {
    case "fund": {
      const { fundId, fund } = document;
      const counting = fundOf(investments, fundId);
      return (
        fund !== null &&
        counting !== undefined &&
        counting.name === fund.name &&
        counting.group === fund.group
      );
    }
    case "opening": {
      const { fundId, opening } = document;
      const counting = fundOf(investments, fundId)?.opening ?? null;
      return (
        opening !== null &&
        counting !== null &&
        counting.day === opening.day &&
        counting.paidIn === opening.paidIn
      );
    }
    case "movement": {
      const { movementId, movement } = document;
      if (movement === null) return false;
      const counting = fundOf(investments, movement.fundId)?.movements.find(
        (other) => other.movementId === movementId,
      );
      return (
        counting !== undefined &&
        counting.type === movement.type &&
        counting.day === movement.day &&
        counting.amount === movement.amount
      );
    }
    case "value": {
      const { fundId, day, value } = document;
      const counting = fundOf(investments, fundId)?.values.find((other) => other.day === day);
      return counting !== undefined && counting.value === value;
    }
  }
}

/**
 * True when an entry of the form was changed after the form was opened, with `revision` stored documents. The id of a
 * new fund or movement may not be stored at all, so an old page never brings back an entry that was withdrawn.
 */
export function changedSince(
  documents: readonly InvestmentDocument[],
  stored: readonly InvestmentDocument[],
  revision: number,
): boolean {
  if (revision > stored.length) return true;
  const keys = new Set(documents.map(keyOf));
  return stored.some(
    (other, at) =>
      (at >= revision || other.kind === "fund" || other.kind === "movement") &&
      keys.has(keyOf(other)),
  );
}

/** True when something else counts where the form enters an opening or a value. Entering never replaces an entry. */
export function anotherCounts(document: InvestmentDocument, investments: Investments): boolean {
  if (document.kind !== "opening" && document.kind !== "value") return false;
  const fund = fundOf(investments, document.fundId);
  const isTaken =
    document.kind === "opening"
      ? (fund?.opening ?? null) !== null
      : fund?.values.some(({ day }) => day === document.day) === true;
  return isTaken && !countsAlready(document, investments);
}

// ---- Correcting and withdrawing (SPEC § Correcting and withdrawing investments; T218) ----
// `countsAlready` and `changedSince` alone are wrong there: a document with null never counts, and the movement of the
// form was stored before the form was opened.

/** What counts for an entry that a path names. `amount` is null only for an opening whose amount is not known. */
export type CountingEntry = {
  readonly kind: "opening" | MovementType | "value";
  readonly day: IsoDate;
  readonly amount: Money | null;
};

/** What counts for the entry in this fund, or null when it does not count there. */
export function countingEntry(fund: InvestmentFund, name: EntryName): CountingEntry | null {
  switch (name.kind) {
    case "opening": {
      const { opening } = fund;
      return opening && { kind: "opening", day: opening.day, amount: opening.paidIn };
    }
    case "movement": {
      const found = fund.movements.find(({ movementId }) => movementId === name.movementId);
      return found === undefined
        ? null
        : { kind: found.type, day: found.day, amount: found.amount };
    }
    case "value": {
      const found = fund.values.find(({ day }) => day === name.day);
      return found === undefined ? null : { kind: "value", day: found.day, amount: found.value };
    }
  }
}

/** The draft that withdraws the entry. Its key is the key of the path. */
export function withdrawalOf(fundId: string, name: EntryName): InvestmentDraft {
  switch (name.kind) {
    case "opening":
      return { kind: "opening", fundId, opening: null };
    case "movement":
      return { kind: "movement", movementId: name.movementId, movement: null };
    case "value":
      return { kind: "value", fundId, day: name.day, value: null };
  }
}

/** True when the content is null, so that the document withdraws its entry. */
function withdraws(document: InvestmentDocument): boolean {
  switch (document.kind) {
    case "fund":
      return document.fund === null;
    case "opening":
      return document.opening === null;
    case "movement":
      return document.movement === null;
    case "value":
      return document.value === null;
  }
}

/** The newest stored document with the key of `entry`. */
function newestOf(
  entry: InvestmentDraft,
  stored: readonly InvestmentDocument[],
): InvestmentDocument | undefined {
  const key = keyOf(entry);
  return stored.findLast((other) => keyOf(other) === key);
}

/** True when a stored document has the key of `entry`, also when it no longer counts. */
export function isStored(entry: InvestmentDraft, stored: readonly InvestmentDocument[]): boolean {
  return newestOf(entry, stored) !== undefined;
}

/**
 * True when the entry itself was withdrawn. That nothing counts is not enough: a movement of a withdrawn fund was not
 * withdrawn itself, and comes back with its fund.
 */
export function isWithdrawn(
  entry: InvestmentDraft,
  stored: readonly InvestmentDocument[],
): boolean {
  const newest = newestOf(entry, stored);
  return newest !== undefined && withdraws(newest);
}

/** True when saving `document` would change nothing. */
export function isSaved(
  document: InvestmentDocument,
  { documents, investments }: StoredEntries,
): boolean {
  return withdraws(document)
    ? isWithdrawn(document, documents)
    : countsAlready(document, investments);
}

/** True when a key of `entries` was stored after the form was opened, or when `revision` is ahead of the store. */
export function storedSince(
  entries: readonly InvestmentDraft[],
  stored: readonly InvestmentDocument[],
  revision: number,
): boolean {
  if (revision > stored.length) return true;
  const keys = new Set(entries.map(keyOf));
  return stored.slice(revision).some((other) => keys.has(keyOf(other)));
}
