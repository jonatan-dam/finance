// Which alerts are new, the message for them, and the keys to remember (SPEC.md § New alerts and the message; T098).
import type { AlertConditions, AlertPlan } from "./types.js";
import { SUBJECT } from "./wording.js";

/** The keys without repeats, ascending in code-unit order. */
function sortedKeys(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Compares what the rules found with the keys of the alerts that were sent before. Pure. */
export function planAlerts(
  found: readonly AlertConditions[],
  sentKeys: readonly string[],
): AlertPlan {
  // Key to text, in the order of `found` and `due`; of several alerts with one key, the first one counts.
  const due = new Map<string, string>();
  for (const { key, text } of found.flatMap((conditions) => conditions.due))
    if (!due.has(key)) due.set(key, text);
  const over = new Set(found.flatMap((conditions) => conditions.over));

  const remembered = new Set(sentKeys.filter((key) => due.has(key) || !over.has(key)));
  const fresh = [...due].filter(([key]) => !remembered.has(key));

  return {
    message:
      fresh.length === 0
        ? null
        : { subject: SUBJECT, lines: [...new Set(fresh.map(([, text]) => text))] },
    keysIfSent: sortedKeys([...remembered, ...fresh.map(([key]) => key)]),
    keysIfNotSent: sortedKeys(remembered),
  };
}
