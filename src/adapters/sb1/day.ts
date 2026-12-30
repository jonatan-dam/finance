// The day of an instant in Norway (SPEC.md § Parsing, Dates). Pure: it does not depend on the clock or on `TZ`.

import type { IsoDate } from "../../core/index.js";
import { JsonNumber } from "./json.js";

const DIGITS_PATTERN = /^\d+$/;
/** The days that count: 2000-01-01 to 2099-12-31. Seconds taken for milliseconds give a day before them. */
const DAY_PATTERN = /^20\d\d-\d\d-\d\d$/;

/** The API counts days in Norwegian time, whatever `sync.timezone` is. */
const NORWEGIAN_DAY = new Intl.DateTimeFormat("en-u-ca-gregory-nu-latn", {
  timeZone: "Europe/Oslo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day of a number of milliseconds since 1970, written with digits only; null for anything else. */
export function dayOf(x: unknown): IsoDate | null {
  if (!(x instanceof JsonNumber) || !DIGITS_PATTERN.test(x.source)) return null;
  const instant = new Date(Number(x.source));
  // `formatToParts` throws for an instant that is too large for a date.
  if (Number.isNaN(instant.getTime())) return null;
  const parts = NORWEGIAN_DAY.formatToParts(instant);
  const part = (type: "year" | "month" | "day"): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  const day = `${part("year")}-${part("month")}-${part("day")}`;
  return DAY_PATTERN.test(day) ? day : null;
}
