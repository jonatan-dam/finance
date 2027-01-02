// Shared helpers for the tests of the investment forms (src/planner-web/SPEC.md § Investment forms, T215; built by T216).
// Test code only: the paths and texts of the SPEC, written out independently of the module, and functions that open a form
// and send it. Every fund, id, day and amount is synthetic.
import { expect } from "vitest";
import type { LogEvent, WebResponse } from "../../src/planner-web/index.js"; // eslint-disable-line no-restricted-imports -- test helpers use the public API of src/planner-web
import {
  control,
  elements,
  forms,
  formTo,
  type HtmlElement,
  parsePage,
  textLines,
} from "./html.js";
import { IO } from "./investments.js";
import { fundDocs, fundPath, linksIn, nb, OVERVIEW, titleOf } from "./planner-web-investments.js";
import { hasClass, trimmed } from "./planner-web-layout.js";
import { type Fields, get, type Harness, header, post, type Session } from "./planner-web.js";

export type World = { readonly h: Harness; readonly s: Session };

/** What is stored in the examples K1 to K23: A as IO1 in "Stocks", and B as IO8 without a group. */
export const STORED = [
  ...fundDocs("A", IO.IO1.entries, "Stocks"),
  ...fundDocs("B", IO.IO8.entries),
];

// ---- Paths and texts of the SPEC ----

export const ENTRY_KINDS = [
  "opening",
  "purchase",
  "sale",
  "sale-in-full",
  "payout",
  "value",
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];
/** The seven forms. */
export const FORM_KINDS = ["new-fund", ...ENTRY_KINDS] as const;
export type FormKind = (typeof FORM_KINDS)[number];
export const MOVEMENT_KINDS = ["purchase", "sale", "sale-in-full", "payout"] as const;

export const NEW_FUND = "/investments/new-fund";
export const formPath = (kind: FormKind, fundId = "fund-a"): string =>
  kind === "new-fund" ? NEW_FUND : `${fundPath(fundId)}/enter/${kind}`;

/** The link to each form, in the order of the fund page after that of a new fund. */
export const LINK_TEXTS: Readonly<Record<FormKind, string>> = {
  "new-fund": "Add a fund",
  opening: "Opening holding",
  purchase: "Purchase",
  sale: "Sale",
  "sale-in-full": "Sale in full",
  payout: "Payout",
  value: "Value",
};
export const titleOfForm = (kind: FormKind): string =>
  kind === "new-fund" ? LINK_TEXTS[kind] : `Add: ${LINK_TEXTS[kind]}`;

export const FORM_NOTES: Readonly<Record<FormKind, string>> = {
  "new-fund": "Funds with the same group are added up together. The group can be empty.",
  opening:
    "What was paid in for the holding as it was at the end of the day. Leave the amount empty if it is not known.",
  purchase:
    "What was paid, with the fee. Use the day from which the provider shows it in the holding.",
  sale: "What was received, after the fee. Use the day from which the provider shows it in the holding.",
  "sale-in-full":
    "Use this when nothing is left of the fund. It saves the sale and a value of 0 on the same day.",
  payout: "Money that was paid out from the fund. What stayed in the fund is no payout.",
  value: "The value of the whole holding at the end of the day.",
};

export const typedNames = (kind: FormKind): readonly [string, string] =>
  kind === "new-fund" ? ["name", "group"] : ["day", "amount"];
/** The hidden field with a new id, null for a form without one. */
export const idField = (kind: FormKind): "fund_id" | "movement_id" | null => {
  if (kind === "new-fund") return "fund_id";
  return kind === "opening" || kind === "value" ? null : "movement_id";
};

/** The messages of a refused form. */
export const MESSAGES = {
  amountUnread:
    "Amount: use kroner with at most two decimals, like 1234,50, and only spaces between thousands",
  amountOfMovement: nb("Amount: it must be above 0 and at most 1 000 000 000,00 kr"),
  amountTooLarge: nb("Amount: it must be at most 1 000 000 000,00 kr"),
  day: "Day: use a day that exists, as YYYY-MM-DD, from 1900-01-01",
  future: "Day: it must not be after today",
  name: "Name: use 1 to 100 characters, without line breaks or invisible characters",
  nameTaken: "Name: another fund has this name",
  group: "Group: use at most 100 characters, without line breaks or invisible characters",
  openingTaken: "Opening holding: one is entered already",
  dayTaken: "Day: another value is entered for this day",
} as const;

export const NOT_COMPLETE = "The form was not complete, so nothing was saved. Open it again.";
export const CHANGED =
  "This entry was changed after the form was opened, so nothing was saved. Look at what counts now, and open the form again.";
export const NOT_STORED =
  "The entry could not be saved. Nothing was stored. Go back and send the form again.";

// ---- Opening and sending a form ----

/** An open form: where it goes, and its hidden fields without `csrf`. */
export type Opened = {
  readonly kind: FormKind;
  readonly path: string;
  readonly hidden: Fields;
  readonly root: HtmlElement;
};

/** The hidden fields of the one form to `path` on this page, without `csrf`. */
export function hiddenFields(root: HtmlElement, path: string): Fields {
  const inputs = elements(formTo(root, path).element, "input").filter(
    ({ attrs }) => attrs.get("type") === "hidden" && attrs.get("name") !== "csrf",
  );
  return Object.fromEntries(
    inputs.map(({ attrs }) => [attrs.get("name") ?? "", attrs.get("value") ?? ""]),
  );
}

export async function open({ h, s }: World, kind: FormKind, fundId = "fund-a"): Promise<Opened> {
  const path = formPath(kind, fundId);
  const response = await get(h, path, s);
  expect(response.status, `GET ${path}`).toBe(200);
  const root = parsePage(response.body);
  return { kind, path, hidden: hiddenFields(root, path), root };
}

/** The id that the form got; throws for a form without one. */
export function newIdOf({ kind, hidden }: Opened): string {
  const id = hidden[idField(kind) ?? ""];
  if (id === undefined) throw new Error(`the form ${kind} has no new id`);
  return id;
}

/** Sends the form with these two typed texts. `over` replaces hidden fields. */
export const send = (
  { h, s }: World,
  { kind, path, hidden }: Opened,
  [first, second]: readonly [string, string],
  over: Fields = {},
): Promise<WebResponse> => {
  const [a, b] = typedNames(kind);
  return post(h, path, { ...hidden, [a]: first, [b]: second, ...over }, s);
};

/** Typed texts that each form accepts for fund A of `STORED`. */
export const VALID: Readonly<Record<FormKind, readonly [string, string]>> = {
  "new-fund": ["Example fund C", "Bonds"],
  opening: ["2029-12-31", "5 000"],
  purchase: ["2030-06-30", "500,50"],
  sale: ["2030-04-30", "200"],
  "sale-in-full": ["2030-05-10", "1 200"],
  payout: ["2030-04-10", "30.00"],
  value: ["2030-04-30", "1200"],
};

// ---- Checks of an answer ----

/**
 * Runs `request`, and checks its status, its one log event and that the entries were read once. Gives the answer and the
 * documents of each call of `add`. Without a call of `add` that is `ok`, the stored documents are as before.
 */
export async function answerOf(
  { h }: World,
  request: () => Promise<WebResponse>,
  status: number,
  event: LogEvent | null = null,
): Promise<{ response: WebResponse; added: readonly (readonly unknown[])[] }> {
  const { investments, logs } = h;
  const before = [investments.calls.length, investments.added.length, logs.length] as const;
  const documents = [...investments.documents];
  const response = await request();
  expect(response.status).toBe(status);
  expect(logs.slice(before[2]).map((entry) => [entry.status, entry.event])).toEqual([
    [status, event],
  ]);
  const calls = investments.calls.slice(before[0]);
  expect(calls.filter((call) => call === "list")).toHaveLength(1);
  const added = investments.added.slice(before[1]);
  if (status !== 303) expect(investments.documents).toEqual(documents);
  return { response, added };
}

/** The form saves exactly these documents with one call of `add`, and leads to the page of `fundId`. */
export async function expectSaved(
  world: World,
  opened: Opened,
  typed: readonly [string, string],
  documents: readonly unknown[],
  fundId = "fund-a",
): Promise<void> {
  const older = [...world.h.investments.documents];
  const { response, added } = await answerOf(world, () => send(world, opened, typed), 303);
  expect(added).toEqual([documents]);
  expect(header(response, "location")).toBe(fundPath(fundId));
  expect(response.body).toBe("");
  expect(world.h.investments.documents).toEqual([...older, ...documents]);
}

/** The form answers as after saving, but adds nothing. */
export async function expectSavedAlready(
  world: World,
  opened: Opened,
  typed: readonly [string, string],
  fundId = "fund-a",
): Promise<void> {
  const older = [...world.h.investments.documents];
  const { response, added } = await answerOf(world, () => send(world, opened, typed), 303);
  expect(added).toEqual([]);
  expect(header(response, "location")).toBe(fundPath(fundId));
  expect(world.h.investments.documents).toEqual(older);
}

/** The lines in the box of a refused form. */
export function messagesOn(root: HtmlElement): string[] {
  const boxes = elements(root).filter((element) => hasClass(element, "errors"));
  expect(boxes).toHaveLength(1);
  return boxes.flatMap((box) => elements(box, "li").map(trimmed));
}

/** 422 with exactly these messages, and the same form with the typed text, `revision` and the id as posted. */
export async function expectRefused(
  world: World,
  opened: Opened,
  typed: readonly [string, string],
  messages: readonly string[],
): Promise<HtmlElement> {
  const { response, added } = await answerOf(world, () => send(world, opened, typed), 422);
  expect(added).toEqual([]);
  const root = parsePage(response.body);
  expect(textLines(root)).toContain("Nothing was saved.");
  expect(messagesOn(root)).toEqual(messages);
  expect(titleOf(root)).toBe(titleOfForm(opened.kind));
  expect(textLines(root)).toContain(FORM_NOTES[opened.kind]);
  const form = formTo(root, opened.path);
  expect(typedNames(opened.kind).map((name) => control(form, name).value)).toEqual(typed);
  expect(hiddenFields(root, opened.path)).toEqual(opened.hidden);
  return root;
}

/** A page with one text and one link, and no form but the logout form. */
export function expectTextPage(
  { body }: WebResponse,
  title: string,
  text: string,
  link: readonly [href: string, text: string],
): void {
  const root = parsePage(body);
  expect(titleOf(root)).toBe(title);
  expect(textLines(root)).toContain(text);
  expect(linksIn(root)).toEqual([link]);
  expect(forms(root).map(({ action }) => action)).toEqual(["/logout"]);
}
export const TO_FUND_A = [fundPath("fund-a"), "Back to the fund"] as const;
export const TO_OVERVIEW = [OVERVIEW, "All investments"] as const;
