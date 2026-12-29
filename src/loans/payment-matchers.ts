// The rules of `loans[].detection` against one stored record (SPEC.md § How a matcher compares, T147).
// Internal: not exported from index.ts. The only code of the module that reads a record's texts. It
// returns names of matchers, never a text (SPEC § Privacy of payment detection).
import type { LoanConfig } from "../config/index.js";
import type { LoanMatcher, LoanPaymentKind, LoanPaymentRecord } from "./types.js";

/** `not-found`: the record does not hold what is needed to tell. */
type Answer = "fits" | "differs" | "not-found";

/** One matcher: the config value and the record in, one answer out. */
type Matcher = (rule: string, record: LoanPaymentRecord, kind: LoanPaymentKind) => Answer;

/** The field names of the other party: the creditor of a payment, the debtor of a return. */
const PARTY_FIELDS = {
  payment: { account: "creditor_account", name: "creditor_name" },
  return: { account: "debtor_account", name: "debtor_name" },
} as const;

/** The field's value, or "" when it is absent or null. */
function fieldText(record: LoanPaymentRecord, name: string): string {
  return Object.hasOwn(record.fields, name) ? (record.fields[name] ?? "") : "";
}

// ---- payee_account ----

const ACCOUNT_SEPARATORS = /[\s.-]/g;
/** A Norwegian IBAN: `NO` and 13 digits (fact `payments.norway.iban_format`, [?] until it is checked). */
const NORWEGIAN_IBAN = /^NO[0-9]{13}$/;
const NATIONAL_ACCOUNT_DIGITS = 11;

function accountNumber(text: string): string {
  const compact = text.replace(ACCOUNT_SEPARATORS, "").toUpperCase();
  return NORWEGIAN_IBAN.test(compact) ? compact.slice(-NATIONAL_ACCOUNT_DIGITS) : compact;
}

const matchAccount: Matcher = (rule, record, kind) => {
  const wanted = accountNumber(rule);
  const found = accountNumber(fieldText(record, PARTY_FIELDS[kind].account));
  if (wanted === "" || found === "") return "not-found";
  return wanted === found ? "fits" : "differs";
};

// ---- kid ----

const WHITE_SPACE = /\s+/g;
/**
 * Anchored at the start only: in Node 26.13.1 the same class before `$` misses a character of two code
 * units, so the character before a place is taken out first.
 */
const STARTS_WITH_LETTER_OR_DIGIT = /^[\p{L}\p{N}]/u;
/** The most code units that one character has. */
const CHARACTER_UNITS = 2;

/** True when `text` holds `wanted` at one place at least without a letter or digit next to it. */
function standsAlone(text: string, wanted: string): boolean {
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const end = at + wanted.length;
    const before = Array.from(text.slice(Math.max(0, at - CHARACTER_UNITS), at)).at(-1) ?? "";
    const after = text.slice(end, end + CHARACTER_UNITS);
    if (![before, after].some((next) => STARTS_WITH_LETTER_OR_DIGIT.test(next))) return true;
  }
  return false;
}

/** Never `differs`: no field says that a text is a KID, so a text without this one shows nothing. */
const matchKid: Matcher = (rule, record) => {
  const wanted = rule.replace(WHITE_SPACE, "").toLowerCase();
  if (wanted === "") return "not-found";
  return standsAlone(record.description.toLowerCase(), wanted) ? "fits" : "not-found";
};

// ---- payee_name_contains ----

function plainName(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(WHITE_SPACE, " ").trim();
}

const matchName: Matcher = (rule, record, kind) => {
  const wanted = plainName(rule);
  if (wanted === "") return "not-found";
  const name = plainName(fieldText(record, PARTY_FIELDS[kind].name));
  if (name !== "") return name.includes(wanted) ? "fits" : "differs";
  return plainName(record.description).includes(wanted) ? "fits" : "not-found";
};

// ---- All matchers of a loan together ----

/** In the order of `notFound`. */
const MATCHERS: readonly (readonly [LoanMatcher, Matcher])[] = [
  ["payee_account", matchAccount],
  ["kid", matchKid],
  ["payee_name_contains", matchName],
];

/**
 * The loan's matchers that find nothing in the record: `[]` when the record fits completely, some of
 * them when it fits in part, and null when it has nothing to do with the loan.
 */
export function matchersNotFound(
  loan: LoanConfig,
  record: LoanPaymentRecord,
  kind: LoanPaymentKind,
): readonly LoanMatcher[] | null {
  const notFound: LoanMatcher[] = [];
  let oneFits = false;
  for (const [name, match] of MATCHERS) {
    const rule = loan.detection[name];
    if (rule === undefined) continue;
    const answer = match(rule, record, kind);
    if (answer === "differs") return null;
    if (answer === "fits") oneFits = true;
    else notFound.push(name);
  }
  return oneFits ? notFound : null;
}
