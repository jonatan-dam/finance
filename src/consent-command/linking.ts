// The questions that link the accounts of a session to configured accounts (SPEC.md § Linking, T074). Names and
// number ends appear in the text of a prompt only; this file writes no line.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { SessionAccount } from "../adapters/enable-banking/index.js";
import type { MoneyResult } from "../core/index.js";
import type { StoredConsent } from "./stored-document.js";

export const PASTE_PROMPT = "paste the address of the page you were sent to (it is not shown): ";
const QUESTION_END = "a number links, s skips: ";
const OVERVIEW_END = "y saves, n starts again: ";

/** The app's currency; accounts in another one are not imported. */
const CURRENCY = "NOK";

/** An account of the session with its place in the adapter's list, counted from 1. */
type Numbered = { readonly number: number; readonly account: SessionAccount };
type Link = { readonly from: Numbered; readonly accountId: string };
export type StoredLinks = NonNullable<StoredConsent["current"]>["links"];

type Sorted = {
  readonly usable: readonly Numbered[];
  /** Accounts with the uid of an earlier one. */
  readonly repeated: number;
  readonly otherCurrency: number;
};

/** Leaves out the accounts with a repeated uid first, and then those in another currency. */
export function sortAccounts(accounts: readonly SessionAccount[]): Sorted {
  const seen = new Set<string>();
  const unique: Numbered[] = [];
  for (const [i, account] of accounts.entries()) {
    if (seen.has(account.uid)) continue;
    seen.add(account.uid);
    unique.push({ number: i + 1, account });
  }
  const usable = unique.filter(({ account }) => account.currency === CURRENCY);
  return {
    usable,
    repeated: accounts.length - unique.length,
    otherCurrency: unique.length - usable.length,
  };
}

function shown({ number, account }: Numbered): string {
  const end = account.numberEnd === null ? "no number" : `…${account.numberEnd}`;
  return `account ${String(number)}: ${account.name ?? "no name"} ${end}`;
}

/** Asks one question; null when the user or a signal stops it. */
type Ask = (prompt: string) => Promise<string | null>;

/** The chosen configured account, "skip", or null after a stop. */
async function askFor(
  from: Numbered,
  left: readonly string[],
  ask: Ask,
): Promise<Link | "skip" | null> {
  const list = left.map((id, i) => `  ${String(i + 1)} ${id}`);
  const prompt = [shown(from), ...list, QUESTION_END].join("\n");
  for (;;) {
    const answer = (await ask(prompt))?.trim();
    if (answer === undefined) return null;
    if (answer === "s") return "skip";
    const accountId = /^[1-9][0-9]*$/.test(answer) ? left[Number(answer) - 1] : undefined;
    if (accountId !== undefined) return { from, accountId };
  }
}

/** One question per account, as long as a configured account is left; null after a stop. */
async function askAll(
  usable: readonly Numbered[],
  accountIds: readonly string[],
  ask: Ask,
): Promise<readonly Link[] | null> {
  const links: Link[] = [];
  let left = accountIds;
  for (const from of usable) {
    if (left.length === 0) break;
    const chosen = await askFor(from, left, ask);
    if (chosen === null) return null;
    if (chosen === "skip") continue;
    links.push(chosen);
    left = left.filter((id) => id !== chosen.accountId);
  }
  return links;
}

/** The overview: true for `y`, false for `n`, null after a stop. */
async function confirm(
  links: readonly Link[],
  accountIds: readonly string[],
  ask: Ask,
): Promise<boolean | null> {
  const missing = accountIds.filter((id) => !links.some((link) => link.accountId === id));
  const prompt = [
    ...links.map(({ from, accountId }) => `${shown(from)} -> ${accountId}`),
    ...(missing.length > 0 ? [`not linked: ${missing.join(", ")}`] : []),
    OVERVIEW_END,
  ].join("\n");
  for (;;) {
    const answer = (await ask(prompt))?.trim();
    if (answer === undefined) return null;
    if (answer === "y") return true;
    if (answer === "n") return false;
  }
}

/** Asks for the links until the user confirms them, skips every account or stops. */
export async function askForLinks(
  usable: readonly Numbered[],
  accountIds: readonly string[],
  ask: Ask,
): Promise<MoneyResult<StoredLinks, "not-linked" | "stopped">> {
  for (;;) {
    const links = await askAll(usable, accountIds, ask);
    if (links === null) return { ok: false, error: "stopped" };
    if (links.length === 0) return { ok: false, error: "not-linked" };
    const confirmed = await confirm(links, accountIds, ask);
    if (confirmed === null) return { ok: false, error: "stopped" };
    if (!confirmed) continue;
    const value = links.map(({ from: { account }, accountId }) => ({
      accountId,
      uid: account.uid,
      matchKey: account.matchKey,
    }));
    return { ok: true, value };
  }
}
