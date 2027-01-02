// The pages that correct and withdraw an investment entry (SPEC § Correcting and withdrawing investments, Correction
// fields and Withdrawing an entry; T218). They need no script, and compute no figure.

import { ZERO } from "../core/index.js";
import type { InvestmentFund, Investments } from "../investments/index.js";
import { formatAmount, formatMoney } from "./format.js";
import { type Html, html, NOTHING } from "./html.js";
import type { CountingEntry } from "./investment-entries.js";
import {
  backLink,
  ENTRY_FIELDS,
  entryLinkText,
  entryNote,
  type Refusal,
  typedInput,
} from "./investment-form-pages.js";
import { errorList, pageReply, postForm, type Reply } from "./pages.js";
import { type EntryName, storedEntryPath, withdrawPath } from "./routes.js";

/** The entry that the path names, and what counts for it now. */
export type StoredEntry = {
  readonly fund: InvestmentFund;
  readonly name: EntryName;
  readonly counting: CountingEntry;
};

type Choice = { readonly value: string; readonly text: string };

const MOVEMENT_TYPES: readonly Choice[] = (["purchase", "sale", "payout"] as const).map((type) => ({
  value: type,
  text: entryLinkText(type),
}));

/** A `select`. A text that is none of the choices is not shown: then `none`, with an empty value, is selected. */
function selectLine(
  name: string,
  label: string,
  choices: readonly Choice[],
  selected: string,
  none: string,
): Html {
  const isChoice = choices.some(({ value }) => value === selected);
  const options = choices.map(
    ({ value, text }) =>
      html`<option value="${value}"${value === selected ? html` selected` : NOTHING}>${text}</option>`,
  );
  const first = isChoice ? NOTHING : html`<option value="" selected>${none}</option>`;
  return html`<p><label>${label} <select name="${name}" autocomplete="off">${first}${options}</select></label></p>`;
}

const ZERO_VALUE_NOTE: Html = html`<p class="note">A value of 0 is entered for the same day. If the fund was not sold in full, correct or withdraw that value too.</p>`;

/** For a sale that may have been entered as a sale in full, which also saved a value of 0. */
const zeroValueNote = ({ fund, counting }: StoredEntry): Html =>
  counting.kind === "sale" &&
  fund.values.some(({ day, value }) => day === counting.day && value === ZERO)
    ? ZERO_VALUE_NOTE
    : NOTHING;

/** The form with what counts now, or after a refusal with the messages and the typed text. */
export function correctionPage(
  csrf: string,
  entry: StoredEntry,
  { funds }: Investments,
  revision: number,
  refusal: Refusal | null,
): Reply {
  const { fund, name, counting } = entry;
  const filledIn: Readonly<Record<string, string>> = {
    fund: fund.fundId,
    type: counting.kind,
    day: counting.day,
    amount: counting.amount === null ? "" : formatAmount(counting.amount),
  };
  const textOf = (field: string): string =>
    refusal === null ? (filledIn[field] ?? "") : refusal.typed(field);
  const fundChoices = funds.map(({ fundId, name: text }) => ({ value: fundId, text }));
  const fundSelect =
    name.kind === "opening"
      ? NOTHING
      : selectLine("fund", "Fund", fundChoices, textOf("fund"), "Choose a fund");
  const typeSelect =
    name.kind === "movement"
      ? selectLine("type", "Type", MOVEMENT_TYPES, textOf("type"), "Choose a type")
      : NOTHING;
  const inputs = ENTRY_FIELDS.map((field) => typedInput(field, textOf(field.name)));
  const fundLine = name.kind === "opening" ? html`<p>Fund: ${fund.name}</p>` : NOTHING;
  const action = storedEntryPath(fund.fundId, name);
  const body = html`${errorList(refusal?.errors ?? null)}${fundLine}
<p class="note">${entryNote(counting.kind)}</p>${zeroValueNote(entry)}
${postForm(action, csrf, revision, html`${fundSelect}${typeSelect}${inputs}<button>Save</button>`)}
${backLink(fund)}`;
  const title = `Correct: ${entryLinkText(counting.kind)}`;
  return pageReply(refusal === null ? 200 : 422, title, csrf, body);
}

/** What will no longer count, with a button; after a refusal also the messages. */
export function withdrawalPage(
  csrf: string,
  entry: StoredEntry,
  revision: number,
  errors: Refusal["errors"] | null,
): Reply {
  const { fund, name, counting } = entry;
  const { kind, day, amount } = counting;
  const body = html`${errorList(errors)}<p>Fund: ${fund.name}</p>
<p>Day: ${day}</p>
<p>Amount: ${amount === null ? "not entered" : formatMoney(amount)}</p>
<p class="note">It will no longer count, and the figures change. It stays stored and is not deleted. To undo this, enter it again.</p>${zeroValueNote(entry)}
${postForm(withdrawPath(fund.fundId, name), csrf, revision, html`<button>Withdraw</button>`)}
${backLink(fund)}`;
  return pageReply(errors === null ? 200 : 422, `Withdraw: ${entryLinkText(kind)}`, csrf, body);
}
