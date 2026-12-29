// The typed amount (SPEC.md § Amount). An amount that can be read in two ways is refused, never guessed.
import { type Money, parseMoney } from "../core/index.js";
import { MAX_AMOUNT_LENGTH } from "./limits.js";

/**
 * Kroner without separators, or in groups of three with one space (U+0020, U+00A0, U+2009 or U+202F) between them;
 * then optionally a comma or a point with exactly two digits.
 */
const AMOUNT = /^(?:[0-9]+|[0-9]{1,3}(?:[\u0020\u00a0\u2009\u202f][0-9]{3})+)(?:[,.][0-9]{2})?$/;
const SPACES = /[\u0020\u00a0\u2009\u202f]/g;

/** The typed amount as Money, or null when it is not usable. Pure. */
export function parseKroner(text: string): Money | null {
  const typed = text.trim();
  if (typed.length > MAX_AMOUNT_LENGTH || !AMOUNT.test(typed)) return null;
  const parsed = parseMoney(typed.replace(SPACES, "").replace(",", "."));
  return parsed.ok ? parsed.value : null;
}
