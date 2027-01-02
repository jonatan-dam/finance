// Shared helpers for the tests that correct and withdraw investment entries (src/planner-web/SPEC.md § Correcting and
// withdrawing investments, T217; built by T218). Test code only: the paths and texts of the SPEC, written out independently
// of the module, and functions that open a form and send it. The stored documents are `STORED` of planner-web-forms.ts:
// the SPEC's `m1` is `a-m1` and its `m2` is `b-m1`. Every fund, id, day and amount is synthetic.
import { expect } from "vitest";
import type { WebResponse } from "../../src/planner-web/index.js"; // eslint-disable-line no-restricted-imports -- test helpers use the public API of src/planner-web
import { control, elements, formTo, type HtmlElement, parsePage, textLines } from "./html.js";
import {
  answerOf,
  CHANGED,
  expectTextPage,
  MESSAGES,
  messagesOn,
  STORED,
  type World,
} from "./planner-web-forms.js";
import { fundPath, titleOf } from "./planner-web-investments.js";
import { only, trimmed } from "./planner-web-layout.js";
import { type Fields, get, header, post, signedIn } from "./planner-web.js";

// ---- Paths and texts of the SPEC ----

/** An entry of `STORED`: its fund, and the end of its path. */
export type EntryPath = readonly [fundId: string, entry: string];
export const PURCHASE_A: EntryPath = ["fund-a", "movements/a-m1"];
export const VALUE_A: EntryPath = ["fund-a", "values/2030-01-31"];
export const NEWEST_A: EntryPath = ["fund-a", "values/2030-02-28"];
export const OPENING_B: EntryPath = ["fund-b", "opening"];
/** One entry of each kind. */
export const ENTRIES = [PURCHASE_A, VALUE_A, OPENING_B] as const;

export type Action = "correct" | "withdraw";
export const ACTIONS = ["correct", "withdraw"] as const;

export const pathOf = ([fundId, entry]: EntryPath, action: Action = "correct"): string =>
  `${fundPath(fundId)}/${entry}${action === "withdraw" ? "/withdraw" : ""}`;

export const FUND_MESSAGE = "Fund: choose a fund from the list";
export const TYPE_MESSAGE = "Type: choose a type from the list";
/** Every message that a form of this section can have. */
export const CORRECTION_MESSAGES: readonly string[] = [
  MESSAGES.amountUnread,
  MESSAGES.amountOfMovement,
  MESSAGES.amountTooLarge,
  MESSAGES.day,
  MESSAGES.future,
  MESSAGES.dayTaken,
  FUND_MESSAGE,
  TYPE_MESSAGE,
];

export const WITHDRAW_NOTE =
  "It will no longer count, and the figures change. It stays stored and is not deleted. To undo this, enter it again.";
export const ZERO_NOTE =
  "A value of 0 is entered for the same day. If the fund was not sold in full, correct or withdraw that value too.";

// ---- Opening and sending a form ----

/** A signed-in session with the 8 documents of `STORED`, and those of `more`. */
export const worldWith = (...more: readonly unknown[]): Promise<World> =>
  signedIn({ investments: [...STORED, ...more] });

/** Stores more documents, as another page does. */
export const addTo = ({ h }: World, ...documents: readonly unknown[]): void => {
  h.investments.documents = [...h.investments.documents, ...documents];
};

/** An open form: where it goes, and every field of it but `csrf`, as it was filled in. */
export type OpenedCorrection = {
  readonly fundId: string;
  readonly path: string;
  readonly fields: Fields;
  readonly root: HtmlElement;
};

export async function openForm(
  { h, s }: World,
  entry: EntryPath,
  action: Action = "correct",
): Promise<OpenedCorrection> {
  const path = pathOf(entry, action);
  const response = await get(h, path, s);
  expect(response.status, `GET ${path}`).toBe(200);
  const root = parsePage(response.body);
  const fields = Object.fromEntries(
    formTo(root, path)
      .controls.filter(({ name }) => name !== "csrf")
      .map(({ name, value }) => [name, value]),
  );
  return { fundId: entry[0], path, fields, root };
}

/** Sends the form as it was filled in, apart from the fields in `typed`. */
export const sendForm = (
  { h, s }: World,
  { path, fields }: OpenedCorrection,
  typed: Fields = {},
): Promise<WebResponse> => post(h, path, { ...fields, ...typed }, s);

// ---- Checks of an answer ----

/** 303 to the page of `toFund`, and exactly these documents with one call of `add`. */
export async function expectStored(
  world: World,
  opened: OpenedCorrection,
  typed: Fields,
  documents: readonly unknown[],
  toFund = opened.fundId,
): Promise<void> {
  const older = [...world.h.investments.documents];
  const { response, added } = await answerOf(world, () => sendForm(world, opened, typed), 303);
  expect(added).toEqual([documents]);
  expect(header(response, "location")).toBe(fundPath(toFund));
  expect(response.body).toBe("");
  expect(world.h.investments.documents).toEqual([...older, ...documents]);
}

/** 303 to the page of `toFund` as after saving, and nothing is added. */
export async function expectNothingToStore(
  world: World,
  opened: OpenedCorrection,
  typed: Fields = {},
  toFund = opened.fundId,
): Promise<void> {
  const older = [...world.h.investments.documents];
  const { response, added } = await answerOf(world, () => sendForm(world, opened, typed), 303);
  expect(added).toEqual([]);
  expect(header(response, "location")).toBe(fundPath(toFund));
  expect(world.h.investments.documents).toEqual(older);
}

/** 409 with the page "Not saved" and the link to the fund in the path; nothing is added. */
export async function expectChanged(
  world: World,
  opened: OpenedCorrection,
  typed: Fields = {},
): Promise<void> {
  const { response, added } = await answerOf(world, () => sendForm(world, opened, typed), 409);
  expect(added).toEqual([]);
  expectTextPage(response, "Not saved", CHANGED, [fundPath(opened.fundId), "Back to the fund"]);
}

/** The one element with this name in the form to `path`. */
export const fieldOf = (root: HtmlElement, path: string, name: string): HtmlElement =>
  only(
    elements(formTo(root, path).element).filter((e) => e.attrs.get("name") === name),
    `field ${name}`,
  );

export type Option = readonly [value: string, text: string];
/** The options of a `select`, and the values of those that are selected. */
export function optionsOf(
  root: HtmlElement,
  path: string,
  name: string,
): { readonly options: readonly Option[]; readonly selected: readonly string[] } {
  const field = fieldOf(root, path, name);
  expect(field.tag, name).toBe("select");
  const found = elements(field, "option");
  const valueOf = (option: HtmlElement): string => option.attrs.get("value") ?? "no value";
  return {
    options: found.map((option) => [valueOf(option), trimmed(option)]),
    selected: found.filter(({ attrs }) => attrs.has("selected")).map(valueOf),
  };
}

/**
 * 422 with exactly these messages, and the same form again: its title, the typed text, the choices and `revision` as posted.
 * A posted fund or type that is no option gives the first option "Choose a fund" or "Choose a type", selected, and is not
 * among the options.
 */
export async function expectFormAgain(
  world: World,
  opened: OpenedCorrection,
  typed: Fields,
  messages: readonly string[],
): Promise<HtmlElement> {
  const { response, added } = await answerOf(world, () => sendForm(world, opened, typed), 422);
  expect(added).toEqual([]);
  const root = parsePage(response.body);
  expect(textLines(root)).toContain("Nothing was saved.");
  expect(messagesOn(root)).toEqual(messages);
  expect(titleOf(root)).toBe(titleOf(opened.root));
  const form = formTo(root, opened.path);
  const sent: Fields = { ...opened.fields, ...typed };
  expect(form.controls.map(({ name }) => name)).toEqual(
    formTo(opened.root, opened.path).controls.map(({ name }) => name),
  );
  for (const name of Object.keys(opened.fields)) {
    const text = sent[name] ?? "";
    if (name !== "fund" && name !== "type") {
      expect(control(form, name).value, name).toBe(text);
      continue;
    }
    const before = optionsOf(opened.root, opened.path, name).options;
    const isOption = before.some(([value]) => value === text);
    expect(optionsOf(root, opened.path, name), name).toEqual({
      options: isOption ? before : [["", `Choose a ${name}`], ...before],
      selected: [isOption ? text : ""],
    });
  }
  return root;
}
