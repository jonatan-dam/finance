// The handler of the investment forms (SPEC § Investment forms; T216). Entries are only added, with one call of `add`
// per POST. It gets the entries, the day and the random bytes only, so it cannot reach the baseline or the scenarios.

import { type MoneyResult, ZERO } from "../core/index.js";
import {
  createInvestmentDocument,
  type InvestmentDocument,
  type InvestmentDraft,
  type InvestmentInputError,
  type Investments,
  MAX_AMOUNT_ORE,
  type MovementType,
} from "../investments/index.js";
import { formatMoney } from "./format.js";
import { anotherCounts, changedSince, countsAlready } from "./investment-entries.js";
import {
  formPage,
  idFieldOf,
  type InvestmentForm,
  notSavedPage,
  notStoredPage,
} from "./investment-form-pages.js";
import { readAmount, readDay } from "./investment-input.js";
import { readEntries, type StoredEntries } from "./investments.js";
import { EARLIEST_ENTRY_DAY, INVESTMENT_ID_BYTES } from "./limits.js";
import { notFound, redirect, type Reply } from "./pages.js";
import { type EntryKind, fundPath } from "./routes.js";
import { fail, type FieldError, ok } from "./rules.js";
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

/** A whole number in its shortest form, as the page writes it. */
const REVISION = /^(?:0|[1-9][0-9]{0,8})$/;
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

// ---- Messages: the field and the rule, never what was typed ----

const DAY_UNREAD: FieldError = {
  field: "Day",
  rule: `use a day that exists, as YYYY-MM-DD, from ${EARLIEST_ENTRY_DAY}`,
};
const AMOUNT_UNREAD: FieldError = {
  field: "Amount",
  rule: "use kroner with at most two decimals, like 1234,50, and only spaces between thousands",
};
const OPENING_TAKEN: FieldError = { field: "Opening holding", rule: "one is entered already" };
const DAY_TAKEN: FieldError = { field: "Day", rule: "another value is entered for this day" };

/** The message for a document of `kind` that `createInvestmentDocument` refused. */
function refusedEntry(error: InvestmentInputError, kind: InvestmentDraft["kind"]): FieldError {
  if (error.kind === "day-in-future") return { field: "Day", rule: "it must not be after today" };
  if (error.kind === "name-taken") return { field: "Name", rule: "another fund has this name" };
  switch (error.kind === "invalid-input" ? error.field : null) {
    case "name":
      return {
        field: "Name",
        rule: "use 1 to 100 characters, without line breaks or invisible characters",
      };
    case "group":
      return {
        field: "Group",
        rule: "use at most 100 characters, without line breaks or invisible characters",
      };
    case "day":
      return DAY_UNREAD;
    case "amount": {
      const least = kind === "movement" ? "above 0 and " : "";
      return { field: "Amount", rule: `it must be ${least}at most ${formatMoney(MAX_AMOUNT_ORE)}` };
    }
    // The fund, the new id and the type were checked before, so none of them can be wrong here.
    case "id":
    case "type":
    case null:
      throw new Error("a form made an entry that it cannot make");
  }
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
  const day = readDay(field("day"));
  const amount = readAmount(field("amount"));
  // Only an opening can leave the amount out: what was paid in is then not known, which is not 0.
  const isLeftOut = kind === "opening" && field("amount").trim() === "";
  if (day !== null && isLeftOut)
    return ok([{ kind: "opening", fundId, opening: { day, paidIn: null } }]);
  if (day === null || amount === null)
    return fail([
      ...(day === null ? [DAY_UNREAD] : []),
      ...(amount === null && !isLeftOut ? [AMOUNT_UNREAD] : []),
    ]);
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
    case "opening":
      return ok([{ kind: "opening", fundId, opening: { day, paidIn: amount } }]);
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
  if (!REVISION.test(field("revision")) || (idField !== null && !NEW_ID.test(newId)))
    return notSavedPage(csrf, form, "incomplete");
  const revision = Number(field("revision"));
  const refused = (errors: readonly FieldError[]): Reply =>
    formPage(csrf, form, { revision, newId }, { typed: field, errors });

  // 5. A day or an amount cannot be read
  const drafts = readDrafts(form, newId, field);
  if (!drafts.ok) return refused(drafts.error);

  // 6. The entry rules, with the same day and the same entries for each document
  const today = deps.today();
  const documents: InvestmentDocument[] = [];
  for (const draft of drafts.value) {
    const created = createInvestmentDocument(draft, investments, today);
    if (!created.ok) return refused([refusedEntry(created.error, draft.kind)]);
    documents.push(created.value);
  }

  // 7. All of it counts already, as when the same form is sent twice
  const saved = redirect(fundPath(form.fund?.fundId ?? newId));
  if (documents.every((document) => countsAlready(document, investments))) return saved;

  // 8. The entry was changed since the form was opened
  if (changedSince(documents, stored, revision)) return notSavedPage(csrf, form, "changed");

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
