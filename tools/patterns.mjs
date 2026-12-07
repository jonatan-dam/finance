// Shared detectors for values that must never reach the public repository (or a prompt).
// Used by scripts/public-check.mjs and, later, by the prompt-tripwire hook.
// Every finding is redacted: at most the first 2 and the last 1 characters are shown.
// Note: apart from the allowlists below, no literal valid value appears in this file, and the
// regexes are written so that their own source text does not match them.

import { ibanValid, luhn, mod11Account, validNationalId } from "./validators.mjs";

export { ibanValid, luhn, mod11Account, validNationalId };

/** Public payee account of a government agency (published as 7694.05.20300). */
export const ALLOWED_ACCOUNT_NUMBERS = ["76940520300"];
/** Synthetic account numbers used in fixtures (appended to later). Also allowed. */
export const SYNTHETIC_ACCOUNT_NUMBERS = [];
/** Well-known public test card numbers (payment processor documentation). */
export const ALLOWED_TEST_CARDS = [
  "4111111111111111",
  "4242424242424242",
  "5555555555554444",
  "4000056655665556",
  "5105105105105100",
  "378282246310005",
  "371449635398431",
  "6011111111111117",
];
/**
 * Exact addresses that are public by design. Suffix rule: GitHub per-user noreply addresses.
 * support@github.com: the `Signed-off-by: dependabot[bot]` trailer in Dependabot commits.
 */
export const ALLOWED_EMAILS = ["noreply@anthropic.com", "noreply@github.com", "support@github.com"];
const ALLOWED_EMAIL_SUFFIXES = ["@users.noreply.github.com"];
const ALLOWED_EMAIL_DOMAINS =
  /(^|\.)(example\.(com|org|net)|[a-z0-9-]+\.(example|invalid|test|localhost)|example|invalid|test|localhost)$/i;

// ---- helpers ----------------------------------------------------------------------------

/** Redact a matched value: first 2 + '***' + last 1, or only '***' when too short. */
export function redact(value) {
  return value.length >= 6 ? `${value.slice(0, 2)}***${value.slice(-1)}` : "***";
}

const allowedAccount = (digits) =>
  ALLOWED_ACCOUNT_NUMBERS.includes(digits) || SYNTHETIC_ACCOUNT_NUMBERS.includes(digits);

function allowedEmail(addr) {
  const a = addr.toLowerCase();
  if (ALLOWED_EMAILS.includes(a) || ALLOWED_EMAIL_SUFFIXES.some((s) => a.endsWith(s))) return true;
  return ALLOWED_EMAIL_DOMAINS.test(a.slice(a.lastIndexOf("@") + 1));
}

function allowedIpv4(octets) {
  const [a, b, c] = octets;
  if (a === 127) return true;
  const q = octets.join(".");
  if (q === "0.0.0.0" || q === "255.255.255.255") return true;
  return (
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

// Boundaries: numbers must not continue into a longer number (digit, or "." + digit) and must
// not be glued to letters or "_" (this avoids hits inside hex hashes and identifiers).
const NB = "(?<![0-9A-Za-z_])(?<!\\d\\.)";
const NA = "(?![0-9A-Za-z_])(?!\\.\\d)";

// ---- detectors --------------------------------------------------------------------------
// Each detector: id, regex (global), optional repoOnly, and check(match) -> boolean.
// Open-ended runs start only where the run starts (lookbehind), so scanning is linear even
// on huge single-token inputs (no quadratic backtracking).

const DETECTORS = [
  {
    id: "account-number",
    re: new RegExp(`${NB}(?:\\d{4}\\.\\d{2}\\.\\d{5}|\\d{4} \\d{2} \\d{5}|\\d{11})${NA}`, "g"),
    // Every valid national ID also passes this MOD11 check (same weights). A real-looking ID
    // is reported once, as national-id. A synthetic (Tenor) ID is still flagged here unless
    // listed in SYNTHETIC_ACCOUNT_NUMBERS: exempting that shape would also exempt about 1 in
    // 11 real account numbers whose bank code looks like a Tenor date.
    check: (m) => {
      const d = m.replace(/\D/g, "");
      return mod11Account(d) && !allowedAccount(d) && validNationalId(d) !== "valid";
    },
  },
  {
    id: "national-id",
    re: new RegExp(`${NB}(?:\\d{6} \\d{5}|\\d{11})${NA}`, "g"),
    check: (m) => validNationalId(m.replace(/\D/g, "")) === "valid",
  },
  {
    id: "iban-no",
    re: /(?<![0-9A-Za-z_])NO\d{2} ?\d{4} ?\d{4} ?\d{3}(?![0-9A-Za-z_])/gi,
    check: (m) => {
      const s = m.replace(/\s/g, "");
      return ibanValid(s) && !allowedAccount(s.slice(4));
    },
  },
  {
    id: "card-number",
    re: /(?<![0-9A-Za-z_])(?:\d{4}(?:[ -]\d{4}){2,3}(?:[ -]\d{1,3})?|\d{13,19})(?![0-9A-Za-z_])/g,
    check: (m) => {
      const d = m.replace(/\D/g, "");
      return d.length >= 13 && d.length <= 19 && luhn(d) && !ALLOWED_TEST_CARDS.includes(d);
    },
  },
  {
    id: "jwt",
    re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  },
  { id: "bearer", re: /\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*/gi },
  { id: "pem", re: new RegExp("-{5}BEGIN [^\\n]{0,100}?(?:PRIVATE KEY|CERTIFICATE)-{5}", "g") },
  {
    id: "email",
    repoOnly: true,
    re: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    check: (m) => !allowedEmail(m),
  },
  {
    id: "ipv4",
    repoOnly: true,
    re: /(?<![0-9A-Za-z_.])(?:\d{1,3}\.){3}\d{1,3}(?![0-9A-Za-z_])(?!\.\d)/g,
    check: (m) => {
      const o = m.split(".").map(Number);
      return o.every((n) => n <= 255) && !allowedIpv4(o);
    },
  },
  {
    id: "tailnet-host",
    repoOnly: true,
    re: /(?<![a-z0-9.-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net\b/gi,
  },
  { id: "cloud-ocid", repoOnly: true, re: /ocid1\.[a-z0-9.]+/g },
];

/** 1-based line/column for a string index. */
function positionOf(lineStarts, index) {
  let lo = 0,
    hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - lineStarts[lo] + 1 };
}

/**
 * Detect sensitive patterns in text.
 * @param {string} text
 * @param {{kind?: 'repo'|'prompt'}} [opts] 'prompt' skips the repo-only detectors.
 * @returns {{id: string, line: number, column: number, redacted: string}[]}
 */
export function detectPatterns(text, { kind = "repo" } = {}) {
  const lineStarts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  const out = [];
  for (const det of DETECTORS) {
    if (det.repoOnly && kind !== "repo") continue;
    for (const m of text.matchAll(det.re)) {
      if (det.check && !det.check(m[0])) continue;
      out.push({ id: det.id, ...positionOf(lineStarts, m.index), redacted: redact(m[0]) });
    }
  }
  return out.sort((a, b) => a.line - b.line || a.column - b.column);
}
