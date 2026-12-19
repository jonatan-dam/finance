// Which configured accounts are pushed (SPEC.md § Public API › Push, P1). Not checked here: an
// `account_id` used by several accounts, which the config rejects (SPEC.md § Config options).
import type { ActualAccount, PushAccountConfig, PushAccountIssue, PushTarget } from "./types.js";

/** Splits the configured accounts into those to push and those left out, in input order. Pure. */
export function resolvePushTargets(
  accounts: readonly PushAccountConfig[],
  actualAccounts: readonly ActualAccount[],
): { readonly targets: readonly PushTarget[]; readonly issues: readonly PushAccountIssue[] } {
  const byActualId = new Map(actualAccounts.map((a) => [a.actualAccountId, a]));
  const targets: PushTarget[] = [];
  const issues: PushAccountIssue[] = [];
  for (const { id: accountId, actual } of accounts) {
    if (actual === undefined) {
      issues.push({ accountId, reason: "unmapped" });
      continue;
    }
    const found = byActualId.get(actual.account_id);
    if (found === undefined) {
      issues.push({ accountId, reason: "not-found" });
    } else if (found.closed) {
      issues.push({ accountId, reason: "closed" });
    } else {
      targets.push({
        accountId,
        actualAccountId: actual.account_id,
        startDate: actual.start_date,
      });
    }
  }
  return { targets, issues };
}
