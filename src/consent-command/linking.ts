// The questions that link the accounts of a session, or of a login at an SB1 bank, to configured accounts (SPEC.md
// § Linking, T074, T075, T077; § Details of give, T178).
// Names and number ends appear in the text of a prompt only; this file writes no line.
// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { SessionAccount } from "../adapters/enable-banking/index.js";
import type { MoneyResult } from "../core/index.js";
import type { StoredConsent } from "./stored-document.js";

export const PASTE_PROMPT = "paste the address of the page you were sent to (it is not shown): ";
const QUESTION_END = "a number links, s skips: ";
const suggestionEnd = (accountId: string): string =>
  `a number links, s skips, empty links ${accountId}: `;
const OVERVIEW_END = "y saves, n starts again: ";
/** When a link of the earlier consent is dropped or changed. */
const CHANGED_OVERVIEW_END = "yes saves, n starts again: ";

/** The app's currency; accounts in another one are not imported. */
const CURRENCY = "NOK";

/** An account of either route. For an SB1 bank `uid` is the account key, and the currency can be unknown. */
type LinkAccount = Omit<SessionAccount, "currency"> & { readonly currency: string | null };
/** An account of the session with its place in the adapter's list, counted from 1. */
type Numbered = { readonly number: number; readonly account: LinkAccount };
type Link = { readonly from: Numbered; readonly accountId: string };
export type StoredLinks = NonNullable<StoredConsent["current"]>["links"];

type Sorted = {
  readonly usable: readonly Numbered[];
  /** Every account but those with a repeated uid, also in another currency. */
  readonly delivered: readonly LinkAccount[];
  /** Match keys that two accounts have, also when one of them is in another currency. */
  readonly sharedKeys: ReadonlySet<string>;
  /** Accounts with the uid of an earlier one. */
  readonly repeated: number;
  readonly otherCurrency: number;
};

/** The match keys that occur more than once. */
function keysTwice(items: readonly { readonly matchKey: string | null }[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { matchKey } of items) {
    if (matchKey === null) continue;
    if (seen.has(matchKey)) twice.add(matchKey);
    seen.add(matchKey);
  }
  return twice;
}

/** Leaves out the accounts with a repeated uid first, and then those in another currency. */
export function sortAccounts(accounts: readonly LinkAccount[]): Sorted {
  const seen = new Set<string>();
  const unique: Numbered[] = [];
  for (const [i, account] of accounts.entries()) {
    if (seen.has(account.uid)) continue;
    seen.add(account.uid);
    unique.push({ number: i + 1, account });
  }
  const usable = unique.filter(({ account }) => account.currency === CURRENCY);
  const delivered = unique.map(({ account }) => account);
  return {
    usable,
    delivered,
    sharedKeys: keysTwice(delivered),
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

/** The configured account that the earlier consent linked to the account with this match key, if that is certain. */
type Suggest = (matchKey: string | null) => string | null;

function suggestions(earlier: StoredLinks, sharedKeys: ReadonlySet<string>): Suggest {
  const earlierTwice = keysTwice(earlier);
  return (matchKey) => {
    if (matchKey === null || sharedKeys.has(matchKey) || earlierTwice.has(matchKey)) return null;
    return earlier.find((link) => link.matchKey === matchKey)?.accountId ?? null;
  };
}

/** The chosen configured account, "skip", or null after a stop. */
async function askFor(
  from: Numbered,
  left: readonly string[],
  suggest: Suggest,
  ask: Ask,
): Promise<Link | "skip" | null> {
  const list = left.map((id, i) => `  ${String(i + 1)} ${id}`);
  const earlier = suggest(from.account.matchKey);
  // Not in the list: linked already, or no longer configured for the bank.
  const suggested = earlier !== null && left.includes(earlier) ? earlier : null;
  const end = suggested === null ? QUESTION_END : suggestionEnd(suggested);
  const prompt = [shown(from), ...list, end].join("\n");
  for (;;) {
    const answer = (await ask(prompt))?.trim();
    if (answer === undefined) return null;
    if (answer === "s") return "skip";
    if (answer === "" && suggested !== null) return { from, accountId: suggested };
    const accountId = /^[1-9][0-9]*$/.test(answer) ? left[Number(answer) - 1] : undefined;
    if (accountId !== undefined) return { from, accountId };
  }
}

/** One question per account, as long as a configured account is left; null after a stop. */
async function askAll(
  usable: readonly Numbered[],
  accountIds: readonly string[],
  suggest: Suggest,
  ask: Ask,
): Promise<readonly Link[] | null> {
  const links: Link[] = [];
  let left = accountIds;
  for (const from of usable) {
    if (left.length === 0) break;
    const chosen = await askFor(from, left, suggest, ask);
    if (chosen === null) return null;
    if (chosen === "skip") continue;
    links.push(chosen);
    left = left.filter((id) => id !== chosen.accountId);
  }
  return links;
}

/** What the new links are compared with, to find those that change. */
type Known = {
  readonly accountIds: readonly string[];
  readonly earlier: StoredLinks;
  readonly delivered: readonly LinkAccount[];
};

/**
 * True when the match keys tell that a configured account is linked to another account than before: the three rules of
 * SPEC.md § Linking, "Details of a changed link". `before` and `now` are its match keys in the two consents.
 */
function isOtherAccount(
  before: string | null,
  now: string | null,
  { accountIds, earlier, delivered }: Known,
): boolean {
  if (before !== null && now !== null) return before !== now;
  // The account that was linked is in the answer, so the one without a key is another one.
  if (before !== null) return delivered.some((account) => account.matchKey === before);
  if (now === null) return false;
  // The account that is linked now belonged to another configured account.
  return earlier.some((link) => link.matchKey === now && accountIds.includes(link.accountId));
}

/** One line for each configured account whose earlier link is dropped, or is to another account now. */
function changedLines(links: readonly Link[], known: Known): string[] {
  return known.accountIds.flatMap((id) => {
    const before = known.earlier.find((link) => link.accountId === id);
    if (before === undefined) return [];
    const now = links.find((link) => link.accountId === id);
    if (now === undefined) return [`changed: ${id} is not linked any more`];
    return isOtherAccount(before.matchKey, now.from.account.matchKey, known)
      ? [`changed: ${id} is linked to another account than before`]
      : [];
  });
}

/** The overview: true for `y`, or for `yes` when a link changes; false for `n`, null after a stop. */
async function confirm(links: readonly Link[], known: Known, ask: Ask): Promise<boolean | null> {
  const missing = known.accountIds.filter((id) => !links.some((link) => link.accountId === id));
  const changed = changedLines(links, known);
  const saves = changed.length > 0 ? "yes" : "y";
  const prompt = [
    ...links.map(({ from, accountId }) => `${shown(from)} -> ${accountId}`),
    ...(missing.length > 0 ? [`not linked: ${missing.join(", ")}`] : []),
    ...changed,
    changed.length > 0 ? CHANGED_OVERVIEW_END : OVERVIEW_END,
  ].join("\n");
  for (;;) {
    const answer = (await ask(prompt))?.trim();
    if (answer === undefined) return null;
    if (answer === saves) return true;
    if (answer === "n") return false;
  }
}

/**
 * Asks for the links until the user confirms them, skips every account or stops. `earlier` has the links of the
 * earlier consent, for the suggestions and for the links that change; it is empty for a first consent.
 */
export async function askForLinks(
  { usable, delivered, sharedKeys }: Pick<Sorted, "usable" | "delivered" | "sharedKeys">,
  accountIds: readonly string[],
  earlier: StoredLinks,
  ask: Ask,
): Promise<MoneyResult<StoredLinks, "not-linked" | "stopped">> {
  const suggest = suggestions(earlier, sharedKeys);
  for (;;) {
    const links = await askAll(usable, accountIds, suggest, ask);
    if (links === null) return { ok: false, error: "stopped" };
    if (links.length === 0) return { ok: false, error: "not-linked" };
    const confirmed = await confirm(links, { accountIds, earlier, delivered }, ask);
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
