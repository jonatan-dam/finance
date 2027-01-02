// The route table (SPEC § Routes) and matching (§ Request pipeline, check 2). Paths are compared exactly
// as sent: no percent-decoding and no trailing slash.

import type { IsoDate } from "../core/index.js";
import type { RouteName } from "./types.js";

type Method = "GET" | "POST";
type Route = { readonly name: RouteName; readonly method: Method; readonly path: RegExp };

/** The kinds of entry that have a form, as they stand in its path (SPEC § Investment forms; T215). */
export const ENTRY_KINDS = [
  "opening",
  "purchase",
  "sale",
  "sale-in-full",
  "payout",
  "value",
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** An entry of a fund as its path names it (SPEC § Correcting and withdrawing investments; T217). */
export type EntryName =
  | { readonly kind: "opening" }
  | { readonly kind: "movement"; readonly movementId: string }
  /** `day` has the form of a day, but need not exist. */
  | { readonly kind: "value"; readonly day: IsoDate };

const SCENARIO = String.raw`^/scenarios/(?<id>scn-[0-9a-f]{16})`;
const CHANGE = String.raw`${SCENARIO}/changes/(?<index>0|[1-9]\d*)`;
const INVESTMENT_ID = "[a-z0-9][a-z0-9-]{0,63}";
const FUND = `^/investments/funds/(?<id>${INVESTMENT_ID})`;
const NEW_FUND = /^\/investments\/new-fund$/;
const ENTRY = new RegExp(`${FUND}/enter/(?<kind>${ENTRY_KINDS.join("|")})$`);
const STORED_ENTRY = `${FUND}/(?:(?<opening>opening)|movements/(?<movementId>${INVESTMENT_ID})|values/(?<day>[0-9]{4}-[0-9]{2}-[0-9]{2}))`;
const CORRECT = new RegExp(`${STORED_ENTRY}$`);
const WITHDRAW = new RegExp(`${STORED_ENTRY}/withdraw$`);

/** In the SPEC's order: a 405 is logged as the first route of its path. */
const ROUTES: readonly Route[] = [
  { name: "login", method: "GET", path: /^\/login$/ },
  { name: "logout", method: "POST", path: /^\/logout$/ },
  { name: "style", method: "GET", path: /^\/style\.css$/ },
  { name: "list", method: "GET", path: /^\/$/ },
  { name: "create", method: "POST", path: /^\/scenarios$/ },
  { name: "show", method: "GET", path: new RegExp(`${SCENARIO}$`) },
  { name: "rename", method: "POST", path: new RegExp(`${SCENARIO}/rename$`) },
  { name: "duplicate", method: "POST", path: new RegExp(`${SCENARIO}/duplicate$`) },
  { name: "delete-confirm", method: "GET", path: new RegExp(`${SCENARIO}/delete$`) },
  { name: "delete", method: "POST", path: new RegExp(`${SCENARIO}/delete$`) },
  { name: "change-form", method: "GET", path: new RegExp(`${SCENARIO}/changes/new$`) },
  { name: "change-add", method: "POST", path: new RegExp(`${SCENARIO}/changes$`) },
  { name: "change-delete", method: "POST", path: new RegExp(`${CHANGE}/delete$`) },
  { name: "change-move", method: "POST", path: new RegExp(`${CHANGE}/move$`) },
  { name: "edits", method: "POST", path: new RegExp(`${SCENARIO}/edits$`) },
  // § Interactive pages (T039)
  { name: "client-script", method: "GET", path: /^\/client\/(?<file>[a-z-]+)\.js$/ },
  { name: "evaluation", method: "GET", path: new RegExp(`${SCENARIO}/evaluation$`) },
  { name: "preview-edits", method: "POST", path: new RegExp(`${SCENARIO}/preview/edits$`) },
  { name: "preview-change", method: "POST", path: new RegExp(`${SCENARIO}/preview/changes$`) },
  // § Investments (T141)
  { name: "investments", method: "GET", path: /^\/investments$/ },
  { name: "investment-fund", method: "GET", path: new RegExp(`${FUND}$`) },
  // § Investment forms (T215)
  { name: "investment-fund-form", method: "GET", path: NEW_FUND },
  { name: "investment-fund-add", method: "POST", path: NEW_FUND },
  { name: "investment-entry-form", method: "GET", path: ENTRY },
  { name: "investment-entry-add", method: "POST", path: ENTRY },
  // § Correcting and withdrawing investments (T217)
  { name: "investment-entry-edit-form", method: "GET", path: CORRECT },
  { name: "investment-entry-edit", method: "POST", path: CORRECT },
  { name: "investment-entry-withdraw-form", method: "GET", path: WITHDRAW },
  { name: "investment-entry-withdraw", method: "POST", path: WITHDRAW },
];

export type RouteMatch =
  | { readonly kind: "unknown-path" }
  /** A known path with another method; `allow` lists the methods it has. */
  | { readonly kind: "wrong-method"; readonly name: RouteName; readonly allow: string }
  | {
      readonly kind: "route";
      readonly name: RouteName;
      /** The scenario or fund id in the path; "" for a route without one. */
      readonly id: string;
      /** The change index in the path; 0 for a route without one. */
      readonly index: number;
      /** The file name without `.js` of a client script; "" for every other route. */
      readonly file: string;
      /** The kind of entry in the path of its form; null for every other route. */
      readonly entry: EntryKind | null;
      /** The entry that the path of a correction or a withdrawal names; null for every other route. */
      readonly stored: EntryName | null;
      readonly query: URLSearchParams;
    };

/** The entry that the parts of a path name, or null when it names none. */
function entryNameFrom(parts: Readonly<Record<string, string | undefined>>): EntryName | null {
  const { opening, movementId, day } = parts;
  if (opening !== undefined) return { kind: "opening" };
  if (movementId !== undefined) return { kind: "movement", movementId };
  return day === undefined ? null : { kind: "value", day };
}

export function matchRoute(method: string, target: string): RouteMatch {
  const [path = ""] = target.split("?", 1);
  const samePath = ROUTES.filter((route) => route.path.test(path));
  const [first] = samePath;
  if (first === undefined) return { kind: "unknown-path" };
  const route = samePath.find((r) => r.method === method);
  if (route === undefined) {
    const allow = samePath.map((r) => r.method).join(", ");
    return { kind: "wrong-method", name: first.name, allow };
  }
  const parts = route.path.exec(path)?.groups ?? {};
  const { id = "", index = "0", file = "", kind } = parts;
  const entry = ENTRY_KINDS.find((known) => known === kind) ?? null;
  const stored = entryNameFrom(parts);
  const query = new URLSearchParams(target.slice(path.length));
  return { kind: "route", name: route.name, id, index: Number(index), file, entry, stored, query };
}

/** The path of a scenario, or of something below it. */
export function scenarioPath(id: string, rest = ""): string {
  return `/scenarios/${id}${rest}`;
}

/** The path of the investment overview. */
export const INVESTMENTS_PATH = "/investments";

/** The path of the page of one fund. */
export function fundPath(fundId: string): string {
  return `${INVESTMENTS_PATH}/funds/${fundId}`;
}

/** The path of the form for a new fund. */
export const NEW_FUND_PATH = `${INVESTMENTS_PATH}/new-fund`;

/** The path of the form for a new entry of a fund. */
export function entryPath(fundId: string, kind: EntryKind): string {
  return `${fundPath(fundId)}/enter/${kind}`;
}

/** The path of the form that corrects an entry of a fund. */
export function storedEntryPath(fundId: string, name: EntryName): string {
  const path = fundPath(fundId);
  switch (name.kind) {
    case "opening":
      return `${path}/opening`;
    case "movement":
      return `${path}/movements/${name.movementId}`;
    case "value":
      return `${path}/values/${name.day}`;
  }
}

/** The path of the page that withdraws an entry of a fund. */
export function withdrawPath(fundId: string, name: EntryName): string {
  return `${storedEntryPath(fundId, name)}/withdraw`;
}
