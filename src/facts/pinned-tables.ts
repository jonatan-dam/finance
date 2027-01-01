// The one reader of the facts `tax.text_tables.<year>.*` (SPEC.md § Pinned tables). Whether the address, a checksum or a
// size is acceptable is checked by src/store, not here.
import { allFacts } from "./lookup.js";
import type { FactIndex, FactsResult, PinnedTables, PinnedTablesError } from "./types.js";

const DECIMAL_DIGITS = /^[0-9]+$/;

/** The values pinned in `tax.text_tables.<year>.*`. Pure; never throws. */
export function pinnedTables(
  index: FactIndex,
  year: number,
): FactsResult<PinnedTables, PinnedTablesError> {
  const known = new Map(
    allFacts(index)
      .filter(({ status }) => status !== "unknown")
      .map(({ id, value }) => [id, value]),
  );
  const idOf = (name: string): string => `tax.text_tables.${String(year)}.${name}`;
  const text = (name: string): string | undefined => known.get(idOf(name));
  const size = (name: string): number | undefined => {
    const digits = text(name);
    return digits !== undefined && DECIMAL_DIGITS.test(digits) ? Number(digits) : undefined;
  };
  const refuse = (name: string): FactsResult<never, PinnedTablesError> => ({
    ok: false,
    error: { kind: "no-pinned-values", id: idOf(name) },
  });

  // In the order of the SPEC: the first bad fact is the one that is named. An empty text is a value.
  // The fact's text goes on after the address.
  const url = text("url")?.split(/\s/, 1)[0];
  if (url === undefined) return refuse("url");
  const zipSha256 = text("zip_sha256");
  if (zipSha256 === undefined) return refuse("zip_sha256");
  const zipBytes = size("zip_bytes");
  if (zipBytes === undefined) return refuse("zip_bytes");
  const entryName = text("entry_name");
  if (entryName === undefined) return refuse("entry_name");
  const entrySha256 = text("entry_sha256");
  if (entrySha256 === undefined) return refuse("entry_sha256");
  const entryBytes = size("entry_bytes");
  if (entryBytes === undefined) return refuse("entry_bytes");
  return {
    ok: true,
    value: { year, url, zipSha256, zipBytes, entryName, entrySha256, entryBytes },
  };
}
