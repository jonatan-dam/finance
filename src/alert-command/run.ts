// What is left to do once the start has succeeded (SPEC.md § Order of a command, steps 6 to 14): read, decide, send,
// save. Internal: only this module and its tests import it.
import {
  type AlertConditions,
  type AlertMessage,
  balanceAlerts,
  consentAlerts,
  importAlerts,
  planAlerts,
  type sendAlertMail,
  taxCardAlerts,
} from "../alerts/index.js";
import type { InstanceConfig, MailServerConfig } from "../config/index.js";
import type { Store } from "../store/index.js";
import {
  ERR_PREFIX,
  LIST_NOT_READABLE,
  NONE_NEW,
  NOT_SENT,
  notSavedLine,
  notSentLine,
  safeWriter,
  SENT,
  WRONG_CLOCK,
  type WriteLine,
} from "./output.js";
import { type Found, readAll } from "./read.js";
import type { AlertCommandIo } from "./types.js";

/** What is left to do once the start has succeeded. */
export type AlertRun = {
  readonly config: InstanceConfig;
  /** `alerts.mail_server` of the config, which is there by now. */
  readonly server: MailServerConfig;
  /** The secret itself, not a reference. */
  readonly password: string;
  readonly store: Pick<Store, "consents" | "imports" | "sentAlerts">;
  /** `sendAlertMail` of `src/alerts`; a test can pass another one. */
  readonly send: typeof sendAlertMail;
  readonly io: Pick<AlertCommandIo, "dataDir" | "out" | "err" | "now" | "connect" | "randomBytes">;
};

type SentList = { readonly revision: number; readonly keys: readonly string[] };

/** Steps 6 to 14 of §Order of a command. Rejects only where the command says `unexpected error`. Does not close the store. */
export async function runAlerts(run: AlertRun): Promise<0 | 1 | 2> {
  const { config, store, io } = run;
  const out = safeWriter((line) => {
    io.out(line);
  });
  const err = safeWriter((line) => {
    io.err(line);
  }, ERR_PREFIX);

  const list = await readList(store.sentAlerts);
  if (list === null) {
    // Never treated as empty: every old alert would go out again.
    err(LIST_NOT_READABLE);
    return 2;
  }
  const found = await readAll(config, store, io, err);

  const decided = decide(config, found, io);
  if (decided === null) {
    err(WRONG_CLOCK);
    return 1;
  }
  const plan = planAlerts(decided.conditions, list.keys);

  // From here on nothing can leave by an exception, so exit code 1 always means that nothing was sent.
  const sent = plan.message !== null && (await sendOnce(run, plan.message, decided.now, err));
  const keys = sent ? plan.keysIfSent : plan.keysIfNotSent;
  const saved =
    sameKeys(keys, list.keys) || (await save(store.sentAlerts, list.revision, keys, err));

  if (plan.message === null) out(NONE_NEW);
  else out(sent ? SENT : NOT_SENT);
  const failedToSend = plan.message !== null && !sent;
  return found.incomplete || failedToSend || !saved ? 2 : 0;
}

/** Step 6; null when the list cannot be read. */
async function readList(sentAlerts: Store["sentAlerts"]): Promise<SentList | null> {
  try {
    const list = await sentAlerts.get();
    return list.ok ? list.value : null;
  } catch {
    return null;
  }
}

/** The result of `rule`, or null when the clock or a rule refused the time. Nothing of the exception is read. */
function unlessRefused<T>(rule: () => T): T | null {
  try {
    return rule();
  } catch {
    return null;
  }
}

/** Steps 11 and 12 up to `planAlerts`: what each rule found, in their fixed order; null when the clock is wrong. */
function decide(
  { alerts, sync: { timezone } }: InstanceConfig,
  found: Found,
  io: Pick<AlertCommandIo, "now">,
): { readonly now: Date; readonly conditions: readonly AlertConditions[] } | null {
  const first = unlessRefused(() => {
    const now = io.now();
    const rules = { warnDays: alerts.consent_warn_days, timezone };
    return { now, consents: consentAlerts(found.consents, rules, now) };
  });
  if (first === null) return null;
  const { now, consents } = first;

  // Not guarded: an exception of these two has nothing to do with the time.
  const balances = balanceAlerts(found.balances);
  const taxCard = found.gap === null ? [] : [taxCardAlerts(found.gap, alerts.tax_card_gap_ore)];

  const imports = unlessRefused(() =>
    importAlerts(found.imports, { maxAgeDays: alerts.import_max_age_days, timezone }, now),
  );
  if (imports === null) return null;
  return { now, conditions: [consents, balances, ...taxCard, imports] };
}

/** Step 13: one attempt. True only when the mail server has taken the message. Never rejects. */
async function sendOnce(
  { config, server, password, send, io }: AlertRun,
  message: AlertMessage,
  now: Date,
  err: WriteLine,
): Promise<boolean> {
  try {
    const result = await send(
      { message, server, to: config.alerts.to, password, now },
      { connect: io.connect, randomBytes: io.randomBytes },
    );
    if (result.kind === "sent") return true;
    err(notSentLine(result.reason));
  } catch {
    err(notSentLine("unexpected"));
  }
  return false;
}

/** Both lists are sorted and have no repeats. */
const sameKeys = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((key, index) => key === b[index]);

/** Step 14: one attempt. False, with its line, when the list was not saved. Never rejects. */
async function save(
  sentAlerts: Store["sentAlerts"],
  revision: number,
  keys: readonly string[],
  err: WriteLine,
): Promise<boolean> {
  let code: "storage" | "revision-conflict" = "storage";
  try {
    const saved = await sentAlerts.save(revision, keys);
    if (saved.ok) return true;
    if (saved.error.kind === "revision-conflict") code = "revision-conflict";
  } catch {
    // a call that rejects counts as `storage`
  }
  err(notSavedLine(code));
  return false;
}
