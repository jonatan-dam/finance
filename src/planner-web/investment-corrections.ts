// The handler of the forms that correct and withdraw an investment entry (SPEC § Correcting and withdrawing
// investments; T218). Nothing stored is changed: a correction or a withdrawal is a new entry, with one call of `add` per
// POST. It gets the entries and the day only, so it cannot reach the baseline or the scenarios.

import type { MoneyResult } from "../core/index.js";
import type { InvestmentDraft, InvestmentFund, MovementType } from "../investments/index.js";
import { correctionPage, withdrawalPage } from "./investment-correction-pages.js";
import {
  anotherCounts,
  countingEntry,
  documentsFrom,
  isSaved,
  isStored,
  isWithdrawn,
  storedSince,
  withdrawalOf,
} from "./investment-entries.js";
import { notSavedPage, notStoredPage } from "./investment-form-pages.js";
import { readRevision, readTyped, readTypedOpening } from "./investment-input.js";
import { DAY_TAKEN } from "./investment-messages.js";
import { readEntries, type StoredEntries } from "./investments.js";
import { notFound, redirect, type Reply } from "./pages.js";
import { type EntryName, fundPath } from "./routes.js";
import { type FieldError, ok } from "./rules.js";
import type { PlannerWebDeps, RouteName } from "./types.js";

const CORRECTION_ROUTES = [
  "investment-entry-edit-form",
  "investment-entry-edit",
  "investment-entry-withdraw-form",
  "investment-entry-withdraw",
] as const satisfies readonly RouteName[];
type CorrectionRoute = (typeof CORRECTION_ROUTES)[number];

export function isCorrectionRoute(name: RouteName): name is CorrectionRoute {
  return CORRECTION_ROUTES.some((route) => route === name);
}

type CorrectionDeps = Pick<PlannerWebDeps, "investmentEntries" | "today">;

type CorrectionRequest = {
  readonly csrf: string;
  /** The fund id in the path. */
  readonly id: string;
  /** The entry in the path. */
  readonly name: EntryName;
  /** A posted field, "" when it is not there. */
  readonly field: (name: string) => string;
};

type Action = "correct" | "withdraw";

/** What a correction saves, and the fund to which the entry then belongs. */
type Correction = { readonly drafts: readonly InvestmentDraft[]; readonly fundId: string };

/** The correction as it was typed, or a message for each field that cannot be read. The fund and the type are not checked. */
function readCorrection(
  fundId: string,
  name: EntryName,
  field: CorrectionRequest["field"],
): MoneyResult<Correction, readonly FieldError[]> {
  if (name.kind === "opening") {
    const typed = readTypedOpening(field);
    return typed.ok
      ? ok({ drafts: [{ kind: "opening", fundId, opening: typed.value }], fundId })
      : typed;
  }
  const typed = readTyped(field);
  if (!typed.ok) return typed;
  const { day, amount } = typed.value;
  const toFund = field("fund");
  if (name.kind === "movement") {
    // `createInvestmentDocument` checks the type, as it checks the fund.
    const type = field("type") as MovementType;
    const movement = { fundId: toFund, type, day, amount };
    const { movementId } = name;
    return ok({ drafts: [{ kind: "movement", movementId, movement }], fundId: toFund });
  }
  const value: InvestmentDraft = { kind: "value", fundId: toFund, day, value: amount };
  const isMoved = toFund !== fundId || day !== name.day;
  return ok({ drafts: isMoved ? [withdrawalOf(fundId, name), value] : [value], fundId: toFund });
}

/** The steps 3 to 12 of § Saving a correction, in their order. The first one that holds gives the answer. */
async function save(
  deps: CorrectionDeps,
  action: Action,
  { csrf, name, field }: CorrectionRequest,
  fund: InvestmentFund,
  entries: StoredEntries,
): Promise<Reply> {
  const { documents: stored, investments } = entries;
  const withdrawal = withdrawalOf(fund.fundId, name);

  // 3. No stored entry has the key of the path. One that no longer counts is enough, for a form that is sent twice
  if (!isStored(withdrawal, stored)) return notFound(csrf);

  // 4. The hidden field is not as the page made it
  const revision = readRevision(field);
  if (revision === null) return notSavedPage(csrf, fund, "incomplete");

  // 5. Withdrawn already
  if (action === "withdraw" && isWithdrawn(withdrawal, stored))
    return redirect(fundPath(fund.fundId));

  const counting = countingEntry(fund, name);
  const changed = (): Reply => notSavedPage(csrf, fund, "changed");
  /** The form again, but only while it can still be saved. */
  const refused = (errors: readonly FieldError[]): Reply => {
    if (counting === null || storedSince([withdrawal], stored, revision)) return changed();
    const entry = { fund, name, counting };
    return action === "withdraw"
      ? withdrawalPage(csrf, entry, revision, errors)
      : correctionPage(csrf, entry, investments, revision, { typed: field, errors });
  };

  // 6. A day or an amount cannot be read. A withdrawal reads neither
  const correction =
    action === "withdraw"
      ? ok({ drafts: [withdrawal], fundId: fund.fundId })
      : readCorrection(fund.fundId, name, field);
  if (!correction.ok) return refused(correction.error);

  // 7. The entry rules, which also check the posted fund and type
  const made = documentsFrom(correction.value.drafts, investments, deps.today());
  if (!made.ok) return refused([made.error]);
  const documents = made.value;

  // 8. All of it counts already, as when the same form is sent twice
  const saved = redirect(fundPath(correction.value.fundId));
  if (documents.every((document) => isSaved(document, entries))) return saved;

  // 9. The entry was changed since the form was opened
  if (counting === null || storedSince(documents, stored, revision)) return changed();

  // 10. Another value counts where a value is moved to
  const [, movedTo] = documents;
  if (movedTo !== undefined && anotherCounts(movedTo, investments)) return refused([DAY_TAKEN]);

  // 11 and 12. One call, so that a value is moved as a whole or not at all
  const added = await deps.investmentEntries.add(documents);
  return added.ok ? saved : notStoredPage(csrf);
}

/** Answers one request to a route of this section that is past every check of the pipeline. */
export async function correctionReply(
  deps: CorrectionDeps,
  route: CorrectionRoute,
  request: CorrectionRequest,
): Promise<Reply> {
  const { csrf, id, name } = request;
  // 1 and 2. The stored entries
  const read = await readEntries(deps.investmentEntries, csrf);
  if (!read.ok) return read.error;
  const { documents, investments } = read.value;
  // 3. The fund in the path
  const fund = investments.funds.find(({ fundId }) => fundId === id);
  if (fund === undefined) return notFound(csrf);
  if (route === "investment-entry-edit") return save(deps, "correct", request, fund, read.value);
  if (route === "investment-entry-withdraw")
    return save(deps, "withdraw", request, fund, read.value);
  const counting = countingEntry(fund, name);
  if (counting === null) return notFound(csrf);
  const entry = { fund, name, counting };
  return route === "investment-entry-edit-form"
    ? correctionPage(csrf, entry, investments, documents.length, null)
    : withdrawalPage(csrf, entry, documents.length, null);
}
