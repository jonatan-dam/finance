// Public types of src/consent-command (SPEC.md § Consent command; T073).

// eslint-disable-next-line no-restricted-imports -- the adapter's public API; the pattern stops one folder too early
import type { AccountLink } from "../adapters/enable-banking/index.js";

/** One bank's consent and links, as an import run takes them. Holds no session id. */
export type BankConsent = {
  /** `id` changes at every renewal, is not the session id and is not secret. */
  readonly consent: { readonly id: string; readonly validUntil: Date } | null;
  /** Links of the accounts asked for, in the order of `accountIds`. */
  readonly links: readonly AccountLink[];
};
