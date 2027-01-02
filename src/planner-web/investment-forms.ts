// The handler of the investment forms (SPEC § Investment forms; T216). Entries are only added, with one call of `add`
// per POST. It gets the entries, the day and the random bytes only, so it cannot reach the baseline or the scenarios.

import { type MoneyResult, ZERO } from "../core/index.js";
import type { InvestmentDraft, Investments, MovementType } from "../investments/index.js";
import { anotherCounts, changedSince, countsAlready, documentsFrom } from "./investment-entries.js";
import {
  formPage,
  idFieldOf,
  type InvestmentForm,
  notSavedPage,
  notStoredPage,
} from "./investment-form-pages.js";
import { readRevision, readTyped, readTypedOpening } from "./investment-input.js";
import { DAY_TAKEN, OPENING_TAKEN } from "./investment-messages.js";
import { readEntries, type StoredEntries } from "./investments.js";
import { INVESTMENT_ID_BYTES } from "./limits.js";
import { notFound, redirect, type Reply } from "./pages.js";
import { type EntryKind, fundPath } from "./routes.js";
import { type FieldError, ok } from "./rules.js";
import type { PlannerWebDeps, RouteName } from "./types.js";

const FORM_ROUTES = [
  "investment-fund-form",
  "investment-fund-add",
  "investment-entry-form",
  "investment-entry-add",
] as const satisfies readonly RouteName[];
type InvestmentFormRoute = (typeof FORM_ROUTES)[number];

export function isInvestmentFormRoute(name: RouteName): name is InvestmentFormRoute {
  return FORM_ROUTES.some((route) => route === name);
}

type FormDeps = Pick<PlannerWebDeps, "investmentEntries" | "today" | "randomBytes">;

type FormRequest = {
  readonly csrf: string;
  /** The fund id in the path; "" for a new fund. */
  readonly id: string;
  /** The kind of entry in the path; null for a new fund. */
  readonly entry: EntryKind | null;
  /** A posted field, "" when it is not there. */
  readonly field: (name: string) => string;
};

/** The form of the ids that `newIdFrom` makes. */
const NEW_ID = /^[0-9a-f]{32}$/;

const newIdFrom = (randomBytes: FormDeps["randomBytes"]): string =>
  Buffer.from(randomBytes(INVESTMENT_ID_BYTES)).toString("hex");

/** The form that the path names, or null when its fund does not count. */
function formOf(
  entry: EntryKind | null,
  id: string,
  { funds }: Investments,
): InvestmentForm | null {
  if (entry === null) return { kind: "new-fund", fund: null };
  const fund = funds.find(({ fundId }) => fundId === id);
  return fund === undefined ? null : { kind: entry, fund };
}

// ---- Saving ----

/** What the form enters, or a message for each field that cannot be read. */
function readDrafts(
  form: InvestmentForm,
  newId: string,
  field: FormRequest["field"],
): MoneyResult<readonly InvestmentDraft[], readonly FieldError[]> {
  if (form.kind === "new-fund") {
    const group = field("group");
    const fund = { name: field("name"), group: group.trim() === "" ? null : group };
    return ok([{ kind: "fund", fundId: newId, fund }]);
  }
  const { kind } = form;
  const { fundId } = form.fund;
  if (kind === "opening") {
    const typed = readTypedOpening(field);
    return typed.ok ? ok([{ kind, fundId, opening: typed.value }]) : typed;
  }
  const typed = readTyped(field);
  if (!typed.ok) return typed;
  const { day, amount } = typed.value;
  const movement = (type: MovementType): InvestmentDraft => ({
    kind: "movement",
    movementId: newId,
    movement: { fundId, type, day, amount },
  });
  switch (kind) {
    case "purchase":
    case "sale":
    case "payout":
      return ok([movement(kind)]);
    case "sale-in-full":
      return ok([movement("sale"), { kind: "value", fundId, day, value: ZERO }]);
    case "value":
      return ok([{ kind: "value", fundId, day, value: amount }]);
  }
}

/** The steps 4 to 11 of § Saving, in their order. The first one that holds gives the answer. */
async function save(
  deps: FormDeps,
  form: InvestmentForm,
  { csrf, field }: FormRequest,
  { documents: stored, investments }: StoredEntries,
): Promise<Reply> {
  // 4. A hidden field is not as the page made it
  const idField = idFieldOf(form.kind);
  const newId = idField === null ? "" : field(idField);
  const revision = readRevision(field);
  if (revision === null || (idField !== null && !NEW_ID.test(newId)))
    return notSavedPage(csrf, form.fund, "incomplete");
  const refused = (errors: readonly FieldError[]): Reply =>
    formPage(csrf, form, { revision, newId }, { typed: field, errors });

  // 5. A day or an amount cannot be read
  const drafts = readDrafts(form, newId, field);
  if (!drafts.ok) return refused(drafts.error);

  // 6. The entry rules
  const made = documentsFrom(drafts.value, investments, deps.today());
  if (!made.ok) return refused([made.error]);
  const documents = made.value;

  // 7. All of it counts already, as when the same form is sent twice
  const saved = redirect(fundPath(form.fund?.fundId ?? newId));
  if (documents.every((document) => countsAlready(document, investments))) return saved;

  // 8. The entry was changed since the form was opened
  if (changedSince(documents, stored, revision)) return notSavedPage(csrf, form.fund, "changed");

  // 9. Another entry counts
  const inTheWay = documents.find((document) => anotherCounts(document, investments));
  if (inTheWay !== undefined)
    return refused([inTheWay.kind === "opening" ? OPENING_TAKEN : DAY_TAKEN]);

  // 10 and 11. One call, so that a sale in full is saved with its value or not at all
  const added = await deps.investmentEntries.add(documents);
  return added.ok ? saved : notStoredPage(csrf);
}

/** Answers one request to a form route that is past every check of the pipeline. */
export async function investmentFormReply(
  deps: FormDeps,
  route: InvestmentFormRoute,
  request: FormRequest,
): Promise<Reply> {
  const { csrf, id, entry } = request;
  // 1 and 2. The stored entries
  const read = await readEntries(deps.investmentEntries, csrf);
  if (!read.ok) return read.error;
  const { documents, investments } = read.value;
  // 3. The fund in the path
  const form = formOf(entry, id, investments);
  if (form === null) return notFound(csrf);
  if (route === "investment-fund-add" || route === "investment-entry-add")
    return save(deps, form, request, read.value);
  const newId = idFieldOf(form.kind) === null ? "" : newIdFrom(deps.randomBytes);
  return formPage(csrf, form, { revision: documents.length, newId }, null);
}
