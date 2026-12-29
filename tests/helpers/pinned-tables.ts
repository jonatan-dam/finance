// The six facts `tax.text_tables.<year>.*` for the T159 tests (src/facts/SPEC.md § Pinned tables). Test code only; every
// value is invented by the test that uses it.
import { fact, unknownFact } from "./facts.js";
import type { JsonObject } from "./json.js";

/** In the order of the table of the SPEC, in which the first bad fact is named. */
export const PIN_NAMES = [
  "url",
  "zip_sha256",
  "zip_bytes",
  "entry_name",
  "entry_sha256",
  "entry_bytes",
] as const;
export type PinName = (typeof PIN_NAMES)[number];
/** The two facts that are read as a number. */
export const SIZE_NAMES = ["zip_bytes", "entry_bytes"] as const satisfies readonly PinName[];

/** The value of each fact. One that is left out is not in the file; `null` is a fact whose value is unknown. */
export type Pins = Readonly<Partial<Record<PinName, string | null>>>;

export const pinId = (year: number, name: PinName): string =>
  `tax.text_tables.${String(year)}.${name}`;

/** The records of these facts, for a facts document. */
export const pinFacts = (year: number, pins: Pins): JsonObject[] =>
  PIN_NAMES.flatMap((name) => {
    const value = pins[name];
    if (value === undefined) return [];
    const id = pinId(year, name);
    return [value === null ? unknownFact(id) : fact(id, { unit: "text", value })];
  });

/** The same facts without `name`. */
export const withoutPin = (pins: Pins, name: PinName): Pins =>
  Object.fromEntries(Object.entries(pins).filter(([other]) => other !== name));
