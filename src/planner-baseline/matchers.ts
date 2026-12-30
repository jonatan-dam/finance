// How a rule of `planner_baseline` compares with one record (SPEC.md § How a rule compares, T170). Internal: not
// exported from index.ts. The only code of the module that reads a record's texts. The rewriting is the same as in
// `src/loans/payment-matchers.ts`, which exports no function for it: a change there must be made here too.
import type { RecordMatcherConfig } from "../config/index.js";
import { isNegative } from "../core/index.js";
import type { IngestRecord } from "../ingest/index.js";

type ReadRecord = Pick<IngestRecord, "accountId" | "amount" | "description" | "fields">;

/** The field names of the other party: the creditor of money out, the debtor of money in. */
const PARTY_FIELDS = {
  out: { account: "creditor_account", name: "creditor_name" },
  in: { account: "debtor_account", name: "debtor_name" },
} as const;

/** The field's value, or "" when it is absent or null. */
function fieldText({ fields }: ReadRecord, name: string): string {
  return Object.hasOwn(fields, name) ? (fields[name] ?? "") : "";
}

const ACCOUNT_SEPARATORS = /[\s.-]/g;
/** A Norwegian IBAN: `NO` and 13 digits (fact `payments.norway.iban_format`, [?] until it is checked). */
const NORWEGIAN_IBAN = /^NO[0-9]{13}$/;
const NATIONAL_ACCOUNT_DIGITS = 11;

function accountNumber(text: string): string {
  const compact = text.replace(ACCOUNT_SEPARATORS, "").toUpperCase();
  return NORWEGIAN_IBAN.test(compact) ? compact.slice(-NATIONAL_ACCOUNT_DIGITS) : compact;
}

const WHITE_SPACE = /\s+/g;

function plainText(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(WHITE_SPACE, " ").trim();
}

/** An empty part never fits: the config refuses one, and every text would contain it. */
function contains(text: string, part: string): boolean {
  const wanted = plainText(part);
  return wanted !== "" && plainText(text).includes(wanted);
}

/** True when all the fields that the matcher has fit. */
function matcherFits(matcher: RecordMatcherConfig, record: ReadRecord): boolean {
  const party = PARTY_FIELDS[isNegative(record.amount) ? "out" : "in"];
  const { account, party_account, party_name_contains, description_contains } = matcher;
  if (account !== undefined && account !== record.accountId) return false;
  if (party_account !== undefined) {
    const found = accountNumber(fieldText(record, party.account));
    if (found === "" || found !== accountNumber(party_account)) return false;
  }
  if (party_name_contains !== undefined) {
    const name = fieldText(record, party.name);
    const text = plainText(name) === "" ? record.description : name;
    if (!contains(text, party_name_contains)) return false;
  }
  return description_contains === undefined || contains(record.description, description_contains);
}

/** True when at least one matcher of the rule fits the record. */
export function ruleFits(match: readonly RecordMatcherConfig[], record: ReadRecord): boolean {
  return match.some((matcher) => matcherFits(matcher, record));
}
