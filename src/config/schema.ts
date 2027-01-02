// Instance-config zod schema (SPEC.md § Instance config › Validation rules).
// Strict objects at every level; every rule carries a fixed message naming the rule (plan D2).
// Cross-field and cross-reference rules live in rules.ts, because zod skips object refinements once
// an object has an issue (plan D1).

import * as z from "zod";
import {
  compareRates,
  isMoney,
  type Money,
  parsePercent,
  type Rate,
  type RoundingMode,
  ZERO,
} from "../core/index.js";
import type { SecretRef } from "./types.js";

/** Id pattern for banks, accounts, loans and profile keys (SPEC). */
export const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
/**
 * Fact-id pattern, copied from src/facts/SPEC.md § Fact validation rules, because config may not
 * import facts.
 */
export const FACT_ID_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9][a-z0-9_-]*)*$/;
/** `secret:<name>` (SPEC); rules.ts compares only references that match it (T117). */
export const SECRET_REF_PATTERN = /^secret:[a-z0-9][a-z0-9-]*$/;
/** Non-negative decimal string; the sign and exponent forms are rejected before parsePercent. */
const DECIMAL_PATTERN = /^[0-9]+(\.[0-9]+)?$/;
/** HH:MM, 00:00–23:59 (SPEC). */
export const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
/** A time-zone name starts with a letter; rejects offset forms like "+01:00" (plan D4). */
const ZONE_NAME_PATTERN = /^[A-Za-z]/;

/** Schema bounds from the SPEC (not rates, limits or tax values). */
const MIN_INCOME_YEAR = 2000;
const MAX_INCOME_YEAR = 2100;
const MIN_PAYMENT_DAY = 1;
const MAX_PAYMENT_DAY = 31;
const FIRST_MONTH = 1;
const LAST_MONTH = 12;
/** The two months a payer may choose for half withholding (SPEC, T003). */
const HALF_TAX_MONTHS = [11, 12] as const;
/** SPEC default for `tax.holiday_pay_month`: a common choice [U], not a rule. */
export const DEFAULT_HOLIDAY_PAY_MONTH = 6;
/** The five core rounding modes a loan may use for its monthly interest (SPEC, T033). */
const ROUNDING_MODES = [
  "half-away-from-zero",
  "half-even",
  "floor",
  "ceil",
  "toward-zero",
] as const satisfies readonly RoundingMode[];
/** SPEC default for `loans[].interest_rounding` (T033). */
const DEFAULT_INTEREST_ROUNDING: RoundingMode = "half-away-from-zero";
/**
 * SPEC default for `loans[].max_schedule_rows` (T033): a calculation convention, not a public fact.
 * It repeats DEFAULT_LOAN_CONVENTIONS.maxRows in src/loans, because config may not import loans; the
 * loans tests check that the two stay equal.
 */
const DEFAULT_MAX_SCHEDULE_ROWS = 1200;
/** The two rules after an extra payment (SPEC, T038); calculation options, not rates or limits. */
const AFTER_EXTRA_PAYMENT = ["keep-term", "keep-payment"] as const;
/** SPEC default for `loans[].after_extra_payment` (T038). */
const DEFAULT_AFTER_EXTRA_PAYMENT = "keep-term";
/** The two rules after payment holidays (SPEC, T038). */
const AFTER_PAYMENT_HOLIDAY = ["extend", "keep-end"] as const;
/** SPEC default for `loans[].after_payment_holiday` (T038). */
const DEFAULT_AFTER_PAYMENT_HOLIDAY = "extend";
/** The two kinds of payment holiday (SPEC, T038); no default. */
const HOLIDAY_KINDS = ["principal", "full"] as const;
/** The only config version (SPEC). */
const CONFIG_VERSION = 1;

/** The only host allowed over plain http (SPEC). */
const LOCAL_HOST = "localhost";

const id = z.string({ error: "must be an id string" }).regex(ID_PATTERN, {
  error: "must match the id pattern",
});

const nonEmpty = (what: string) =>
  z.string({ error: `${what} must be a string` }).min(1, { error: `${what} must not be empty` });

function moneySchema(positive: boolean) {
  return z.custom<Money>((x) => isMoney(x) && (positive ? x > 0 : x >= 0), {
    error: positive
      ? "must be a positive integer amount in øre"
      : "must be a non-negative integer amount in øre",
  });
}
const money = moneySchema(false);
const positiveMoney = moneySchema(true);

const rate = z
  .string({ error: "rate must be a decimal string in percent" })
  .regex(DECIMAL_PATTERN, { error: "rate must be a non-negative decimal string in percent" })
  .transform((s, ctx): Rate => {
    const parsed = parsePercent(s);
    if (!parsed.ok) {
      ctx.addIssue({ code: "custom", message: "rate must be a decimal string in percent" });
      return z.NEVER;
    }
    return parsed.value;
  });

/**
 * Upper bound of a savings share (T014 D3) and of a loan's own share of interest (T207): 100 %, the
 * whole. A SPEC range bound on a share, not a fact.
 */
const HUNDRED_PERCENT: Rate = (() => {
  const parsed = parsePercent("100");
  if (!parsed.ok) throw new Error("internal: the 100 % bound does not parse");
  return parsed.value;
})();

const SHARE_MESSAGE = "percent must be a decimal string from 0 to 100";
const percentShare = rate.refine((r) => compareRates(r, HUNDRED_PERCENT) <= 0, {
  error: SHARE_MESSAGE,
});

const secretRef = z
  .string({ error: "must be a secret reference secret:<name>" })
  .regex(SECRET_REF_PATTERN, { error: "must be a secret reference secret:<name>" })
  .transform((s) => s as SecretRef);

const isoDate = z.iso.date({ error: "must be a valid date YYYY-MM-DD" });

/** True when `x` passes the schema's date rule; rules.ts compares only such dates (T038). */
export function isValidIsoDate(x: unknown): x is string {
  return isoDate.safeParse(x).success;
}

const int = (min: number, max: number | undefined, message: string) => {
  const base = z.int({ error: message }).min(min, { error: message });
  return max === undefined ? base : base.max(max, { error: message });
};

function isKnownTimeZone(zone: string): boolean {
  if (!ZONE_NAME_PATTERN.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const MAX_TCP_PORT = 65535;
const PORT_PATTERN = /^[1-9][0-9]{0,4}$/;

/** A port as written: decimal 1–65535, no leading zero (SPEC; allowed_hosts and the URL fields). */
function isDecimalPort(s: string): boolean {
  return PORT_PATTERN.test(s) && Number(s) <= MAX_TCP_PORT;
}

function parseUrl(s: string): URL | undefined {
  try {
    return new URL(s);
  } catch {
    return undefined;
  }
}

/** https, or http only for localhost; no user info (shared by server_url and redirect_url). */
function isHttpsOrLocalNoUserInfo(url: URL): boolean {
  // A credential must never sit inline (security round 1).
  if (url.username !== "" || url.password !== "") return false;
  return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === LOCAL_HOST);
}

/**
 * Only U+0021–U+007E: ASCII with no whitespace or control character (SPEC, T020 D1, T030). Other
 * characters are written as `xn--` in a host and percent-encoded in a path or query.
 */
const URL_TEXT_PATTERN = /^[!-~]*$/;

/** Characters that never belong in a configured URL as written, query included (SPEC, T020, T028). */
const URL_FORBIDDEN_CHARS = ["#", "@", "\\"] as const;
/** server_url takes no query either, so `?` is forbidden there too. */
const SERVER_URL_FORBIDDEN_CHARS = [...URL_FORBIDDEN_CHARS, "?"] as const;
const HTTPS_PREFIX = "https://";
const LOCAL_HTTP_PREFIX = `http://${LOCAL_HOST}`;

/**
 * Exact lower-case prefix: `https://` not followed by `/`, or `http://localhost` then end, `:`, `/` or
 * `?`. The `?` matters only for redirect_url; server_url rejects it through its forbidden characters.
 */
function hasAllowedUrlPrefix(s: string): boolean {
  if (s.startsWith(HTTPS_PREFIX)) {
    const next = s.charAt(HTTPS_PREFIX.length);
    return next !== "" && next !== "/";
  }
  if (s.startsWith(LOCAL_HTTP_PREFIX)) {
    const next = s.charAt(LOCAL_HTTP_PREFIX.length);
    return next === "" || next === ":" || next === "/" || next === "?";
  }
  return false;
}

/**
 * Authority as written, after an allowed prefix (SPEC, T030): no `%`, because the parser decodes it in
 * a host, and after the host either nothing or `:` and a port. The parsed URL cannot be used here: it
 * drops an empty port, leading zeros and a default port. `new URL` still validates the host itself.
 */
function hasAllowedAuthority(s: string): boolean {
  const afterScheme = s.slice(s.indexOf("//") + 2);
  const end = afterScheme.search(/[/?]/);
  const authority = end === -1 ? afterScheme : afterScheme.slice(0, end);
  if (authority.includes("%")) return false;

  let hostEnd: number;
  if (authority.startsWith("[")) {
    const close = authority.indexOf("]");
    if (close === -1) return false;
    hostEnd = close + 1;
  } else {
    const colon = authority.indexOf(":");
    hostEnd = colon === -1 ? authority.length : colon;
  }
  const rest = authority.slice(hostEnd);
  return rest === "" || (rest.startsWith(":") && isDecimalPort(rest.slice(1)));
}

/**
 * Raw-string checks before parsing, because the URL parser silently repairs such input (T020 D1,
 * T030). Shared by server_url and redirect_url.
 */
function isAllowedUrlText(s: string, forbiddenChars: readonly string[]): boolean {
  if (!URL_TEXT_PATTERN.test(s)) return false;
  if (forbiddenChars.some((c) => s.includes(c))) return false;
  return hasAllowedUrlPrefix(s) && hasAllowedAuthority(s);
}

function isAllowedServerUrl(s: string): boolean {
  if (!isAllowedUrlText(s, SERVER_URL_FORBIDDEN_CHARS)) return false;
  const url = parseUrl(s);
  if (url === undefined) return false;
  // No query or fragment either.
  if (url.search !== "" || url.hash !== "") return false;
  return isHttpsOrLocalNoUserInfo(url);
}

/**
 * Consent redirect URL (T011, T028): the server_url rule, but a query string is allowed. Rejecting any
 * `#` in the raw string also guarantees an empty `hash`.
 */
function isAllowedRedirectUrl(s: string): boolean {
  if (!isAllowedUrlText(s, URL_FORBIDDEN_CHARS)) return false;
  const url = parseUrl(s);
  return url !== undefined && isHttpsOrLocalNoUserInfo(url);
}

/** Two upper-case letters; format only (SPEC, T011). */
const COUNTRY_PATTERN = /^[A-Z]{2}$/;

/** The aggregator's institution key (T011); required or forbidden by adapter in rules.ts. */
const aspsp = z.strictObject({
  name: nonEmpty("aspsp.name"),
  country: z
    .string({ error: "country must be a string" })
    .regex(COUNTRY_PATTERN, { error: "country must be two upper-case letters" }),
});

/** Name of a bank within its group (SPEC, T154); it may stand in an address, so the whole string counts. */
const BANK_KEY_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const BANK_KEY_MESSAGE = "bank_key must be 1 to 64 characters from A-Z, a-z, 0-9, ., _ and -";

const bank = z.strictObject({
  id,
  adapter: z.enum(["sb1", "enable-banking"], { error: "adapter must be sb1 or enable-banking" }),
  institution: nonEmpty("institution"),
  profile: id.nullable(),
  credentials_ref: secretRef,
  aspsp: aspsp.exactOptional(),
  // Forbidden on an enable-banking bank; checked in rules.ts.
  bank_key: z
    .string({ error: BANK_KEY_MESSAGE })
    .regex(BANK_KEY_PATTERN, { error: BANK_KEY_MESSAGE })
    .exactOptional(),
});

/** Per-bank override of the ingest matching defaults (T010); non-emptiness is checked in rules.ts. */
const pendingMatch = z.strictObject({
  window_days: int(0, undefined, "window_days must be an integer ≥ 0").exactOptional(),
  amount_tolerance_ore: money.exactOptional(),
});

/** How to read the bank's balance (T087); no default, because a guessed sign turns an amount round. */
const balanceCheck = z.strictObject(
  {
    includes_pending: z.boolean({ error: "must be true or false" }),
    sign: z.enum(["owed_negative", "owed_positive"], {
      error: "sign must be owed_negative or owed_positive",
    }),
  },
  { error: "balance_check must be an object with includes_pending and sign" },
);

const profile = z.strictObject({
  consent_days: int(1, undefined, "consent_days must be an integer ≥ 1"),
  dedup_fields: z
    .array(nonEmpty("dedup field"), { error: "dedup_fields must be a list" })
    .min(1, { error: "dedup_fields must not be empty" }),
  pending_has_stable_id: z.boolean({ error: "must be true or false" }),
  amount_sign: z.enum(["debit_negative", "debit_positive"], {
    error: "amount_sign must be debit_negative or debit_positive",
  }),
  booking_date_field: nonEmpty("booking_date_field"),
  stable_id_field: nonEmpty("stable_id_field").exactOptional(),
  pending_match: pendingMatch.exactOptional(),
  balance_type: nonEmpty("balance_type").exactOptional(),
  balance_check: balanceCheck.exactOptional(),
});

/** Where an account goes in Actual (T060); a repeated account_id is checked in rules.ts. */
const accountActual = z.strictObject(
  { account_id: nonEmpty("account_id"), start_date: isoDate },
  { error: "actual must be an object with account_id and start_date" },
);

const account = z.strictObject({
  id,
  bank: id,
  nickname: nonEmpty("nickname"),
  kind: z.enum(["checking", "savings", "credit_card", "other"], {
    error: "kind must be checking, savings, credit_card or other",
  }),
  on_budget: z.boolean({ error: "must be true or false" }),
  actual: accountActual.exactOptional(),
  balance_check_from: isoDate.exactOptional(),
});

const loanRate = z.discriminatedUnion(
  "source",
  [
    z.strictObject({
      source: z.literal("fact"),
      fact_prefix: z
        .string({ error: "fact_prefix must be a fact id" })
        .regex(FACT_ID_PATTERN, { error: "fact_prefix must match the fact-id pattern" }),
    }),
    z.strictObject({ source: z.literal("config"), value: rate }),
  ],
  { error: "rate.source must be fact or config" },
);

const detection = z.strictObject({
  from_account: id,
  payee_account: nonEmpty("payee_account").exactOptional(),
  kid: nonEmpty("kid").exactOptional(),
  payee_name_contains: nonEmpty("payee_name_contains").exactOptional(),
});

/** A planned extra principal payment (T038). */
const extraPayment = z.strictObject(
  { date: isoDate, amount_ore: positiveMoney },
  { error: "extra payment must be an object with date and amount_ore" },
);

/** A planned payment holiday (T038); the order of from and to is checked in rules.ts. */
const paymentHoliday = z.strictObject(
  {
    from: isoDate,
    to: isoDate,
    kind: z.enum(HOLIDAY_KINDS, { error: "kind must be principal or full" }),
  },
  { error: "payment holiday must be an object with from, to and kind" },
);

const loan = z.strictObject({
  id,
  nickname: nonEmpty("nickname"),
  kind: z.enum(["student", "mortgage", "other"], {
    error: "kind must be student, mortgage or other",
  }),
  amortisation: z.enum(["annuity", "serial"], { error: "amortisation must be annuity or serial" }),
  rate: loanRate,
  principal_ore: positiveMoney.exactOptional(),
  term_months: int(1, undefined, "term_months must be an integer ≥ 1").exactOptional(),
  start_date: isoDate.exactOptional(),
  monthly_payment_ore: positiveMoney.exactOptional(),
  fees_per_payment_ore: money.default(ZERO),
  payment_day: int(MIN_PAYMENT_DAY, MAX_PAYMENT_DAY, "payment_day must be an integer from 1 to 31"),
  interest_rounding: z
    .enum(ROUNDING_MODES, {
      error: "interest_rounding must be half-away-from-zero, half-even, floor, ceil or toward-zero",
    })
    .default(DEFAULT_INTEREST_ROUNDING),
  max_schedule_rows: int(1, undefined, "max_schedule_rows must be an integer ≥ 1").default(
    DEFAULT_MAX_SCHEDULE_ROWS,
  ),
  after_extra_payment: z
    .enum(AFTER_EXTRA_PAYMENT, { error: "after_extra_payment must be keep-term or keep-payment" })
    .default(DEFAULT_AFTER_EXTRA_PAYMENT),
  after_payment_holiday: z
    .enum(AFTER_PAYMENT_HOLIDAY, { error: "after_payment_holiday must be extend or keep-end" })
    .default(DEFAULT_AFTER_PAYMENT_HOLIDAY),
  // Function defaults: every parse gets a fresh list, so deepFreeze never freezes a shared value.
  extra_payments: z
    .array(extraPayment, { error: "extra_payments must be a list" })
    .default(() => []),
  payment_holidays: z
    .array(paymentHoliday, { error: "payment_holidays must be a list" })
    .default(() => []),
  detection,
  balance_entry: z.literal("monthly_manual", { error: "balance_entry must be monthly_manual" }),
  balance_tolerance_ore: money.default(ZERO),
  // Null means unknown (T207): a missing share is never read as 100.
  own_interest_percent: percentShare.nullable().default(null),
});

/**
 * Expected amounts for the tax projection (T207). No default inside: an unknown amount is written as
 * null, so a forgotten one is an issue.
 */
const taxProjection = z.strictObject(
  {
    as_of: isoDate,
    monthly_wages_ore: money.nullable(),
    holiday_month_wages_ore: money.nullable(),
    holiday_pay_base_ore: money.nullable(),
  },
  { error: "projection must be null or an object with as_of and the three amounts" },
);

const tax = z.strictObject({
  income_year: int(
    MIN_INCOME_YEAR,
    MAX_INCOME_YEAR,
    "income_year must be a year from 2000 to 2100",
  ),
  withholding: z.enum(["table", "percent"], { error: "withholding must be table or percent" }),
  table_number: nonEmpty("table_number").exactOptional(),
  withholding_percent: rate.exactOptional(),
  finnmark_zone: z.boolean({ error: "must be true or false" }),
  holiday_pay_rate: rate,
  expected_interest_ore: money.nullable(),
  card_interest_ore: money.nullable().default(null),
  holiday_pay_month: int(
    FIRST_MONTH,
    LAST_MONTH,
    "holiday_pay_month must be an integer from 1 to 12",
  ).default(DEFAULT_HOLIDAY_PAY_MONTH),
  half_tax_month: z.union([z.literal(HALF_TAX_MONTHS[0]), z.literal(HALF_TAX_MONTHS[1])], {
    error: "half_tax_month must be 11 or 12",
  }),
  holiday_pay_rule: z.enum(["holiday-pay-exempt", "month-pay-exempt"], {
    error: "holiday_pay_rule must be holiday-pay-exempt or month-pay-exempt",
  }),
  projection: taxProjection.nullable().default(null),
});

/**
 * Largest day count in `ingest.fetch` (T066): a technical range bound from the SPEC that keeps date
 * arithmetic valid and retention finite. Like MAX_STEP_TIMEOUT_MS, not a bank's limit, a rate or a
 * tax value.
 */
const MAX_FETCH_DAYS = 3650;

/** Settings of the scheduled import (T066); all three are required and none has a default. */
const ingestFetch = z.strictObject(
  {
    overlap_days: int(0, MAX_FETCH_DAYS, "overlap_days must be an integer from 0 to 3650"),
    first_fetch_days: int(1, MAX_FETCH_DAYS, "first_fetch_days must be an integer from 1 to 3650"),
    raw_retention_days: int(
      1,
      MAX_FETCH_DAYS,
      "raw_retention_days must be an integer from 1 to 3650",
    ),
  },
  {
    error: "fetch must be an object with overlap_days, first_fetch_days and raw_retention_days",
  },
);

/** Instance-wide pending-to-booked matching settings (T010) and the import settings (T066). */
const ingest = z.strictObject({
  pending_match_window_days: int(0, undefined, "pending_match_window_days must be an integer ≥ 0"),
  pending_amount_tolerance_ore: money,
  pending_stale_after_days: int(1, undefined, "pending_stale_after_days must be an integer ≥ 1"),
  fetch: ingestFetch.exactOptional(),
});

const sync = z.strictObject({
  times: z
    .array(
      z
        .string({ error: "time must be HH:MM" })
        .regex(TIME_PATTERN, { error: "time must be HH:MM from 00:00 to 23:59" }),
      { error: "times must be a list" },
    )
    .min(1, { error: "times must not be empty" }),
  timezone: z
    .string({ error: "timezone must be a time-zone name" })
    .refine(isKnownTimeZone, { error: "timezone must be a time-zone name the runtime accepts" }),
  // No default and no upper bound: the import run compares it with the fact (SPEC, T066).
  max_fetches_per_day: int(
    1,
    undefined,
    "max_fetches_per_day must be a safe integer ≥ 1",
  ).exactOptional(),
});

const hosting = z.strictObject({
  access: z.literal("vpn-only", { error: "access must be vpn-only" }),
});

/**
 * Largest `alerts.import_max_age_days` (SPEC § Import age, T106): a technical range bound, not a bank's
 * limit, a rate or a tax value. Independent of MAX_FETCH_DAYS, which belongs to `ingest.fetch`.
 */
const MAX_IMPORT_AGE_DAYS = 3650;

/** `alerts.import_max_age_days` when absent (SPEC § Import age, T106): a setting of the app, not a public fact. */
const DEFAULT_IMPORT_MAX_AGE_DAYS = 3;

/**
 * Limits of `alerts.mail_server` (SPEC § Alert mail server, T162): technical limits of the app and the
 * protocols, not rates, limits or tax values. The patterns cover the whole string, so no line break can
 * reach the mail protocol.
 */
const MIN_TCP_PORT = 1;
const MAX_MAIL_ADDRESS_LENGTH = 254;
/** User name for the login: 1 to 254 characters from U+0021 to U+007E. */
const MAIL_USER_PATTERN = /^[!-~]{1,254}$/;
/** The part of a sender address before the `@`; dots may be anywhere. */
const MAIL_LOCAL_PART_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;

/**
 * Mail host name (SPEC, T162): at least two lower-case labels, the last not only digits. Stricter than
 * isAllowedHostEntry, which also allows one label, a port and an IPv4 address.
 */
function isMailHostName(s: string): boolean {
  if (s.length > MAX_HOST_LENGTH) return false;
  const labels = s.split(".");
  return (
    labels.length >= 2 &&
    labels.every((l) => LABEL_PATTERN.test(l)) &&
    !ALL_DIGITS_PATTERN.test(labels.at(-1) ?? "")
  );
}

/** Sender address (SPEC, T162): a plain address, with no display name, quotes or white space. */
function isSenderAddress(s: string): boolean {
  if (s.length > MAX_MAIL_ADDRESS_LENGTH) return false;
  const parts = s.split("@");
  if (parts.length !== 2) return false;
  const [local = "", domain = ""] = parts;
  // Only ASCII letters: toLowerCase on the whole text would turn U+212A into an allowed "k".
  const lowerCaseDomain = domain.replace(/[A-Z]/g, (c) => c.toLowerCase());
  return MAIL_LOCAL_PART_PATTERN.test(local) && isMailHostName(lowerCaseDomain);
}

/** A string with one rule and one message, so a wrong value gives one issue whatever is wrong. */
const mailText = (isAllowed: (s: string) => boolean, message: string) =>
  z.string({ error: message }).refine(isAllowed, { error: message });

/**
 * The mail submission server for alerts (T162); every field is required and none has a default. That
 * password_ref names a secret of its own is checked in rules.ts.
 */
const mailServer = z.strictObject(
  {
    host: mailText(
      isMailHostName,
      "host must be a lower-case DNS name with at least two labels, and no port or IP address",
    ),
    port: int(MIN_TCP_PORT, MAX_TCP_PORT, "port must be an integer from 1 to 65535"),
    user: mailText(
      (s) => MAIL_USER_PATTERN.test(s),
      "user must be 1 to 254 ASCII characters with no white space or control character",
    ),
    from: mailText(
      isSenderAddress,
      "from must be a plain e-mail address in ASCII characters, with no display name",
    ),
    password_ref: secretRef,
  },
  { error: "mail_server must be an object with host, port, user, from and password_ref" },
);

const alerts = z.strictObject({
  channel: z.literal("email", { error: "channel must be email" }),
  to: z.email({ error: "to must be a valid e-mail address" }),
  consent_warn_days: z
    .array(int(1, undefined, "consent_warn_days entries must be integers ≥ 1"), {
      error: "consent_warn_days must be a list",
    })
    .min(1, { error: "consent_warn_days must not be empty" }),
  balance_mismatch_tolerance_ore: money,
  tax_card_gap_ore: money,
  // Only an absent field gives the default; 0 and null are rejected, never read as "off" (T106).
  import_max_age_days: int(
    1,
    MAX_IMPORT_AGE_DAYS,
    "import_max_age_days must be an integer from 1 to 3650",
  ).default(DEFAULT_IMPORT_MAX_AGE_DAYS),
  // No default: null and {} are rejected, never read as "no mail server" (T162).
  mail_server: mailServer.exactOptional(),
});

/**
 * Largest `actual.step_timeout_ms` (T060): the largest timer delay (`src/actual-sync/SPEC.md` § Library
 * process). A SPEC range bound like MAX_TCP_PORT, not a rate, limit or tax value.
 */
const MAX_STEP_TIMEOUT_MS = 2147483647;

/** An absolute POSIX path (starts with `/`) with no `..` segment (SPEC, T009). */
function isAbsoluteNoDotDot(s: string): boolean {
  return s.startsWith("/") && !s.split("/").includes("..");
}

/** Control-character ranges U+0000–U+001F and U+007F–U+009F (SPEC, as for server_url). */
const LAST_C0_CONTROL = 0x1f;
const FIRST_C1_RANGE = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const WHITESPACE_PATTERN = /\s/;

function hasControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= LAST_C0_CONTROL || (c >= FIRST_C1_RANGE && c <= LAST_C1_CONTROL)) return true;
  }
  return false;
}

/**
 * Work directory as written (SPEC, T060): absolute, no `..` segment, no `*` (the library process's
 * permission model reads it as a prefix wildcard), no whitespace or control character.
 */
function isAllowedWorkDir(s: string): boolean {
  return (
    isAbsoluteNoDotDot(s) && !s.includes("*") && !WHITESPACE_PATTERN.test(s) && !hasControlChar(s)
  );
}

const WORK_DIR_MESSAGE =
  "work_dir must be an absolute path with no .. segment, no *, and no whitespace or control character";

const actual = z.strictObject({
  server_url: z.string({ error: "server_url must be a URL" }).refine(isAllowedServerUrl, {
    error:
      "server_url must be an absolute https URL (http only for localhost), written in ASCII characters only, with no user info, query, fragment, @, backslash, whitespace or control character, no % in the host, and an optional port from 1 to 65535 without a leading zero",
  }),
  budget_ref: secretRef,
  api_key_ref: secretRef,
  max_deletes_per_account: int(0, undefined, "max_deletes_per_account must be a safe integer ≥ 0"),
  work_dir: z
    .string({ error: WORK_DIR_MESSAGE })
    .refine(isAllowedWorkDir, { error: WORK_DIR_MESSAGE }),
  encryption_password_ref: secretRef.exactOptional(),
  step_timeout_ms: int(
    1,
    MAX_STEP_TIMEOUT_MS,
    "step_timeout_ms must be an integer from 1 to 2147483647",
  ),
});

const store = z.strictObject({
  path_ref: secretRef,
  key_ref: secretRef,
  tables_dir: z
    .string({ error: "tables_dir must be an absolute path" })
    .refine(isAbsoluteNoDotDot, {
      error: "tables_dir must be an absolute path with no .. segment",
    })
    .exactOptional(),
});

/**
 * Settings of store backups (T117); both fields are required and none has a default. That key_ref names
 * another secret than store.key_ref is checked in rules.ts.
 */
const backup = z.strictObject(
  {
    dir: z.string({ error: "dir must be an absolute path" }).refine(isAbsoluteNoDotDot, {
      error: "dir must be an absolute path with no .. segment",
    }),
    key_ref: secretRef,
  },
  { error: "backup must be an object with dir and key_ref" },
);

/** Consent redirect URL, one rule for both routes (T011, T154). */
const redirectUrl = z.string({ error: "redirect_url must be a URL" }).refine(isAllowedRedirectUrl, {
  error:
    "redirect_url must be an absolute https URL (http only for localhost), written in ASCII characters only, with no user info, fragment, @, backslash, whitespace or control character, no % in the host, and an optional port from 1 to 65535 without a leading zero",
});

/** Enable Banking route settings (T011); required when a bank uses it, checked in rules.ts. */
const enableBanking = z.strictObject({
  redirect_url: redirectUrl,
  max_retries: int(0, undefined, "max_retries must be an integer ≥ 0"),
  retry_backoff_ms: int(0, undefined, "retry_backoff_ms must be an integer ≥ 0"),
  max_pages: int(1, undefined, "max_pages must be an integer ≥ 1"),
  request_timeout_ms: int(1, undefined, "request_timeout_ms must be an integer ≥ 1"),
});

/**
 * Upper limits of `adapters.sb1` (SPEC § SB1 route options, T154): technical limits of the app, not a
 * bank's limits, rates or tax values.
 */
const MAX_SB1_RETRIES = 10;
const MAX_SB1_RETRY_BACKOFF_MS = 60000;
const MAX_SB1_PAGES = 1000;
const MAX_SB1_REQUEST_TIMEOUT_MS = 600000;

/** SB1 route settings (T154); always optional: a command that needs the section refuses the bank. */
const sb1 = z.strictObject({
  redirect_url: redirectUrl,
  max_retries: int(0, MAX_SB1_RETRIES, "max_retries must be an integer from 0 to 10"),
  retry_backoff_ms: int(
    0,
    MAX_SB1_RETRY_BACKOFF_MS,
    "retry_backoff_ms must be an integer from 0 to 60000",
  ),
  max_pages: int(1, MAX_SB1_PAGES, "max_pages must be an integer from 1 to 1000"),
  request_timeout_ms: int(
    1,
    MAX_SB1_REQUEST_TIMEOUT_MS,
    "request_timeout_ms must be an integer from 1 to 600000",
  ),
});

const adapters = z.strictObject({
  enable_banking: enableBanking.exactOptional(),
  sb1: sb1.exactOptional(),
});

// ---- Planner options (T014) ----

/** SPEC default for `planner.past_spending_months`. */
export const DEFAULT_PAST_SPENDING_MONTHS = 6;

const savings = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({ kind: z.literal("amount"), monthly_ore: money }),
    z.strictObject({ kind: z.literal("percent"), percent: percentShare }),
  ],
  { error: "savings.kind must be amount or percent" },
);

const planner = z.strictObject({
  savings,
  past_spending_months: int(1, undefined, "past_spending_months must be an integer ≥ 1").default(
    DEFAULT_PAST_SPENDING_MONTHS,
  ),
});

/** Planner page bounds and defaults (SPEC, `src/planner-web/SPEC.md` § Config options). */
const MIN_PLANNER_PORT = 1024;
export const DEFAULT_PLANNER_PORT = 8790;
const MIN_SESSION_IDLE_MINUTES = 1;
const MAX_SESSION_IDLE_MINUTES = 1440;
export const DEFAULT_SESSION_IDLE_MINUTES = 30;

/** Host-name grammar limits (RFC 1035 lengths) and IPv4 part bound (SPEC). */
const MAX_HOST_LENGTH = 253;
const MAX_IPV4_PART = 255;
const IPV4_PARTS = 4;
/** One DNS label: 1 to 63 lower-case letters, digits or inner hyphens. */
const LABEL_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const ALL_DIGITS_PATTERN = /^[0-9]+$/;
const IPV4_PART_PATTERN = /^(0|[1-9][0-9]{0,2})$/;

/** A lower-case DNS name or IPv4 address, with an optional port 1–65535 (SPEC, T014 D4). */
export function isAllowedHostEntry(s: string): boolean {
  const parts = s.split(":");
  if (parts.length > 2) return false;
  const [host = "", port] = parts;
  if (port !== undefined && !isDecimalPort(port)) return false;
  if (host.length === 0 || host.length > MAX_HOST_LENGTH) return false;
  const labels = host.split(".");
  if (!labels.every((l) => LABEL_PATTERN.test(l))) return false;
  if (labels.every((l) => ALL_DIGITS_PATTERN.test(l))) {
    return (
      labels.length === IPV4_PARTS &&
      labels.every((l) => IPV4_PART_PATTERN.test(l) && Number(l) <= MAX_IPV4_PART)
    );
  }
  return true;
}

/**
 * Largest `planner_web.stored_baseline.old_after_days` (SPEC § Stored baseline option, T172): a choice of
 * the app, not a bank's limit, a rate or a tax value. Independent of the other day bounds in this file.
 */
const MAX_OLD_AFTER_DAYS = 3650;

/** `old_after_days` when absent (SPEC § Stored baseline option, T172): a choice of the app, not a public fact. */
const DEFAULT_OLD_AFTER_DAYS = 45;

/** Baseline from stored data (T172); the section it needs is checked in rules.ts. */
const storedBaseline = z.strictObject(
  {
    old_after_days: int(
      1,
      MAX_OLD_AFTER_DAYS,
      "old_after_days must be an integer from 1 to 3650",
    ).default(DEFAULT_OLD_AFTER_DAYS),
  },
  { error: "stored_baseline must be an object with at most old_after_days" },
);

const plannerWeb = z.strictObject({
  port: int(MIN_PLANNER_PORT, MAX_TCP_PORT, "port must be an integer from 1024 to 65535").default(
    DEFAULT_PLANNER_PORT,
  ),
  allowed_hosts: z
    .array(
      z.string({ error: "allowed_hosts entries must be strings" }).refine(isAllowedHostEntry, {
        error: "allowed_hosts entries must be a lower-case host or host:port",
      }),
      { error: "allowed_hosts must be a list" },
    )
    .default(() => []),
  session_idle_minutes: int(
    MIN_SESSION_IDLE_MINUTES,
    MAX_SESSION_IDLE_MINUTES,
    "session_idle_minutes must be an integer from 1 to 1440",
  ).default(DEFAULT_SESSION_IDLE_MINUTES),
  cookie_secure: z.boolean({ error: "must be true or false" }).default(false),
  baseline_path_ref: secretRef,
  access_link_file: z
    .string({ error: "access_link_file must be an absolute path" })
    .refine(isAbsoluteNoDotDot, {
      error: "access_link_file must be an absolute path with no .. segment",
    })
    .exactOptional(),
  // No default: an absent key stays absent. null and false are rejected, never read as "off" (T172).
  stored_baseline: storedBaseline.exactOptional(),
});

/**
 * Largest `reconcile.transfer_match_days` (T091): a technical range bound from the SPEC. Like
 * MAX_FETCH_DAYS, not a bank's limit, a rate or a tax value.
 */
const MAX_TRANSFER_MATCH_DAYS = 31;

/** Settings of transfer matching (T091); no default, because a guessed number decides what matches. */
const reconcile = z.strictObject(
  {
    transfer_match_days: int(
      0,
      MAX_TRANSFER_MATCH_DAYS,
      "transfer_match_days must be an integer from 0 to 31",
    ),
  },
  { error: "reconcile must be an object with transfer_match_days" },
);

// ---- Baseline rules (T131) ----

/** The three rule lists of `planner_baseline`. */
export const BASELINE_RULE_LISTS = ["incomes", "fixed_costs", "categories"] as const;
type BaselineRuleList = (typeof BASELINE_RULE_LISTS)[number];
/**
 * Largest rule id and label, in UTF-16 code units: limits of the app, not public facts. They repeat the
 * plan rules of src/planner, because config may not import it.
 */
const MAX_RULE_ID_LENGTH = 64;
const MAX_RULE_LABEL_LENGTH = 100;
/** Category id that the baseline itself uses for spending without a rule. */
const RESERVED_CATEGORY_ID = "unsorted";
/** At least one character other than white space. */
const RULE_TEXT_PATTERN = /\S/;
/** At least one character other than white space, `.` and `-`, which the comparison removes. */
const PARTY_ACCOUNT_PATTERN = /[^\s.-]/;

/** True when `s` is a valid rule id for `list`; rules.ts compares only such ids. */
export function isBaselineRuleId(s: string, list: BaselineRuleList): boolean {
  return (
    ID_PATTERN.test(s) &&
    s.length <= MAX_RULE_ID_LENGTH &&
    !(list === "categories" && s === RESERVED_CATEGORY_ID)
  );
}

const ruleText = (pattern: RegExp, message: string) =>
  z.string({ error: message }).refine((s) => pattern.test(s), { error: message });

/** That a matcher has a text, and what `account` refers to, is checked in rules.ts. */
const recordMatcher = z.strictObject(
  {
    account: id.exactOptional(),
    party_account: ruleText(
      PARTY_ACCOUNT_PATTERN,
      "party_account must be a string with a character other than white space, . and -",
    ).exactOptional(),
    party_name_contains: ruleText(
      RULE_TEXT_PATTERN,
      "party_name_contains must be a string with a character other than white space",
    ).exactOptional(),
    description_contains: ruleText(
      RULE_TEXT_PATTERN,
      "description_contains must be a string with a character other than white space",
    ).exactOptional(),
  },
  { error: "match entry must be an object" },
);

const RULE_LABEL_MESSAGE = "label must be a string of 1 to 100 characters";
const RULE_MATCH_MESSAGE = "match must be a non-empty list";
const RULE_MESSAGE = "rule must be an object with id, label and match";

/** Fields of every rule. One refinement for the id, so a wrong id gives one issue. */
const ruleFields = (list: BaselineRuleList) => {
  const idMessage =
    list === "categories"
      ? "id must match the id pattern, have at most 64 characters and not be the reserved category id"
      : "id must match the id pattern and have at most 64 characters";
  return {
    id: z.string({ error: idMessage }).refine((s) => isBaselineRuleId(s, list), {
      error: idMessage,
    }),
    // Counted here and not with .max, so that the unit is UTF-16 code units whatever zod counts.
    label: z
      .string({ error: RULE_LABEL_MESSAGE })
      .refine((s) => s.length >= 1 && s.length <= MAX_RULE_LABEL_LENGTH, {
        error: RULE_LABEL_MESSAGE,
      }),
    match: z
      .array(recordMatcher, { error: RULE_MATCH_MESSAGE })
      .min(1, { error: RULE_MATCH_MESSAGE }),
  };
};

const monthly = z
  .enum(["average", "newest"], { error: "monthly must be average or newest" })
  .default("average");

const incomeRule = z.strictObject(
  {
    ...ruleFields("incomes"),
    monthly,
    special_months: z
      .enum(["leave-out", "count"], { error: "special_months must be leave-out or count" })
      .default("leave-out"),
  },
  { error: RULE_MESSAGE },
);
const fixedCostRule = z.strictObject(
  { ...ruleFields("fixed_costs"), monthly },
  { error: RULE_MESSAGE },
);
const categoryRule = z.strictObject(ruleFields("categories"), { error: RULE_MESSAGE });

/** Rules for the baseline from stored data (T131); the sections it needs are checked in rules.ts. */
const plannerBaseline = z.strictObject(
  {
    from: isoDate,
    // Function defaults, as for loans: a frozen list is never shared.
    incomes: z.array(incomeRule, { error: "incomes must be a list" }).default(() => []),
    fixed_costs: z.array(fixedCostRule, { error: "fixed_costs must be a list" }).default(() => []),
    categories: z.array(categoryRule, { error: "categories must be a list" }).default(() => []),
  },
  { error: "planner_baseline must be an object with from and lists of rules" },
);

export const configSchema = z.strictObject({
  _comment: z.string({ error: "_comment must be a string" }).exactOptional(),
  _synthetic: z.literal(true, { error: "_synthetic must be true" }).exactOptional(),
  version: z.literal(CONFIG_VERSION, { error: "version must be 1" }),
  banks: z.array(bank, { error: "banks must be a list" }),
  profiles: z.record(id, profile, {
    // Only for a wrong type; a bad key falls through to the fixed id-pattern message.
    error: (iss) => (iss.code === "invalid_type" ? "profiles must be an object" : undefined),
  }),
  accounts: z.array(account, { error: "accounts must be a list" }),
  loans: z.array(loan, { error: "loans must be a list" }),
  tax,
  ingest,
  adapters: adapters.exactOptional(),
  sync,
  hosting,
  alerts,
  actual,
  store,
  planner: planner.exactOptional(),
  planner_web: plannerWeb.exactOptional(),
  reconcile: reconcile.exactOptional(),
  backup: backup.exactOptional(),
  planner_baseline: plannerBaseline.exactOptional(),
});
