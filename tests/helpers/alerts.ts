// Helpers for the tests of src/alerts (T098; src/alerts/SPEC.md § Alert conditions). Test code only; nothing here is
// the implementation. The fixed texts and the forms of the keys as the SPEC states them, builders for consents and
// for results of the balance check, and the examples A1 to A17, B1 to B6 and P1 to P8. All data is synthetic.
import { expect } from "vitest";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/alerts
import type { Alert, AlertMessage, ConsentEnd } from "../../src/alerts/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/core
import type { IsoDate } from "../../src/core/index.js";
// eslint-disable-next-line no-restricted-imports -- test helpers use the public API of src/reconcile
import type {
  AccountBalanceCheck,
  BalanceComparison,
  BalanceGap,
  BalanceUnknown,
} from "../../src/reconcile/index.js";
import { m } from "./ingest.js";
import { readJson } from "./json.js";

// ---- Texts and keys (SPEC § Texts, § Keys) ----

export const SUBJECT = "Finance: something needs attention";

export const TEXT = {
  ending: (n: number): string =>
    `The consent of at least one bank ends in ${String(n)} ${n === 1 ? "day" : "days"} or less. To see which: pnpm finance:consent status`,
  ended:
    "The consent of at least one bank has ended, so its accounts are not imported. To see which: pnpm finance:consent status",
  gap: "The stored transactions of at least one account do not explain a change of its balance. To see it: pnpm finance:check --show-amounts",
  failed:
    "The balance of at least one account could not be checked. To see which: pnpm finance:check",
} as const;

/** The four alerts, each with its key and text. */
export const ALERT = {
  ending: (n: number, id: string): Alert => ({
    key: `consent-ending:${String(n)}:${id}`,
    text: TEXT.ending(n),
  }),
  ended: (id: string): Alert => ({ key: `consent-ended:${id}`, text: TEXT.ended }),
  gap: (to: IsoDate, accountId: string): Alert => ({
    key: `balance-gap:${to}:${accountId}`,
    text: TEXT.gap,
  }),
  failed: (accountId: string): Alert => ({
    key: `balance-check-failed:${accountId}`,
    text: TEXT.failed,
  }),
} as const;

/** The key "check failed" of an account. */
export const failedKey = (accountId: string): string => ALERT.failed(accountId).key;

/** The alert that has this key. */
export function alertOf(key: string): Alert {
  const n = /^consent-ending:([0-9]+):/.exec(key)?.[1];
  if (n !== undefined) return { key, text: TEXT.ending(Number(n)) };
  if (key.startsWith("consent-ended:")) return { key, text: TEXT.ended };
  if (key.startsWith("balance-gap:")) return { key, text: TEXT.gap };
  if (key.startsWith("balance-check-failed:")) return { key, text: TEXT.failed };
  throw new Error(`test helper: no alert has the key ${key}`);
}

/** A message with the fixed subject and these lines. */
export const messageOf = (...lines: readonly string[]): AlertMessage => ({
  subject: SUBJECT,
  lines,
});

export const keysOf = (alerts: readonly Alert[]): string[] => alerts.map(({ key }) => key);

// ---- Consents ----

export type ConsentRules = { readonly warnDays: readonly number[]; readonly timezone: string };

/** The rules of the examples. */
export const RULES: ConsentRules = { warnDays: [14, 3], timezone: "Europe/Oslo" };

/** The first and the last `Date` that JavaScript has, in milliseconds. */
export const FIRST_MS = -8.64e15;
export const LAST_MS = 8.64e15;

/** A valid `Date`; a text that is none is a mistake in the test. */
export function at(time: string | number): Date {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) throw new Error(`test helper: no valid time ${String(time)}`);
  return date;
}

/** The time `ms` milliseconds after `date`. */
export const later = (date: Date, ms: number): Date => at(date.getTime() + ms);

export const consent = (id: string, validUntil: string | number | Date): ConsentEnd => ({
  id,
  validUntil: validUntil instanceof Date ? validUntil : at(validUntil),
});

// ---- Results of the balance check ----

export const gap = (
  from: IsoDate,
  to: IsoDate,
  confirmed: boolean,
  difference = 5_000,
): BalanceGap => ({ from, to, difference: m(difference), confirmed });

/** A result with a comparison; the fields that no alert depends on have invented values. */
export const compared = (
  accountId: string,
  kind: BalanceComparison["kind"],
  gaps: readonly BalanceGap[] = [],
  newerNotCompared = 0,
): AccountBalanceCheck => ({
  accountId,
  result: {
    kind,
    from: "2026-03-01",
    to: "2026-03-09",
    compared: 9,
    newerNotCompared,
    difference: m(kind === "equal" ? 0 : 5_000),
    gaps,
  },
});

export const unknown = (
  accountId: string,
  reason: BalanceUnknown["reason"],
): AccountBalanceCheck => ({ accountId, result: { kind: "unknown", reason } });

export type ErrorCode = Extract<AccountBalanceCheck["result"], { readonly kind: "error" }>["code"];

export const failed = (
  accountId: string,
  code: ErrorCode = "stored-invalid",
): AccountBalanceCheck => ({ accountId, result: { kind: "error", code } });

/** Every reason and every code; the type makes sure that none is missing. */
export const REASONS = Object.keys({
  "not-configured": true,
  "balance-includes-pending": true,
  "too-few-balances": true,
} satisfies Record<BalanceUnknown["reason"], true>) as BalanceUnknown["reason"][];
export const CODES = Object.keys({
  storage: true,
  "stored-invalid": true,
  "amount-out-of-range": true,
} satisfies Record<ErrorCode, true>) as ErrorCode[];

// ---- Examples ----

type RawCheck = {
  readonly account: string;
  readonly kind: AccountBalanceCheck["result"]["kind"];
  readonly gaps?: readonly (readonly [IsoDate, IsoDate, boolean])[];
  readonly newerNotCompared?: number;
  readonly reason?: BalanceUnknown["reason"];
  readonly code?: ErrorCode;
};

type RawFile = {
  readonly consents: readonly {
    readonly name: string;
    readonly warnDays?: readonly number[];
    readonly timezone?: string;
    readonly consents: readonly (readonly [string, string] | null)[];
    readonly now: string;
    readonly due: readonly string[];
  }[];
  readonly balances: readonly {
    readonly name: string;
    readonly checks: readonly RawCheck[];
    readonly due: readonly string[];
    readonly over: readonly string[];
  }[];
  readonly plans: readonly {
    readonly name: string;
    readonly due: readonly string[];
    readonly over: readonly string[];
    readonly sentKeys: readonly string[];
    readonly lines: readonly string[] | null;
    readonly keysIfSent: readonly string[];
    readonly keysIfNotSent: readonly string[];
  }[];
};

const FILE = readJson("fixtures/alerts/alert-examples.json") as unknown as RawFile;

function checkOf(raw: RawCheck): AccountBalanceCheck {
  if (raw.kind === "error" && raw.code !== undefined) return failed(raw.account, raw.code);
  if (raw.kind === "unknown" && raw.reason !== undefined) return unknown(raw.account, raw.reason);
  if (raw.kind === "error" || raw.kind === "unknown")
    throw new Error(`test helper: ${raw.account} has no code or reason`);
  const gaps = (raw.gaps ?? []).map(([from, to, confirmed]) => gap(from, to, confirmed));
  return compared(raw.account, raw.kind, gaps, raw.newerNotCompared);
}

export const CONSENT_EXAMPLES = FILE.consents.map((e) => ({
  name: e.name,
  consents: e.consents.map((c) => (c === null ? null : consent(c[0], c[1]))),
  rules: { warnDays: e.warnDays ?? RULES.warnDays, timezone: e.timezone ?? RULES.timezone },
  now: at(e.now),
  expected: { due: e.due.map(alertOf), over: [] },
}));

export const BALANCE_EXAMPLES = FILE.balances.map((e) => ({
  name: e.name,
  checks: e.checks.map(checkOf),
  expected: { due: e.due.map(alertOf), over: e.over },
}));

export const PLAN_EXAMPLES = FILE.plans.map((e) => ({
  name: e.name,
  found: [{ due: e.due.map(alertOf), over: e.over }],
  sentKeys: e.sentKeys,
  expected: {
    message: e.lines === null ? null : messageOf(...e.lines),
    keysIfSent: e.keysIfSent,
    keysIfNotSent: e.keysIfNotSent,
  },
}));

// ---- Counting what a property met ----

/** Counts the kinds that a property met; `expectEach` requires every one of them at least once. */
export function tally<K extends string>(...kinds: readonly K[]) {
  const counts = new Map<K, number>(kinds.map((kind) => [kind, 0]));
  return {
    count: (kind: K): void => {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    },
    expectEach: (): void => {
      for (const [kind, n] of counts) expect(n, `no case of "${kind}"`).toBeGreaterThan(0);
    },
  };
}
