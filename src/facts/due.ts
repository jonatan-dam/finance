// facts:due (SPEC.md § facts:due), run by src/facts/due-main.ts (pnpm facts:due). The runner and CI
// parse the output lines, so their format is fixed.

import { allFacts } from "./lookup.js";
import { formatFactsIssues } from "./issues.js";
import { loadData } from "./load.js";
import { compareStrings } from "./schema.js";
import { taxYearFile } from "./tax-year.js";
import { isIsoDate } from "./units.js";
import type { IsoDate } from "../core/index.js";
import type { DueItem, FactsData, RunFactsDueOptions } from "./types.js";

/** Environment variable that overrides "today" (SPEC config options). */
const TODAY_ENV = "FACTS_TODAY";
/** Length of YYYY-MM-DD at the start of an ISO timestamp. */
const ISO_DATE_LENGTH = 10;

/** Facts and tax-year files with next_check ≤ today, sorted by next_check, then id or file. Pure. */
export function dueFacts(data: FactsData, today: IsoDate): readonly DueItem[] {
  const items: DueItem[] = [];
  for (const f of allFacts(data.facts)) {
    if (f.next_check !== null && f.next_check <= today) {
      items.push({ kind: "fact", id: f.id, next_check: f.next_check, trigger: f.trigger });
    }
  }
  for (const [year, t] of data.taxYears) {
    if (t.next_check !== null && t.next_check <= today) {
      items.push({
        kind: "tax-year",
        file: taxYearFile(t) ?? `tax/${String(year)}.json`,
        next_check: t.next_check,
      });
    }
  }
  const key = (i: DueItem) => (i.kind === "fact" ? i.id : i.file);
  items.sort(
    (a, b) => compareStrings(a.next_check, b.next_check) || compareStrings(key(a), key(b)),
  );
  return Object.freeze(items.map((i) => Object.freeze(i)));
}

function line(item: DueItem): string {
  return item.kind === "fact"
    ? `- ${item.id} (next_check ${item.next_check}; ${item.trigger ?? "no trigger"})`
    : `- ${item.file} (next_check ${item.next_check})`;
}

/**
 * The `pnpm facts:due` command as a testable function. Loads `dataDir`; on load issues prints them to
 * `err` and returns 1. Otherwise prints the due list to `out` and returns 0. `today` comes from
 * `env.FACTS_TODAY` (must be a valid IsoDate, else exit code 2) or the current UTC date.
 */
export function runFactsDue(opts: RunFactsDueOptions): 0 | 1 | 2 {
  const override = opts.env[TODAY_ENV];
  if (override !== undefined && !isIsoDate(override)) {
    opts.err(`facts:due: ${TODAY_ENV} must be a valid date YYYY-MM-DD`);
    return 2;
  }
  const today = override ?? opts.now().toISOString().slice(0, ISO_DATE_LENGTH);
  const data = loadData(opts.dataDir);
  if (!data.ok) {
    for (const l of formatFactsIssues(data.error).split("\n")) opts.err(l);
    return 1;
  }
  const due = dueFacts(data.value, today);
  if (due.length === 0) {
    opts.out(`facts:due: none due on ${today}`);
  } else {
    opts.out(`facts due on ${today}:`);
    for (const item of due) opts.out(line(item));
  }
  return 0;
}
