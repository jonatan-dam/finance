// Cross-field and cross-reference rules, run over the raw parsed JSON (plan D1). They always run,
// even when the schema failed, so every problem is reported at once. Each check reads only fields
// that have the right type; the schema reports wrong types.

import { childPath } from "./issues.js";
import {
  BASELINE_RULE_LISTS,
  ID_PATTERN,
  isBaselineRuleId,
  isValidIsoDate,
  SECRET_REF_PATTERN,
} from "./schema.js";
import type { ConfigIssue, ConfigIssueKind } from "./types.js";

type Obj = Readonly<Record<string, unknown>>;

function isObj(x: unknown): x is Obj {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function has(o: Obj, key: string): boolean {
  return Object.hasOwn(o, key) && o[key] !== undefined;
}

/** Objects of a list field, with their index; non-objects are skipped. */
function items(root: Obj, key: string): [number, Obj][] {
  const list = root[key];
  if (!Array.isArray(list)) return [];
  const out: [number, Obj][] = [];
  list.forEach((item: unknown, i) => {
    if (isObj(item)) out.push([i, item]);
  });
  return out;
}

/** String ids of a list field. */
function ids(root: Obj, key: string): Set<string> {
  const out = new Set<string>();
  for (const [, item] of items(root, key)) {
    const v = item.id;
    if (typeof v === "string") out.add(v);
  }
  return out;
}

/** A date field of a list entry, only when the entry is an object and the date is valid (T038). */
function validDate(entry: unknown, key: string): string | undefined {
  if (!isObj(entry)) return undefined;
  const v = entry[key];
  return isValidIsoDate(v) ? v : undefined;
}

/**
 * Order rules for a loan's extra payments and payment holidays (SPEC, T038). Only adjacent entries are
 * compared, one issue per violation, and an invalid date is compared with nothing (the schema reports
 * it). Valid YYYY-MM-DD strings compare in calendar order.
 */
function checkDatedPlanOrder(
  loan: Obj,
  base: string,
  add: (kind: ConfigIssueKind, path: string, message: string) => void,
): void {
  const extras = loan.extra_payments;
  if (Array.isArray(extras)) {
    const path = childPath(base, "extra_payments");
    for (let j = 1; j < extras.length; j++) {
      const prev = validDate(extras[j - 1], "date");
      const cur = validDate(extras[j], "date");
      if (prev !== undefined && cur !== undefined && cur <= prev) {
        add(
          "invalid-schema",
          childPath(childPath(path, j), "date"),
          "extra_payments dates must be strictly increasing",
        );
      }
    }
  }
  const holidays = loan.payment_holidays;
  if (Array.isArray(holidays)) {
    const path = childPath(base, "payment_holidays");
    for (let j = 0; j < holidays.length; j++) {
      const from = validDate(holidays[j], "from");
      const to = validDate(holidays[j], "to");
      if (from !== undefined && to !== undefined && to < from) {
        add("invalid-schema", childPath(childPath(path, j), "to"), "to must be on or after from");
      }
      const prevTo = j > 0 ? validDate(holidays[j - 1], "to") : undefined;
      if (from !== undefined && prevTo !== undefined && from <= prevTo) {
        add(
          "invalid-schema",
          childPath(childPath(path, j), "from"),
          "payment_holidays must be in date order without overlap",
        );
      }
    }
  }
}

/**
 * Rules for the lists of `planner_baseline` (SPEC, T131): repeated ids, matchers without a text, and the
 * account of a matcher. No message shows a value: a rule can hold a payee's name or an account number.
 */
function checkBaselineRules(
  section: Obj,
  root: Obj,
  add: (kind: ConfigIssueKind, path: string, message: string) => void,
): void {
  const accountIds = ids(root, "accounts");
  // A missing or non-boolean on_budget is left to the schema.
  const offBudget = new Set<unknown>();
  for (const [, account] of items(root, "accounts")) {
    if (account.on_budget === false) offBudget.add(account.id);
  }

  for (const list of BASELINE_RULE_LISTS) {
    const listPath = childPath("planner_baseline", list);
    const seen = new Set<string>();
    for (const [i, rule] of items(section, list)) {
      const rulePath = childPath(listPath, i);
      const id = rule.id;
      // Only valid ids are compared, so a wrong id that is there twice is not also a repeat.
      if (typeof id === "string" && isBaselineRuleId(id, list)) {
        if (seen.has(id)) add("invalid-schema", childPath(rulePath, "id"), "duplicate id");
        seen.add(id);
      }

      for (const [j, matcher] of items(rule, "match")) {
        const matcherPath = childPath(childPath(rulePath, "match"), j);
        // Presence only: a text with a wrong value has just the issue of the schema.
        if (
          !has(matcher, "party_account") &&
          !has(matcher, "party_name_contains") &&
          !has(matcher, "description_contains")
        ) {
          add(
            "invalid-schema",
            matcherPath,
            "matcher needs party_account, party_name_contains or description_contains",
          );
        }
        const account = matcher.account;
        if (typeof account !== "string" || !ID_PATTERN.test(account)) continue;
        const accountPath = childPath(matcherPath, "account");
        if (!accountIds.has(account)) {
          add("invalid-reference", accountPath, "account is not an account id");
        } else if (offBudget.has(account)) {
          add("invalid-reference", accountPath, "account must be an account that is on budget");
        }
      }
    }
  }
}

export function checkRules(input: unknown, file: string): ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  const add = (kind: ConfigIssueKind, path: string, message: string) => {
    issues.push({ kind, file, path, message });
  };
  if (!isObj(input)) return issues;

  // Duplicate ids within banks, accounts, loans.
  for (const list of ["banks", "accounts", "loans"]) {
    const seen = new Set<string>();
    for (const [i, item] of items(input, list)) {
      const v = item.id;
      if (typeof v !== "string") continue;
      if (seen.has(v)) add("invalid-schema", childPath(childPath(list, i), "id"), "duplicate id");
      seen.add(v);
    }
  }

  // Cross-references.
  const profiles = input.profiles;
  for (const [i, bank] of items(input, "banks")) {
    const p = bank.profile;
    if (
      typeof p === "string" &&
      ID_PATTERN.test(p) &&
      isObj(profiles) &&
      !Object.hasOwn(profiles, p)
    ) {
      add(
        "invalid-reference",
        childPath(childPath("banks", i), "profile"),
        "profile is not a key of profiles",
      );
    }
  }
  const bankIds = ids(input, "banks");
  for (const [i, account] of items(input, "accounts")) {
    const b = account.bank;
    if (typeof b === "string" && ID_PATTERN.test(b) && !bankIds.has(b)) {
      add(
        "invalid-reference",
        childPath(childPath("accounts", i), "bank"),
        "bank is not a bank id",
      );
    }
  }
  // Each Actual account once (T060): exact compare of valid ids; the first use is not reported, and
  // an empty or non-string id is left to the schema.
  const actualIds = new Set<string>();
  for (const [i, account] of items(input, "accounts")) {
    const mapping = account.actual;
    if (!isObj(mapping)) continue;
    const id = mapping.account_id;
    if (typeof id !== "string" || id === "") continue;
    if (actualIds.has(id)) {
      add(
        "invalid-schema",
        childPath(childPath(childPath("accounts", i), "actual"), "account_id"),
        "each Actual account may be mapped by one account only",
      );
    }
    actualIds.add(id);
  }

  const accountIds = ids(input, "accounts");
  for (const [i, loan] of items(input, "loans")) {
    const base = childPath("loans", i);
    const det = loan.detection;
    if (isObj(det)) {
      const from = det.from_account;
      if (typeof from === "string" && ID_PATTERN.test(from) && !accountIds.has(from)) {
        add(
          "invalid-reference",
          `${base}.detection.from_account`,
          "from_account is not an account id",
        );
      }
      if (!has(det, "payee_account") && !has(det, "kid") && !has(det, "payee_name_contains")) {
        add(
          "invalid-schema",
          `${base}.detection`,
          "detection needs payee_account, kid or payee_name_contains",
        );
      }
    }
    const fullSchedule =
      has(loan, "principal_ore") && has(loan, "term_months") && has(loan, "start_date");
    // One check, so a loan gets at most one of these issues (plan D4): dedupeIssues compares the
    // message too, and two separate checks would report a serial loan twice.
    if (loan.amortisation === "serial" && !fullSchedule) {
      add(
        "invalid-schema",
        base,
        "serial loan needs all of principal_ore, term_months and start_date",
      );
    } else if (!has(loan, "monthly_payment_ore") && !fullSchedule) {
      add(
        "invalid-schema",
        base,
        "loan needs monthly_payment_ore or all of principal_ore, term_months and start_date",
      );
    }
    checkDatedPlanOrder(loan, base, add);
  }

  // Tax withholding pairing; the issue sits at the missing or forbidden field.
  const tax = input.tax;
  if (isObj(tax)) {
    if (tax.withholding === "table") {
      if (!has(tax, "table_number"))
        add("invalid-schema", "tax.table_number", "required when withholding is table");
      if (has(tax, "withholding_percent")) {
        add("invalid-schema", "tax.withholding_percent", "not allowed when withholding is table");
      }
    } else if (tax.withholding === "percent") {
      if (!has(tax, "withholding_percent")) {
        add("invalid-schema", "tax.withholding_percent", "required when withholding is percent");
      }
      if (has(tax, "table_number"))
        add("invalid-schema", "tax.table_number", "not allowed when withholding is percent");
    }
    // Only an explicit holiday_pay_month can clash; the default never equals 11 or 12.
    if (
      has(tax, "holiday_pay_month") &&
      typeof tax.holiday_pay_month === "number" &&
      tax.holiday_pay_month === tax.half_tax_month
    ) {
      add(
        "invalid-schema",
        "tax.holiday_pay_month",
        "holiday_pay_month must differ from half_tax_month",
      );
    }
  }

  // sync.times strictly ascending (which also means unique).
  const sync = input.sync;
  if (isObj(sync) && Array.isArray(sync.times)) {
    const times: unknown[] = sync.times;
    for (let i = 1; i < times.length; i++) {
      const prev = times[i - 1];
      const cur = times[i];
      if (typeof prev === "string" && typeof cur === "string" && cur <= prev) {
        add("invalid-schema", "sync.times", "times must be unique and in ascending order");
        break;
      }
    }
  }

  // Unique lists.
  const alerts = input.alerts;
  if (isObj(alerts)) checkUnique(alerts.consent_warn_days, "alerts.consent_warn_days", add);
  if (isObj(profiles)) {
    for (const [key, p] of Object.entries(profiles)) {
      if (!isObj(p)) continue;
      const base = childPath("profiles", key);
      checkUnique(p.dedup_fields, `${base}.dedup_fields`, add);
      // Stable-id pairing (T010); the issue sits at stable_id_field. A non-boolean flag is left to
      // the schema.
      if (p.pending_has_stable_id === true && !has(p, "stable_id_field")) {
        add(
          "invalid-schema",
          `${base}.stable_id_field`,
          "required when pending_has_stable_id is true",
        );
      } else if (p.pending_has_stable_id === false && has(p, "stable_id_field")) {
        add(
          "invalid-schema",
          `${base}.stable_id_field`,
          "not allowed when pending_has_stable_id is false",
        );
      }
      // A pending_match override must set at least one field (T010).
      const pm = p.pending_match;
      if (isObj(pm) && !has(pm, "window_days") && !has(pm, "amount_tolerance_ore")) {
        add(
          "invalid-schema",
          `${base}.pending_match`,
          "pending_match needs window_days or amount_tolerance_ore",
        );
      }
    }
  }

  // Enable Banking options (T011). Only presence is checked here; the schema reports wrong types.
  const ebProfiles = new Set<string>();
  let anyEb = false;
  for (const [i, bank] of items(input, "banks")) {
    const base = childPath("banks", i);
    if (bank.adapter === "enable-banking") {
      anyEb = true;
      if (!has(bank, "aspsp"))
        add("invalid-schema", `${base}.aspsp`, "required when adapter is enable-banking");
      if (bank.profile === null) {
        add("invalid-schema", `${base}.profile`, "must not be null when adapter is enable-banking");
      } else if (typeof bank.profile === "string") {
        ebProfiles.add(bank.profile);
      }
      // SB1 route only (T154). The text differs from the schema's message on the form, because
      // dedupeIssues merges equal messages and a badly formed key breaks both rules.
      if (has(bank, "bank_key"))
        add("invalid-schema", `${base}.bank_key`, "not allowed when adapter is not sb1");
    } else if (bank.adapter === "sb1" && has(bank, "aspsp")) {
      add("invalid-schema", `${base}.aspsp`, "not allowed when adapter is not enable-banking");
    }
  }
  if (anyEb) {
    const adapters = input.adapters;
    // A non-object adapters is left to the schema.
    if (!has(input, "adapters") || (isObj(adapters) && !has(adapters, "enable_banking"))) {
      add("invalid-schema", "adapters.enable_banking", "required when a bank uses enable-banking");
    }
  }
  if (isObj(profiles)) {
    for (const key of ebProfiles) {
      if (!Object.hasOwn(profiles, key)) continue;
      const p = profiles[key];
      if (isObj(p) && !has(p, "balance_type")) {
        add(
          "invalid-schema",
          `${childPath("profiles", key)}.balance_type`,
          "required when an enable-banking bank names the profile",
        );
      }
    }
  }

  // Sections that another one needs, by presence of the key whatever its value (T014 plan D12, T131,
  // T172). One check for planner: dedupeIssues compares the message, so two checks could report it twice.
  const plannerWeb = input.planner_web;
  const hasBaseline = has(input, "planner_baseline");
  if ((has(input, "planner_web") || hasBaseline) && !has(input, "planner")) {
    add("invalid-schema", "planner", "required when planner_web or planner_baseline is present");
  }
  if (hasBaseline && !has(input, "reconcile")) {
    add("invalid-schema", "reconcile", "required when planner_baseline is present");
  }
  if (isObj(plannerWeb) && has(plannerWeb, "stored_baseline") && !hasBaseline) {
    add(
      "invalid-schema",
      "planner_baseline",
      "required when planner_web.stored_baseline is present",
    );
  }
  if (isObj(input.planner_baseline)) checkBaselineRules(input.planner_baseline, input, add);

  if (isObj(plannerWeb) && Array.isArray(plannerWeb.allowed_hosts)) {
    // Repeats are reported at their own index; non-strings are left to the schema.
    const hosts: unknown[] = plannerWeb.allowed_hosts;
    const seen = new Set<string>();
    hosts.forEach((h, i) => {
      if (typeof h !== "string") return;
      if (seen.has(h)) {
        add(
          "invalid-schema",
          childPath("planner_web.allowed_hosts", i),
          "allowed_hosts entries must be unique",
        );
      }
      seen.add(h);
    });
  }

  // The backup key is a secret of its own (T117). An invalid reference is left to the schema, so it
  // gives one issue, not two. The message never shows the reference.
  const { store, backup } = input;
  if (isObj(store) && isObj(backup)) {
    const ref = backup.key_ref;
    if (typeof ref === "string" && SECRET_REF_PATTERN.test(ref) && ref === store.key_ref) {
      add(
        "invalid-schema",
        "backup.key_ref",
        "key_ref must name another secret than store.key_ref",
      );
    }
  }

  // The mail password is a secret of its own (T162), because it is sent to a server outside the app. An
  // invalid reference is left to the schema. The message never shows a reference.
  if (isObj(alerts) && isObj(alerts.mail_server)) {
    const ref = alerts.mail_server.password_ref;
    if (
      typeof ref === "string" &&
      SECRET_REF_PATTERN.test(ref) &&
      otherSecretRefs(input).includes(ref)
    ) {
      add(
        "invalid-schema",
        "alerts.mail_server.password_ref",
        "password_ref must name a secret that no other field names",
      );
    }
  }

  return issues;
}

/**
 * Every secret reference in the config except `alerts.mail_server.password_ref`, as written (T162). A new
 * `*_ref` field must be added here; without it, its secret could be sent to the mail server.
 */
function otherSecretRefs(root: Obj): unknown[] {
  const refs = items(root, "banks").map(([, bank]) => bank.credentials_ref);
  const { actual, store, backup, planner_web: plannerWeb } = root;
  if (isObj(actual)) {
    refs.push(actual.budget_ref, actual.api_key_ref, actual.encryption_password_ref);
  }
  if (isObj(store)) refs.push(store.path_ref, store.key_ref);
  if (isObj(backup)) refs.push(backup.key_ref);
  if (isObj(plannerWeb)) refs.push(plannerWeb.baseline_path_ref);
  return refs;
}

function checkUnique(
  list: unknown,
  path: string,
  add: (kind: ConfigIssueKind, path: string, message: string) => void,
): void {
  if (!Array.isArray(list)) return;
  const values: unknown[] = list;
  if (new Set(values).size !== values.length) add("invalid-schema", path, "entries must be unique");
}
