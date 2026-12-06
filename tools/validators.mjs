// Check-digit validators for Norwegian account numbers, national identity numbers, payment
// cards and IBANs. Used by tools/patterns.mjs (re-exported there for tests and hooks).

const ACCOUNT_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const digitsOf = (s) => [...s].map(Number);
const weighted = (d, w) => w.reduce((sum, wi, i) => sum + wi * d[i], 0);

/** MOD11 check of an 11-digit Norwegian bank account number (digits only). */
export function mod11Account(digits) {
  if (!/^\d{11}$/.test(digits)) return false;
  const d = digitsOf(digits);
  const r = weighted(d, ACCOUNT_WEIGHTS) % 11;
  const check = r === 0 ? 0 : 11 - r;
  return check !== 10 && check === d[10];
}

/**
 * Norwegian national identity number (fodselsnummer / D-number / H-number).
 * Returns 'valid', 'synthetic' (Tenor test data: month + 80) or false.
 */
export function validNationalId(digits) {
  if (!/^\d{11}$/.test(digits)) return false;
  const d = digitsOf(digits);
  const control = (w, n) => {
    const k = 11 - (weighted(d, w) % 11);
    return k === 11 ? 0 : k === 10 ? -1 : k === d[n] ? k : -1;
  };
  if (control([3, 7, 6, 1, 8, 9, 4, 5, 2], 9) < 0 || control(ACCOUNT_WEIGHTS, 10) < 0) return false;
  const day = d[0] * 10 + d[1];
  const month = d[2] * 10 + d[3];
  const dayOk = (day >= 1 && day <= 31) || (day >= 41 && day <= 71);
  if (!dayOk) return false;
  if (month >= 81 && month <= 92) return "synthetic";
  return (month >= 1 && month <= 12) || (month >= 41 && month <= 52) ? "valid" : false;
}

/** Luhn check over a digit string. */
export function luhn(digits) {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** IBAN mod-97 check (spaces ignored). */
export function ibanValid(iban) {
  const s = iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  const numeric = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return BigInt(numeric) % 97n === 1n;
}
