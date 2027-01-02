// The pages of the investment forms (SPEC § Investment forms, Form fields and Saving; T216): the seven forms, and the
// pages "Not saved" and "Error". They need no script.

import type { InvestmentFund } from "../investments/index.js";
import { type Html, html, NOTHING } from "./html.js";
import { errorList, pageReply, postForm, type Reply } from "./pages.js";
import { type EntryKind, entryPath, fundPath, INVESTMENTS_PATH, NEW_FUND_PATH } from "./routes.js";
import type { FieldError } from "./rules.js";

/** One form, with the fund in its path; a new fund has none yet. */
export type InvestmentForm =
  | { readonly kind: "new-fund"; readonly fund: null }
  | { readonly kind: EntryKind; readonly fund: InvestmentFund };

type TypedField = { readonly name: string; readonly label: string; readonly attributes: Html };
type FormText = {
  /** The text of the link to the form. */
  readonly link: string;
  readonly note: string;
  readonly fields: readonly TypedField[];
  /** The hidden field with the id that the server makes, or null. */
  readonly idField: "fund_id" | "movement_id" | null;
};

const FUND_FIELDS: readonly TypedField[] = [
  { name: "name", label: "Name", attributes: html`type="text"` },
  { name: "group", label: "Group", attributes: html`type="text"` },
];
/** The day and the amount, in this order. */
export const ENTRY_FIELDS: readonly TypedField[] = [
  { name: "day", label: "Day", attributes: html`type="date"` },
  { name: "amount", label: "Amount", attributes: html`type="text" inputmode="decimal"` },
];

const FORMS: Readonly<Record<InvestmentForm["kind"], FormText>> = {
  "new-fund": {
    link: "Add a fund",
    note: "Funds with the same group are added up together. The group can be empty.",
    fields: FUND_FIELDS,
    idField: "fund_id",
  },
  opening: {
    link: "Opening holding",
    note: "What was paid in for the holding as it was at the end of the day. Leave the amount empty if it is not known.",
    fields: ENTRY_FIELDS,
    idField: null,
  },
  purchase: {
    link: "Purchase",
    note: "What was paid, with the fee. Use the day from which the provider shows it in the holding.",
    fields: ENTRY_FIELDS,
    idField: "movement_id",
  },
  sale: {
    link: "Sale",
    note: "What was received, after the fee. Use the day from which the provider shows it in the holding.",
    fields: ENTRY_FIELDS,
    idField: "movement_id",
  },
  "sale-in-full": {
    link: "Sale in full",
    note: "Use this when nothing is left of the fund. It saves the sale and a value of 0 on the same day.",
    fields: ENTRY_FIELDS,
    idField: "movement_id",
  },
  payout: {
    link: "Payout",
    note: "Money that was paid out from the fund. What stayed in the fund is no payout.",
    fields: ENTRY_FIELDS,
    idField: "movement_id",
  },
  value: {
    link: "Value",
    note: "The value of the whole holding at the end of the day.",
    fields: ENTRY_FIELDS,
    idField: null,
  },
};

/** The title of the form for a new fund, and the text of the link to it. */
export const NEW_FUND_TITLE = FORMS["new-fund"].link;

export const entryLinkText = (kind: EntryKind): string => FORMS[kind].link;

/** The note of the form for a new entry of this kind. */
export const entryNote = (kind: EntryKind): string => FORMS[kind].note;

export const idFieldOf = (kind: InvestmentForm["kind"]): FormText["idField"] => FORMS[kind].idField;

const OVERVIEW_LINK: Html = html`<p><a href="${INVESTMENTS_PATH}">All investments</a></p>`;

/** To the fund of a form, or to the overview when it has none. */
export const backLink = (fund: InvestmentFund | null): Html =>
  fund === null
    ? OVERVIEW_LINK
    : html`<p><a href="${fundPath(fund.fundId)}">Back to the fund</a></p>`;

/** One line with a typed field. */
export const typedInput = ({ name, label, attributes }: TypedField, text: string): Html =>
  html`<p><label>${label} <input ${attributes} name="${name}" value="${text}" autocomplete="off"></label></p>`;

/** What a form carries unseen: the number of stored documents when it was opened, and its new id ("" without one). */
export type HiddenFields = { readonly revision: number; readonly newId: string };

/** What was typed in a form that was refused, and why. */
export type Refusal = {
  readonly typed: (name: string) => string;
  readonly errors: readonly FieldError[];
};

/** The form with empty fields, or after a refusal with the messages and the typed text. */
export function formPage(
  csrf: string,
  form: InvestmentForm,
  { revision, newId }: HiddenFields,
  refusal: Refusal | null,
): Reply {
  const { link, note, fields, idField } = FORMS[form.kind];
  const hiddenId =
    idField === null ? NOTHING : html`<input type="hidden" name="${idField}" value="${newId}">`;
  const inputs = fields.map((field) => typedInput(field, refusal?.typed(field.name) ?? ""));
  const isNewFund = form.kind === "new-fund";
  const action = isNewFund ? NEW_FUND_PATH : entryPath(form.fund.fundId, form.kind);
  const fundLine = isNewFund ? NOTHING : html`<p>Fund: ${form.fund.name}</p>`;
  const body = html`${errorList(refusal?.errors ?? null)}${fundLine}
<p class="note">${note}</p>
${postForm(action, csrf, revision, html`${hiddenId}${inputs}<button>Save</button>`)}
${backLink(form.fund)}`;
  const title = isNewFund ? link : `Add: ${link}`;
  return pageReply(refusal === null ? 200 : 422, title, csrf, body);
}

const NOT_SAVED = {
  incomplete: {
    status: 422,
    text: "The form was not complete, so nothing was saved. Open it again.",
  },
  changed: {
    status: 409,
    text: "This entry was changed after the form was opened, so nothing was saved. Look at what counts now, and open the form again.",
  },
} as const;

/** `fund` is the fund in the path, or null for a new one. */
export function notSavedPage(
  csrf: string,
  fund: InvestmentFund | null,
  reason: keyof typeof NOT_SAVED,
): Reply {
  const { status, text } = NOT_SAVED[reason];
  return pageReply(status, "Not saved", csrf, html`<p>${text}</p>${backLink(fund)}`);
}

/** The store did not take the entry. */
export function notStoredPage(csrf: string): Reply {
  const text = "The entry could not be saved. Nothing was stored. Go back and send the form again.";
  return pageReply(500, "Error", csrf, html`<p>${text}</p>${OVERVIEW_LINK}`, "storage-error");
}
