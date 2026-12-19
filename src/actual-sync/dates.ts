// Internal calendar-date check of src/actual-sync (SPEC.md § Push › Values). Not exported from index.ts.
// The same rules as src/ingest, which this module must not import. Integers only: no Date, no time zone.

const DATE_SHAPE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** True when `s` is `YYYY-MM-DD` and names a real day of the proleptic Gregorian calendar. */
export function isValidDate(s: string): boolean {
  if (!DATE_SHAPE.test(s)) return false;
  const y = Number.parseInt(s.slice(0, 4), 10);
  const m = Number.parseInt(s.slice(5, 7), 10);
  const d = Number.parseInt(s.slice(8, 10), 10);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
