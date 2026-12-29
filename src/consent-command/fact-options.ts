// Reading an option of an adapter from a fact, for both routes (SPEC.md § Start of a command, "Details (T073)";
// § Options of the login). An error holds the id of the fact and never a part of its value.
import type { MoneyResult } from "../core/index.js";
import { allFacts, asInteger, asText, type FactIndex } from "../facts/index.js";

export type FactError = { readonly kind: "fact-unknown" | "fact-invalid"; readonly id: string };

const unknown = (id: string) => ({ ok: false, error: { kind: "fact-unknown", id } }) as const;
const invalid = (id: string) => ({ ok: false, error: { kind: "fact-invalid", id } }) as const;

// Not getFact, which throws: the facts file is input, so an id that it does not have is a normal error.
const findFact = (facts: FactIndex, id: string) => allFacts(facts).find((f) => f.id === id);

/** The option in the text of the fact `id`; `parse` gives undefined when the form is wrong. */
export function readFact<T>(
  facts: FactIndex,
  id: string,
  parse: (text: string) => T | undefined,
): MoneyResult<T, FactError> {
  const fact = findFact(facts, id);
  if (fact === undefined) return unknown(id);
  const text = asText(fact);
  if (!text.ok) return text.error.kind === "unknown-value" ? unknown(id) : invalid(id);
  const value = parse(text.value);
  return value === undefined ? invalid(id) : { ok: true, value };
}

/** The lifetime in the fact `id`, a whole number from 1 to 99999 in exactly this unit. */
export function readLifetime(
  facts: FactIndex,
  id: string,
  unit: "minutes" | "days",
): MoneyResult<number, FactError> {
  const fact = findFact(facts, id);
  if (fact === undefined) return unknown(id);
  const value = asInteger(fact);
  if (!value.ok) return value.error.kind === "unknown-value" ? unknown(id) : invalid(id);
  // asInteger takes every unit of whole numbers, and leading zeros.
  if (fact.unit !== unit || !/^[1-9][0-9]{0,4}$/.test(fact.value)) return invalid(id);
  return value;
}
