// The alert for an import that fails or stops (SPEC.md § Import that fails or stops; T108).
// Messages name the argument or the field only, never a value or an account.
import { dayFormat, requireToday, storedDayNumber } from "./days.js";
import type { AccountImport, Alert, AlertConditions, ImportProgress } from "./types.js";
import { importStopped, importStoppedKey } from "./wording.js";

function requireMaxAgeDays(maxAgeDays: number): void {
  if (!Number.isSafeInteger(maxAgeDays) || maxAgeDays < 1)
    throw new RangeError("maxAgeDays must be a safe integer from 1");
}

function requireConsentEnd(consentEnd: AccountImport["consentEnd"]): void {
  if (consentEnd instanceof Date && Number.isNaN(consentEnd.getTime()))
    throw new RangeError("consentEnd must be a valid Date");
}

/** The age in calendar days of the day that `progress` holds, negative for a day after today; null when it holds none. */
function storedAge(progress: ImportProgress, today: number): number | null {
  switch (progress.kind) {
    case "imported":
      return today - storedDayNumber(progress.to, "to");
    case "never-imported":
      return today - storedDayNumber(progress.lastTried, "lastTried");
    case "never-tried":
    case "stored-invalid":
      return null;
  }
}

/** Rules 1 and 2: without a consent, or from its end on, nothing can be imported. An unreadable consent counts as not ended. */
function cannotImport(consentEnd: AccountImport["consentEnd"], now: Date): boolean {
  if (consentEnd === "unreadable") return false;
  return consentEnd === null || now.getTime() >= consentEnd.getTime();
}

/** Rules 3 to 8: the import has stopped, it works, or neither can be said yet. */
function importState(progress: ImportProgress, tooFarAway: boolean): "stopped" | "works" | "open" {
  switch (progress.kind) {
    case "stored-invalid":
    case "never-tried":
      return "stopped";
    case "never-imported":
      return progress.triedOnOtherDay || tooFarAway ? "stopped" : "open";
    case "imported":
      return tooFarAway ? "stopped" : "works";
  }
}

/** The alerts for accounts whose import fails or has stopped. Pure. `RangeError` as in SPEC § Import that fails or stops, "Wrong input". */
export function importAlerts(
  accounts: readonly AccountImport[],
  rules: { readonly maxAgeDays: number; readonly timezone: string },
  now: Date,
): AlertConditions {
  // Everything is checked before any rule, also for an account without a consent.
  requireMaxAgeDays(rules.maxAgeDays);
  const today = requireToday(now, dayFormat(rules.timezone)).dayNumber;
  const checked = accounts.map((account) => {
    requireConsentEnd(account.consentEnd);
    return { account, age: storedAge(account.progress, today) };
  });

  const due: Alert[] = [];
  const over: string[] = [];
  for (const { account, age } of checked) {
    const { accountId, consentEnd, progress } = account;
    if (cannotImport(consentEnd, now)) continue;
    const state = importState(progress, age !== null && Math.abs(age) > rules.maxAgeDays);
    if (state === "stopped") due.push(importStopped(accountId));
    if (state === "works") over.push(importStoppedKey(accountId));
  }
  return { due, over };
}
