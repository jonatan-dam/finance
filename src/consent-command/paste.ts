// Checks of the bank's address and of the pasted one (SPEC.md § Give and renew, steps 2 and 3, T074). Pure. A
// result holds the code or the name of the rule that failed, never another part of the text.
import type { MoneyResult } from "../core/index.js";
import { MAX_BANK_ADDRESS_LENGTH, MAX_PASTE_LENGTH } from "./limits.js";

type PasteRule = "wrong-address" | "other-attempt" | "not-approved" | "no-code";

const hasUser = (url: URL): boolean => url.username !== "" || url.password !== "";

/** The address to print, as `URL.href`, which holds no control character; null when it is not usable. */
export function readBankAddress(text: string): string | null {
  if (text.length > MAX_BANK_ADDRESS_LENGTH || !URL.canParse(text)) return null;
  const url = new URL(text);
  if (url.protocol !== "https:" || hasUser(url)) return null;
  return url.href.length <= MAX_BANK_ADDRESS_LENGTH ? url.href : null;
}

/** The one-time code of the pasted address, or the first rule that it breaks. */
export function readPaste(
  pasted: string,
  redirectUrl: string,
  state: string,
): MoneyResult<string, PasteRule> {
  const text = pasted.trim();
  if (text.length > MAX_PASTE_LENGTH || !URL.canParse(text))
    return { ok: false, error: "wrong-address" };
  const url = new URL(text);
  const expected = new URL(redirectUrl);
  if (hasUser(url) || url.origin !== expected.origin || url.pathname !== expected.pathname)
    return { ok: false, error: "wrong-address" };

  const states = url.searchParams.getAll("state");
  if (states.length !== 1 || states[0] !== state) return { ok: false, error: "other-attempt" };
  if (url.searchParams.has("error")) return { ok: false, error: "not-approved" };
  const [code, ...more] = url.searchParams.getAll("code");
  if (code === undefined || code === "" || more.length > 0) return { ok: false, error: "no-code" };
  return { ok: true, value: code };
}
