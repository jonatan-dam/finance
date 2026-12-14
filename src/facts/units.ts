// One parser per fact unit (SPEC.md § Fact schema, FactUnit). Load validation and the typed
// accessors both use this table, so an accessor can only fail on unit or "unknown" (plan step 3).

import * as z from "zod";
import { type Money, parseMoney, parsePercent, parseRate, type Rate } from "../core/index.js";
import type { IsoDate } from "../core/index.js";
import type { FactUnit } from "./types.js";

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

const NOT_PARSED = { ok: false } as const;

/** Non-negative integer digits only; a sign, fraction or exponent is rejected. */
const DIGITS = /^[0-9]+$/;

const isoDateSchema = z.iso.date();

/** A valid calendar date YYYY-MM-DD. */
export function isIsoDate(s: string): boolean {
  return isoDateSchema.safeParse(s).success;
}

function rate(parse: (s: string) => { ok: true; value: Rate } | { ok: false }) {
  return (s: string): Parsed<Rate> => {
    const r = parse(s);
    return r.ok ? { ok: true, value: r.value } : NOT_PARSED;
  };
}

function integer(s: string): Parsed<number> {
  if (!DIGITS.test(s)) return NOT_PARSED;
  const n = Number(s);
  return Number.isSafeInteger(n) ? { ok: true, value: n } : NOT_PARSED;
}

function money(s: string): Parsed<Money> {
  const r = parseMoney(s);
  return r.ok ? { ok: true, value: r.value } : NOT_PARSED;
}

function boolean(s: string): Parsed<boolean> {
  if (s === "true") return { ok: true, value: true };
  if (s === "false") return { ok: true, value: false };
  return NOT_PARSED;
}

function date(s: string): Parsed<IsoDate> {
  return isIsoDate(s) ? { ok: true, value: s } : NOT_PARSED;
}

function text(s: string): Parsed<string> {
  return { ok: true, value: s };
}

export const UNIT_PARSERS = {
  text,
  account_number: text,
  percent: rate(parsePercent),
  percent_per_year: rate(parsePercent),
  factor: rate(parseRate),
  months: rate(parseRate),
  days: integer,
  minutes: integer,
  fetches_per_day: integer,
  NOK: money,
  boolean,
  date,
} as const satisfies Record<FactUnit, (s: string) => Parsed<unknown>>;

export const FACT_UNITS = Object.keys(UNIT_PARSERS) as readonly FactUnit[];
