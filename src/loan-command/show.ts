// `show` (SPEC.md § Show): the newest balance of each configured loan. It asks nothing, adds nothing, and reads neither the
// clock nor the stop signal.
import type { LoanConfig } from "../config/index.js";
import { compareAt, readStored } from "./balances.js";
import {
  comparisonLines,
  failureLines,
  type LoanLines,
  noBalanceLines,
  withAmounts,
} from "./lines.js";
import type { CommandRun, ExitCode } from "./output.js";
import type { ShowReady } from "./start.js";

type Shown = { readonly lines: LoanLines; readonly failed: boolean };

export async function show(
  { out }: CommandRun,
  ready: ShowReady,
  amounts: boolean,
): Promise<ExitCode> {
  // All lines are made before the first one is written.
  const shown: Shown[] = [];
  for (const loan of ready.loans) shown.push(await showLoan(ready, loan));
  for (const { lines } of shown)
    for (const line of amounts ? withAmounts(lines) : [lines.plain]) out(line);
  return shown.some(({ failed }) => failed) ? 2 : 0;
}

async function showLoan({ store, facts }: ShowReady, loan: LoanConfig): Promise<Shown> {
  const stored = await readStored(store, loan);
  if (!stored.ok) return { lines: failureLines(loan.id, stored.error), failed: true };
  const { balances } = stored.value;
  if (balances.length === 0) return { lines: noBalanceLines(loan.id), failed: false };
  const newest = compareAt(loan, balances, balances.length - 1, facts);
  return { lines: comparisonLines(loan.id, newest), failed: newest.kind === "out-of-range" };
}
