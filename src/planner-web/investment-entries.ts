// Compares the documents that a form would save with what is stored (SPEC § Investment forms, Saving, steps 7 to 9;
// T216). It computes no figure.

import type { InvestmentDocument, InvestmentFund, Investments } from "../investments/index.js";

/** The key of a document as one text: the kind and the id, for a value also the day. */
function keyOf(document: InvestmentDocument): string {
  switch (document.kind) {
    case "fund":
    case "opening":
      return JSON.stringify([document.kind, document.fundId]);
    case "movement":
      return JSON.stringify([document.kind, document.movementId]);
    case "value":
      return JSON.stringify([document.kind, document.fundId, document.day]);
  }
}

const fundOf = ({ funds }: Investments, id: string): InvestmentFund | undefined =>
  funds.find(({ fundId }) => fundId === id);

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
